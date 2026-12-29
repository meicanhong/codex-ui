"use client";

import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CodexSkillOption } from "../../../core/index.js";
import type { CodexSkillInput } from "../../../transport/index.js";
import { useCodexThreadActions } from "../../context/thread-context.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import { type CodexUiLabels, joinClassNames } from "../../presentation.js";
import {
  ArrowIcon,
  CheckIcon,
  CloseIcon,
  ImageIcon,
  SkillIcon,
} from "../icons/Icons.js";
import {
  DEFAULT_MAX_IMAGE_BYTES,
  DEFAULT_MAX_IMAGES,
  useImageAttachments,
} from "./useImageAttachments.js";

const SKILL_TRIGGER_PATTERN = /(?:^|\s)((?:\/[^\s/]*|\$(?![0-9])[^\s]*))$/;
const MAX_VISIBLE_SKILLS = 50;
const MAX_RECENT_SKILLS = 5;
const RECENT_SKILLS_STORAGE_KEY = "codex-ui:recent-skills";
const MAX_TEXTAREA_HEIGHT = 160;
const SUPPORTS_FIELD_SIZING =
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("field-sizing", "content");

function readRecentSkillPaths(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SKILLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function recordRecentSkillPath(path: string): string[] {
  const next = [
    path,
    ...readRecentSkillPaths().filter((item) => item !== path),
  ].slice(0, MAX_RECENT_SKILLS);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        RECENT_SKILLS_STORAGE_KEY,
        JSON.stringify(next),
      );
    } catch {
      // Ignore storage quota or privacy restrictions
    }
  }
  return next;
}

function isComposingEvent(event: KeyboardEvent<HTMLElement>) {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

export type CodexComposerProps = {
  className?: string;
  labels?: Partial<CodexUiLabels>;
  disabled?: boolean;
  maxLength?: number;
  maxImages?: number;
  maxImageBytes?: number;
};

export function CodexComposer({
  className,
  disabled = false,
  labels: labelOverrides,
  maxImageBytes = DEFAULT_MAX_IMAGE_BYTES,
  maxImages = DEFAULT_MAX_IMAGES,
  maxLength = 20_000,
}: CodexComposerProps) {
  const {
    capabilities,
    running,
    sendMessage,
    skills,
    steerTurn,
    stop,
    threadLoading,
    transport,
  } = useCodexThreadActions();
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  const [message, setMessage] = useState("");
  const [cursorPosition, setCursorPosition] = useState(0);
  const [selectedSkills, setSelectedSkills] = useState<CodexSkillInput[]>([]);
  const [manualMenuOpen, setManualMenuOpen] = useState(false);
  const [skillSearch, setSkillSearch] = useState("");
  const [recentSkillPaths, setRecentSkillPaths] = useState<string[]>(() =>
    readRecentSkillPaths(),
  );
  const [dismissedTrigger, setDismissedTrigger] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const skillSearchInputRef = useRef<HTMLInputElement | null>(null);
  const skillMenuListRef = useRef<HTMLDivElement | null>(null);

  const imageInputEnabled = capabilities.imageInput === true;
  const canSteer =
    running &&
    capabilities.steer === true &&
    typeof transport.steerTurn === "function";
  const inputDisabled = disabled || threadLoading || (running && !canSteer);

  const availableSkills = useMemo(
    () => skills.filter((skill) => skill.enabled !== false),
    [skills],
  );
  const hasSkills = availableSkills.length > 0;

  const effectiveCursor = Math.min(cursorPosition, message.length);
  const textBeforeCursor = message.slice(0, effectiveCursor);
  const triggerMatch =
    hasSkills && !inputDisabled
      ? textBeforeCursor.match(SKILL_TRIGGER_PATTERN)
      : null;
  const triggerToken = triggerMatch?.[1] ?? null;
  const triggerQuery = triggerToken ? triggerToken.slice(1) : "";
  const isTriggerActive =
    triggerToken !== null && dismissedTrigger !== textBeforeCursor;
  const isSkillMenuOpen =
    hasSkills && !inputDisabled && (manualMenuOpen || isTriggerActive);

  const filteredSkills = useMemo(() => {
    if (!isSkillMenuOpen) return [];
    const query = (isTriggerActive ? triggerQuery : skillSearch)
      .trim()
      .toLowerCase();
    const matches = query
      ? availableSkills.filter((skill) => {
          const haystacks = [
            skill.name,
            skill.displayName ?? "",
            skill.shortDescription ?? "",
            skill.description,
          ];
          return haystacks.some((value) => value.toLowerCase().includes(query));
        })
      : availableSkills;
    if (!query && recentSkillPaths.length > 0) {
      const rank = new Map(recentSkillPaths.map((p, idx) => [p, idx]));
      const sorted = [...matches].sort((a, b) => {
        const ra = rank.get(a.path);
        const rb = rank.get(b.path);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return 0;
      });
      return sorted.slice(0, MAX_VISIBLE_SKILLS);
    }
    return matches.slice(0, MAX_VISIBLE_SKILLS);
  }, [
    availableSkills,
    isSkillMenuOpen,
    isTriggerActive,
    recentSkillPaths,
    skillSearch,
    triggerQuery,
  ]);

  const activeIndex =
    filteredSkills.length > 0
      ? Math.min(highlightedIndex, filteredSkills.length - 1)
      : 0;

  const selectedSkillPaths = useMemo(
    () => new Set(selectedSkills.map((skill) => skill.path)),
    [selectedSkills],
  );

  const closeSkillMenu = useCallback(() => {
    setManualMenuOpen(false);
    setSkillSearch("");
    if (triggerToken !== null) {
      setDismissedTrigger(textBeforeCursor);
    }
  }, [textBeforeCursor, triggerToken]);

  useEffect(() => {
    if (manualMenuOpen && !isTriggerActive) {
      skillSearchInputRef.current?.focus();
    }
  }, [isTriggerActive, manualMenuOpen]);

  useEffect(() => {
    if (!isSkillMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !formRef.current?.contains(target)) {
        closeSkillMenu();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [closeSkillMenu, isSkillMenuOpen]);

  useEffect(() => {
    if (!isSkillMenuOpen) return;
    const activeOption = skillMenuListRef.current?.children[activeIndex];
    if (
      activeOption instanceof HTMLElement &&
      typeof activeOption.scrollIntoView === "function"
    ) {
      activeOption.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, isSkillMenuOpen]);

  useEffect(() => {
    if (SUPPORTS_FIELD_SIZING) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (!message) {
      textarea.style.height = "";
      return;
    }
    textarea.style.height = "auto";
    if (textarea.scrollHeight > 0) {
      textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
    }
  }, [message]);

  const {
    clearImages,
    imageError,
    imageInput,
    images,
    isDragging,
    onDragEnter,
    onDragLeave,
    onDragOver,
    onDrop,
    onImageChange,
    onPaste,
    removeImage,
    restoreImagesIfEmpty,
  } = useImageAttachments({
    enabled: imageInputEnabled && !inputDisabled,
    labels,
    maxImages,
    maxImageBytes,
  });

  const hasContent =
    Boolean(message.trim()) || images.length > 0 || selectedSkills.length > 0;
  const canSubmit = hasContent && !inputDisabled;

  const selectSkill = (skill: CodexSkillOption) => {
    setRecentSkillPaths(recordRecentSkillPath(skill.path));
    setSkillSearch("");
    setSelectedSkills((current) =>
      current.some((item) => item.path === skill.path)
        ? current
        : [...current, { name: skill.name, path: skill.path }],
    );
    if (isTriggerActive && triggerToken !== null) {
      const start = Math.max(0, effectiveCursor - triggerToken.length);
      const nextMessage = `${message.slice(0, start)}${message.slice(effectiveCursor)}`;
      setMessage(nextMessage);
      setCursorPosition(start);
      queueMicrotask(() => {
        textareaRef.current?.setSelectionRange(start, start);
      });
    }
    setManualMenuOpen(false);
    setDismissedTrigger(null);
    setHighlightedIndex(0);
    textareaRef.current?.focus();
  };

  const removeSkill = (path: string) => {
    setSelectedSkills((current) =>
      current.filter((skill) => skill.path !== path),
    );
  };

  const toggleSkillMenu = () => {
    if (isSkillMenuOpen) {
      closeSkillMenu();
      return;
    }
    setDismissedTrigger(null);
    setHighlightedIndex(0);
    setManualMenuOpen(true);
    textareaRef.current?.focus();
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSubmit) return;
    const submitted = message;
    const submittedImages = images;
    const submittedSkills = selectedSkills;
    const steering = canSteer;
    setMessage("");
    setCursorPosition(0);
    clearImages();
    setSelectedSkills([]);
    setManualMenuOpen(false);
    setDismissedTrigger(null);
    try {
      const sent = steering
        ? await steerTurn(submitted, submittedImages, submittedSkills)
        : await sendMessage(submitted, submittedImages, submittedSkills);
      if (!sent) {
        setMessage((current) => (current === "" ? submitted : current));
        setCursorPosition(submitted.length);
        restoreImagesIfEmpty(submittedImages);
        setSelectedSkills((current) =>
          current.length === 0 ? submittedSkills : current,
        );
      }
    } catch {
      setMessage((current) => (current === "" ? submitted : current));
      setCursorPosition(submitted.length);
      restoreImagesIfEmpty(submittedImages);
      setSelectedSkills((current) =>
        current.length === 0 ? submittedSkills : current,
      );
    }
  };

  const onFormKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (isComposingEvent(event)) return;
    if (isSkillMenuOpen && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSkillMenu();
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isComposingEvent(event)) return;
    if (isSkillMenuOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeSkillMenu();
        return;
      }
      if (filteredSkills.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          setHighlightedIndex(
            (current) => (current + 1) % filteredSkills.length,
          );
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          setHighlightedIndex(
            (current) =>
              (current - 1 + filteredSkills.length) % filteredSkills.length,
          );
          return;
        }
        if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
          const chosen = filteredSkills[activeIndex];
          if (chosen) {
            event.preventDefault();
            selectSkill(chosen);
            return;
          }
        }
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const syncCursor = (target: HTMLTextAreaElement) => {
    setCursorPosition(target.selectionStart ?? target.value.length);
  };

  const placeholder = canSteer
    ? (labels.steerPlaceholder ?? labels.composerPlaceholder)
    : labels.composerPlaceholder;

  return (
    <form
      className={joinClassNames(
        "codex-ui-composer",
        images.length > 0 ? "has-images" : undefined,
        selectedSkills.length > 0 ? "has-skills" : undefined,
        canSteer ? "is-steering" : undefined,
        isDragging ? "is-dragging" : undefined,
        className,
      )}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={onFormKeyDown}
      onSubmit={(event) => void submit(event)}
      ref={formRef}
    >
      {isSkillMenuOpen ? (
        <div
          aria-label={labels.skillsMenuTitle ?? "Skills"}
          className="codex-ui-skill-menu"
          role="listbox"
        >
          <div className="codex-ui-skill-menu-header">
            {manualMenuOpen && !isTriggerActive ? (
              <input
                aria-label={labels.searchSkillsPlaceholder ?? "Search skills"}
                className="codex-ui-skill-search"
                onChange={(event) => {
                  setSkillSearch(event.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={(event) => {
                  if (isComposingEvent(event)) return;
                  if (event.key === "ArrowDown" && filteredSkills.length > 0) {
                    event.preventDefault();
                    setHighlightedIndex(
                      (current) => (current + 1) % filteredSkills.length,
                    );
                    return;
                  }
                  if (event.key === "ArrowUp" && filteredSkills.length > 0) {
                    event.preventDefault();
                    setHighlightedIndex(
                      (current) =>
                        (current - 1 + filteredSkills.length) %
                        filteredSkills.length,
                    );
                    return;
                  }
                  if (event.key === "Enter" && filteredSkills.length > 0) {
                    event.preventDefault();
                    const picked = filteredSkills[activeIndex];
                    if (picked) selectSkill(picked);
                    return;
                  }
                  if (event.key === "Escape") {
                    event.preventDefault();
                    event.stopPropagation();
                    closeSkillMenu();
                    textareaRef.current?.focus();
                  }
                }}
                placeholder={
                  labels.searchSkillsPlaceholder ?? "Search skills..."
                }
                ref={skillSearchInputRef}
                type="search"
                value={skillSearch}
              />
            ) : (
              <span className="codex-ui-skill-menu-title">
                {labels.skillsMenuTitle ?? "Skills"}
              </span>
            )}
            <span className="codex-ui-skill-menu-count">
              {filteredSkills.length}
            </span>
          </div>
          {filteredSkills.length > 0 ? (
            <div className="codex-ui-skill-menu-list" ref={skillMenuListRef}>
              {filteredSkills.map((skill, index) => {
                const isActive = index === activeIndex;
                const isSelected = selectedSkillPaths.has(skill.path);
                const title = skill.displayName ?? skill.name;
                const showSlug =
                  title.trim().toLowerCase() !==
                  skill.name.trim().toLowerCase();
                const summary = skill.shortDescription ?? skill.description;
                return (
                  <button
                    aria-selected={isActive}
                    className={joinClassNames(
                      "codex-ui-skill-option",
                      isActive ? "is-active" : undefined,
                      isSelected ? "is-selected" : undefined,
                    )}
                    key={skill.path}
                    onClick={() => selectSkill(skill)}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    role="option"
                    type="button"
                  >
                    <span className="codex-ui-skill-option-head">
                      <span className="codex-ui-skill-option-title">
                        {title}
                      </span>
                      <span className="codex-ui-skill-option-meta">
                        {showSlug ? (
                          <code className="codex-ui-skill-option-tag">
                            ${skill.name}
                          </code>
                        ) : null}
                        {isSelected ? (
                          <span className="codex-ui-skill-option-check">
                            <CheckIcon />
                          </span>
                        ) : null}
                      </span>
                    </span>
                    {summary ? (
                      <span className="codex-ui-skill-option-desc">
                        {summary}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="codex-ui-skill-menu-empty">
              {labels.noMatchingSkills ?? "No matching skills"}
            </div>
          )}
          <div className="codex-ui-skill-menu-footer">
            {labels.skillsKeyboardHint ??
              "↑↓ Navigate · Enter Select · Esc Close"}
          </div>
        </div>
      ) : null}
      {isDragging ? (
        <output className="codex-ui-drop-overlay">
          <ImageIcon />
          <span>{labels.dropImagesHint ?? "Drop images to attach"}</span>
        </output>
      ) : null}
      {imageInputEnabled ? (
        <input
          accept="image/jpeg,image/png,image/webp"
          className="codex-ui-image-input"
          multiple
          onChange={onImageChange}
          ref={imageInput}
          type="file"
        />
      ) : null}
      {selectedSkills.length > 0 ? (
        <div className="codex-ui-pending-skills">
          {selectedSkills.map((skill) => (
            <span className="codex-ui-pending-skill" key={skill.path}>
              <span className="codex-ui-pending-skill-name">${skill.name}</span>
              <button
                aria-label={
                  labels.removeSkill
                    ? labels.removeSkill(skill.name)
                    : `Remove $${skill.name}`
                }
                className="codex-ui-remove-skill"
                disabled={inputDisabled}
                onClick={() => removeSkill(skill.path)}
                type="button"
              >
                <CloseIcon />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {images.length > 0 ? (
        <div className="codex-ui-pending-images">
          {images.map((image) => (
            <div className="codex-ui-pending-image" key={image.id}>
              <img alt={image.name} src={image.url} />
              <button
                aria-label={labels.removeImage(image.name)}
                className="codex-ui-remove-image"
                disabled={inputDisabled}
                onClick={() => removeImage(image.id)}
                type="button"
              >
                <CloseIcon />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {imageError ? (
        <div className="codex-ui-image-error" role="alert">
          {imageError}
        </div>
      ) : null}
      <textarea
        aria-label={labels.composerPlaceholder}
        className="codex-ui-composer-input"
        disabled={inputDisabled}
        maxLength={maxLength}
        onChange={(event) => {
          setMessage(event.target.value);
          syncCursor(event.target);
          setDismissedTrigger(null);
          setHighlightedIndex(0);
        }}
        onClick={(event) => syncCursor(event.currentTarget)}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => syncCursor(event.currentTarget)}
        onPaste={onPaste}
        onSelect={(event) => syncCursor(event.currentTarget)}
        placeholder={placeholder}
        ref={textareaRef}
        rows={2}
        value={message}
      />
      <div className="codex-ui-composer-dock">
        <div className="codex-ui-composer-dock-left">
          {imageInputEnabled ? (
            <button
              aria-label={labels.attachImages}
              className="codex-ui-attach-image"
              disabled={inputDisabled || images.length >= maxImages}
              onClick={() => imageInput.current?.click()}
              type="button"
            >
              <ImageIcon />
            </button>
          ) : null}
          {hasSkills ? (
            <button
              aria-expanded={isSkillMenuOpen}
              aria-haspopup="listbox"
              aria-label={labels.selectSkills ?? "Select skills"}
              className={joinClassNames(
                "codex-ui-attach-skill",
                isSkillMenuOpen ? "is-open" : undefined,
              )}
              disabled={inputDisabled}
              onClick={toggleSkillMenu}
              type="button"
            >
              <SkillIcon />
            </button>
          ) : null}
        </div>
        <div className="codex-ui-composer-dock-right">
          {running ? (
            <>
              {canSteer ? (
                <button
                  aria-label={labels.steerSend ?? labels.send}
                  className="codex-ui-composer-action codex-ui-send codex-ui-steer"
                  disabled={!canSubmit}
                  type="submit"
                >
                  <ArrowIcon />
                </button>
              ) : null}
              <button
                aria-label={labels.stop}
                className="codex-ui-composer-action codex-ui-stop"
                onClick={() => void stop()}
                type="button"
              >
                <span aria-hidden="true" />
              </button>
            </>
          ) : (
            <button
              aria-label={labels.send}
              className="codex-ui-composer-action codex-ui-send"
              disabled={!canSubmit}
              type="submit"
            >
              <ArrowIcon />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

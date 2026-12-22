"use client";

import { type FormEvent, type KeyboardEvent, useState } from "react";
import { useCodexThreadActions } from "../../context/thread-context.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import { type CodexUiLabels, joinClassNames } from "../../presentation.js";
import { ArrowIcon, CloseIcon, ImageIcon } from "../icons/Icons.js";
import {
  DEFAULT_MAX_IMAGE_BYTES,
  DEFAULT_MAX_IMAGES,
  useImageAttachments,
} from "./useImageAttachments.js";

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
    steerTurn,
    stop,
    threadLoading,
    transport,
  } = useCodexThreadActions();
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  const [message, setMessage] = useState("");

  const imageInputEnabled = capabilities.imageInput === true;
  const canSteer =
    running &&
    capabilities.steer === true &&
    typeof transport.steerTurn === "function";
  const inputDisabled = disabled || threadLoading || (running && !canSteer);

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

  const hasContent = Boolean(message.trim()) || images.length > 0;
  const canSubmit = hasContent && !inputDisabled;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSubmit) return;
    const submitted = message;
    const submittedImages = images;
    const steering = canSteer;
    setMessage("");
    clearImages();
    try {
      const sent = steering
        ? await steerTurn(submitted, submittedImages)
        : await sendMessage(submitted, submittedImages);
      if (!sent) {
        setMessage((current) => (current === "" ? submitted : current));
        restoreImagesIfEmpty(submittedImages);
      }
    } catch {
      setMessage((current) => (current === "" ? submitted : current));
      restoreImagesIfEmpty(submittedImages);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const placeholder = canSteer
    ? (labels.steerPlaceholder ?? labels.composerPlaceholder)
    : labels.composerPlaceholder;

  return (
    <form
      className={joinClassNames(
        "codex-ui-composer",
        images.length > 0 ? "has-images" : undefined,
        canSteer ? "is-steering" : undefined,
        isDragging ? "is-dragging" : undefined,
        className,
      )}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onSubmit={(event) => void submit(event)}
    >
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
      <div className="codex-ui-composer-row">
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
        <textarea
          aria-label={labels.composerPlaceholder}
          disabled={inputDisabled}
          maxLength={maxLength}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={placeholder}
          rows={1}
          value={message}
        />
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
    </form>
  );
}

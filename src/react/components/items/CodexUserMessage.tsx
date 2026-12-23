"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { CodexItemState, CodexTurnState } from "../../../core/index.js";
import { copyTextToClipboard, extractUserCopyText } from "../../clipboard.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import {
  type CodexMarkdownTone,
  type CodexUiLabels,
  formatMessageTimestamp,
  isRenderableImageSource,
} from "../../presentation.js";
import { CheckIcon, CopyIcon } from "../icons/Icons.js";

export type CodexUserMessageProps = {
  itemState: CodexItemState;
  turn: CodexTurnState;
  labels?: Partial<CodexUiLabels>;
  renderMarkdown?: (text: string, tone: CodexMarkdownTone) => ReactNode;
  renderImage?: (source: string, alt: string) => ReactNode;
  renderItem?: (
    item: CodexItemState,
    turn: CodexTurnState,
  ) => ReactNode | undefined;
};

export function CodexUserMessage({
  itemState,
  labels: labelOverrides,
  renderImage: renderImageOverride,
  renderItem: renderItemOverride,
  renderMarkdown: renderMarkdownOverride,
  turn,
}: CodexUserMessageProps) {
  const config = useCodexUiConfig({
    labels: labelOverrides,
    renderImage: renderImageOverride,
    renderItem: renderItemOverride,
    renderMarkdown: renderMarkdownOverride,
  });
  const [copied, setCopied] = useState(false);
  const mountedRef = useRef(true);
  const copyTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(
    null,
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        globalThis.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (itemState.item.type !== "userMessage") return null;
  const custom = config.renderItem?.(itemState, turn);
  const content = renderUserContent(
    itemState.item,
    config.labels,
    config.renderImage,
    config.renderMarkdown,
  );
  if (custom === undefined && !content) return null;
  const copyText = extractUserCopyText(itemState.item);
  const timestampMs =
    itemState.completedAtMs ?? itemState.startedAtMs ?? turn.startedAt;
  const timestamp = formatMessageTimestamp(timestampMs);
  const timestampIso =
    timestamp && typeof timestampMs === "number"
      ? new Date(timestampMs).toISOString()
      : undefined;

  const handleCopy = async () => {
    const didCopy = await copyTextToClipboard(copyText);
    if (!didCopy || !mountedRef.current) return;
    setCopied(true);
    if (copyTimerRef.current !== null) {
      globalThis.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = globalThis.setTimeout(() => {
      if (mountedRef.current) {
        setCopied(false);
      }
      copyTimerRef.current = null;
    }, 1800);
  };

  return (
    <div className="codex-ui-user-group">
      <div className="codex-ui-user-message">
        {custom !== undefined ? custom : content}
      </div>
      {timestamp || copyText ? (
        <div className="codex-ui-user-footer">
          {copyText ? (
            <button
              aria-label={
                copied
                  ? (config.labels.copiedReply ?? "Copied")
                  : (config.labels.copyMessage ?? "Copy message")
              }
              className="codex-ui-copy-btn codex-ui-user-copy-btn"
              data-copied={copied ? "true" : "false"}
              onClick={() => void handleCopy()}
              title={
                copied
                  ? (config.labels.copiedReply ?? "Copied")
                  : (config.labels.copyMessage ?? "Copy message")
              }
              type="button"
            >
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? (
                <span>{config.labels.copiedReply ?? "Copied"}</span>
              ) : null}
            </button>
          ) : null}
          {timestamp ? (
            <time
              className="codex-ui-user-timestamp"
              dateTime={timestampIso}
              suppressHydrationWarning
            >
              {timestamp}
            </time>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function renderUserContent(
  item: Extract<CodexItemState["item"], { type: "userMessage" }>,
  labels: CodexUiLabels,
  renderImage: (source: string, alt: string) => ReactNode,
  renderMarkdown: (text: string, tone: CodexMarkdownTone) => ReactNode,
) {
  const userImageAlt = labels.userImageAlt ?? "User image";
  const localImagePrefix = labels.localImagePrefix ?? "[Image]";
  const keyCounts = new Map<string, number>();
  const content = item.content.flatMap((part) => {
    const baseKey = userContentKey(part);
    const occurrence = keyCounts.get(baseKey) ?? 0;
    keyCounts.set(baseKey, occurrence + 1);
    const key = `${baseKey}:${occurrence}`;
    switch (part.type) {
      case "text":
        return part.text
          ? [<div key={key}>{renderMarkdown(part.text, "answer")}</div>]
          : [];
      case "image":
        if (!isRenderableImageSource(part.url)) {
          return [<span key={key}>{localImagePrefix}</span>];
        }
        return [
          <div className="codex-ui-user-image" key={key}>
            {renderImage(part.url, userImageAlt)}
          </div>,
        ];
      case "localImage":
        return [
          <span key={key}>
            {localImagePrefix} {part.path}
          </span>,
        ];
      case "skill":
        return [
          <span className="codex-ui-user-skill-tag" key={key}>
            ${part.name}
          </span>,
        ];
      case "mention":
        return [<span key={key}>@{part.name}</span>];
      default:
        return [];
    }
  });
  return content.length > 0 ? content : null;
}

function userContentKey(
  part: Extract<
    CodexItemState["item"],
    { type: "userMessage" }
  >["content"][number],
) {
  switch (part.type) {
    case "text":
      return `text:${part.text}`;
    case "image":
      return `image:${part.url}`;
    case "localImage":
      return `local-image:${part.path}`;
    case "skill":
      return `skill:${part.name}:${part.path}`;
    case "mention":
      return `mention:${part.name}:${part.path}`;
  }
}

"use client";

import { memo, type ReactNode, useEffect, useRef, useState } from "react";
import {
  type CodexApprovalState,
  type CodexItemState,
  type CodexTurnState,
  selectTurnItems,
} from "../../../core/index.js";
import { copyTextToClipboard, extractRetryPayload } from "../../clipboard.js";
import { useOptionalCodexThreadActions } from "../../context/thread-context.js";
import {
  type CodexErrorRenderContext,
  CodexUiConfigProvider,
  useCodexUiConfig,
} from "../../context/ui-config-context.js";
import {
  type CodexMarkdownTone,
  type CodexToolPresentation,
  type CodexUiLabels,
  defaultToolPresentation,
  formatDuration,
  formatMessageTimestamp,
  getTurnDuration,
  isRenderableImageSource,
} from "../../presentation.js";
import { CodexApprovalHistory } from "../approval/CodexApproval.js";
import {
  CheckIcon,
  CopyIcon,
  ReasoningIcon,
  RetryIcon,
  Spinner,
  ToolIcon,
} from "../icons/Icons.js";
import { CodexAgentMessage } from "../items/CodexAgentMessage.js";
import { CodexReasoning } from "../items/CodexReasoning.js";
import { CodexToolCall } from "../items/CodexToolCall.js";
import { CodexUserMessage } from "../items/CodexUserMessage.js";
import { getItemError } from "../items/ToolDetails.js";
import { CodexRenderedError } from "./CodexError.js";
import { CodexPlan } from "./CodexPlan.js";
import { CodexRunStatus } from "./CodexRunStatus.js";

export type CodexTurnProps = {
  turn: CodexTurnState;
  approvals?: CodexApprovalState[];
  now?: number;
  labels?: Partial<CodexUiLabels>;
  renderMarkdown?: (text: string, tone: CodexMarkdownTone) => ReactNode;
  renderImage?: (source: string, alt: string) => ReactNode;
  renderItem?: (
    item: CodexItemState,
    turn: CodexTurnState,
  ) => ReactNode | undefined;
  renderError?: (context: CodexErrorRenderContext) => ReactNode | undefined;
  getToolPresentation?: (item: CodexItemState) => CodexToolPresentation | null;
  onRetryTurn?: (turn: CodexTurnState) => void;
};

const EMPTY_APPROVALS: CodexApprovalState[] = [];

const DEFAULT_HIDDEN_PROCESS_TYPES = new Set([
  "reasoning",
  "hookPrompt",
  "contextCompaction",
  "sleep",
  "enteredReviewMode",
  "exitedReviewMode",
]);

function isDefaultHiddenProcessItem(item: CodexItemState["item"]): boolean {
  return DEFAULT_HIDDEN_PROCESS_TYPES.has(item.type);
}

function summarizeCommentaryLine(text: string, maxLength = 28): string | null {
  const firstLine = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
    .find(Boolean);
  if (!firstLine) return null;
  const plain = firstLine
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return null;
  const firstSentence = plain.split(/[。！？!?；;]/)[0]?.trim() || plain;
  return firstSentence.length > maxLength
    ? `${firstSentence.slice(0, maxLength - 1)}…`
    : firstSentence;
}

export const CodexTurn = memo(function CodexTurn({
  approvals = EMPTY_APPROVALS,
  getToolPresentation,
  labels: labelOverrides,
  now,
  onRetryTurn,
  renderError,
  renderImage,
  renderItem,
  renderMarkdown,
  turn,
}: CodexTurnProps) {
  const hasOverrides = Boolean(
    getToolPresentation ||
      labelOverrides ||
      renderError ||
      renderImage ||
      renderItem ||
      renderMarkdown,
  );
  const content = (
    <CodexTurnInner
      approvals={approvals}
      now={now}
      onRetryTurn={onRetryTurn}
      turn={turn}
    />
  );
  if (!hasOverrides) return content;
  return (
    <CodexUiConfigProvider
      getToolPresentation={getToolPresentation}
      labels={labelOverrides}
      renderError={renderError}
      renderImage={renderImage}
      renderItem={renderItem}
      renderMarkdown={renderMarkdown}
    >
      {content}
    </CodexUiConfigProvider>
  );
});

function CodexTurnInner({
  approvals,
  now,
  onRetryTurn,
  turn,
}: {
  approvals: CodexApprovalState[];
  now?: number;
  onRetryTurn?: (turn: CodexTurnState) => void;
  turn: CodexTurnState;
}) {
  const config = useCodexUiConfig();
  const threadActions = useOptionalCodexThreadActions();
  const [copied, setCopied] = useState(false);
  const [processOpen, setProcessOpen] = useState(false);
  const prevStatusRef = useRef(turn.status);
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

  useEffect(() => {
    const previousStatus = prevStatusRef.current;
    prevStatusRef.current = turn.status;
    if (previousStatus === "inProgress" && turn.status !== "inProgress") {
      setProcessOpen(false);
    }
  }, [turn.status]);

  const items = selectTurnItems(turn);
  const users: CodexItemState[] = [];
  const finals: CodexItemState[] = [];
  const process: CodexItemState[] = [];
  const customHiddenById = new Map<string, ReactNode>();
  const generatedImages: Array<{
    id: string;
    source: string;
    alt: string;
  }> = [];

  const isVisibleHiddenOverride = (entry: CodexItemState): boolean => {
    if (!config.renderItem) return false;
    if (customHiddenById.has(entry.id)) {
      const cached = customHiddenById.get(entry.id);
      return cached !== undefined && cached !== null;
    }
    const rendered = config.renderItem(entry, turn);
    customHiddenById.set(entry.id, rendered);
    return rendered !== undefined && rendered !== null;
  };

  let lastProcessIndex = -1;
  let lastFinalCandidateIndex = -1;
  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i];
    if (!entry || entry.item.type === "userMessage") continue;
    if (entry.item.type === "agentMessage") {
      if (entry.item.phase !== "commentary") {
        lastFinalCandidateIndex = i;
      }
    } else if (
      !isDefaultHiddenProcessItem(entry.item) ||
      isVisibleHiddenOverride(entry)
    ) {
      lastProcessIndex = i;
    }
  }

  const canTreatNullPhaseAsFinal =
    turn.status !== "inProgress" || lastProcessIndex === -1;

  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i];
    if (!entry) continue;
    if (entry.item.type === "userMessage") {
      users.push(entry);
    } else if (
      entry.item.type === "agentMessage" &&
      entry.item.phase !== "commentary" &&
      i > lastProcessIndex &&
      (entry.item.phase === "final_answer" ||
        (canTreatNullPhaseAsFinal && i === lastFinalCandidateIndex))
    ) {
      finals.push(entry);
    } else {
      if (
        isDefaultHiddenProcessItem(entry.item) &&
        !isVisibleHiddenOverride(entry)
      ) {
        continue;
      }
      process.push(entry);
      if (
        entry.item.type === "imageGeneration" &&
        entry.lifecycle === "completed" &&
        isRenderableImageSource(entry.item.result)
      ) {
        generatedImages.push({
          id: entry.id,
          source: entry.item.result,
          alt:
            entry.item.revisedPrompt ??
            config.labels.generatedImageAlt ??
            "Generated image",
        });
      }
    }
  }

  const hasProcess = process.length > 0 || Boolean(turn.plan);
  const stepCount = process.length + (turn.plan ? 1 : 0);
  const showProcess =
    turn.status !== "completed" || hasProcess || Boolean(turn.error);

  const activeLabel = getActiveProcessLabel(
    turn,
    process,
    finals.length > 0,
    config,
  );
  const finalCopyText = finals
    .map((entry) =>
      entry.item.type === "agentMessage" ? entry.item.text.trim() : "",
    )
    .filter(Boolean)
    .join("\n\n");

  const retryPayload = extractRetryPayload(users);
  const canRetry =
    onRetryTurn !== undefined
      ? users.length > 0
      : Boolean(retryPayload && threadActions !== null);
  const retryDisabled =
    !onRetryTurn &&
    Boolean(threadActions?.running || threadActions?.threadLoading);

  const showReplyFooter =
    turn.status !== "inProgress" &&
    (finals.length > 0 || generatedImages.length > 0 || canRetry);
  const turnDuration = formatDuration(
    getTurnDuration(turn, now ?? turn.completedAt ?? turn.startedAt ?? 0),
  );
  const elapsedText = config.labels.elapsed
    ? config.labels.elapsed(turnDuration)
    : turnDuration;
  const lastFinal = finals[finals.length - 1];
  const replyTimestampMs =
    turn.completedAt ??
    lastFinal?.completedAtMs ??
    lastFinal?.startedAtMs ??
    turn.startedAt;
  const replyTimestamp = formatMessageTimestamp(replyTimestampMs);
  const replyTimestampIso =
    replyTimestamp && typeof replyTimestampMs === "number"
      ? new Date(replyTimestampMs).toISOString()
      : undefined;

  const handleCopy = async () => {
    const didCopy = await copyTextToClipboard(finalCopyText);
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

  const handleRetry = () => {
    if (!canRetry || retryDisabled) return;
    if (onRetryTurn) {
      onRetryTurn(turn);
      return;
    }
    if (!retryPayload || !threadActions) return;
    void threadActions
      .sendMessage(
        retryPayload.message,
        retryPayload.images.length > 0 ? retryPayload.images : undefined,
        retryPayload.skills.length > 0 ? retryPayload.skills : undefined,
      )
      .catch(() => {});
  };

  return (
    <article className="codex-ui-turn" data-status={turn.status}>
      {users.map((entry) => (
        <CodexUserMessage itemState={entry} key={entry.id} turn={turn} />
      ))}
      {showProcess ? (
        <details
          className="codex-ui-process"
          onToggle={(event) => {
            setProcessOpen(event.currentTarget.open);
          }}
          open={processOpen}
        >
          <summary>
            <CodexRunStatus
              activeLabel={activeLabel}
              now={now}
              stepCount={stepCount}
              turn={turn}
            />
          </summary>
          {hasProcess || turn.status === "inProgress" ? (
            <div className="codex-ui-process-items">
              {turn.plan ? (
                <div className="codex-ui-timeline-step" data-state="completed">
                  <span aria-hidden="true" className="codex-ui-timeline-node">
                    <CheckIcon />
                  </span>
                  <div className="codex-ui-timeline-content">
                    <CodexPlan plan={turn.plan} />
                  </div>
                </div>
              ) : null}
              {process.map((entry) => {
                const stepState = getStepNodeState(entry);
                const isToolStep =
                  entry.item.type !== "agentMessage" &&
                  entry.item.type !== "hookPrompt" &&
                  entry.item.type !== "reasoning" &&
                  entry.item.type !== "plan";
                return (
                  <div
                    className="codex-ui-timeline-step"
                    data-state={stepState}
                    key={entry.id}
                  >
                    <span aria-hidden="true" className="codex-ui-timeline-node">
                      {stepState === "running" ? (
                        <Spinner />
                      ) : stepState === "failed" ? (
                        <span className="codex-ui-timeline-error-dot" />
                      ) : isToolStep ? (
                        <ToolIcon
                          isMcpToolCall={entry.item.type === "mcpToolCall"}
                        />
                      ) : (
                        <CheckIcon />
                      )}
                    </span>
                    <div className="codex-ui-timeline-content">
                      <CodexProcessItem
                        customContent={
                          customHiddenById.has(entry.id)
                            ? customHiddenById.get(entry.id)
                            : undefined
                        }
                        itemState={entry}
                        turn={turn}
                      />
                    </div>
                  </div>
                );
              })}
              {turn.status === "inProgress" && process.length === 0 ? (
                <div className="codex-ui-timeline-step" data-state="running">
                  <span aria-hidden="true" className="codex-ui-timeline-node">
                    <Spinner />
                  </span>
                  <div className="codex-ui-timeline-content">
                    <div className="codex-ui-process-row codex-ui-muted">
                      <span>{config.labels.starting}</span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </details>
      ) : null}
      {approvals.length > 0 ? (
        <CodexApprovalHistory approvals={approvals} />
      ) : null}
      <div className="codex-ui-final-answer">
        {finals.map((entry) => (
          <CodexAgentMessage
            itemState={entry}
            key={entry.id}
            tone="answer"
            turn={turn}
          />
        ))}
        {generatedImages.length > 0 ? (
          <div className="codex-ui-generated-gallery">
            {generatedImages.map((image) => (
              <div className="codex-ui-generated-image" key={image.id}>
                {config.renderImage(image.source, image.alt)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      {turn.error ? (
        <CodexRenderedError
          context={{ scope: "turn", error: turn.error, turn }}
        />
      ) : null}
      {showReplyFooter ? (
        <footer className="codex-ui-turn-footer">
          <div className="codex-ui-turn-meta">
            {replyTimestamp ? (
              <>
                <time dateTime={replyTimestampIso} suppressHydrationWarning>
                  {replyTimestamp}
                </time>
                <span aria-hidden="true" className="codex-ui-turn-meta-sep">
                  ·
                </span>
              </>
            ) : null}
            <span>{elapsedText}</span>
          </div>
          {finalCopyText || canRetry ? (
            <div className="codex-ui-turn-actions">
              {finalCopyText ? (
                <button
                  aria-label={
                    copied
                      ? (config.labels.copiedReply ?? "Copied")
                      : (config.labels.copyReply ?? "Copy reply")
                  }
                  className="codex-ui-copy-btn"
                  data-copied={copied ? "true" : "false"}
                  onClick={() => void handleCopy()}
                  title={
                    copied
                      ? (config.labels.copiedReply ?? "Copied")
                      : (config.labels.copyReply ?? "Copy reply")
                  }
                  type="button"
                >
                  {copied ? <CheckIcon /> : <CopyIcon />}
                  {copied ? (
                    <span>{config.labels.copiedReply ?? "Copied"}</span>
                  ) : null}
                </button>
              ) : null}
              {canRetry ? (
                <button
                  aria-label={config.labels.retryReply ?? "Retry"}
                  className="codex-ui-copy-btn codex-ui-retry-btn"
                  disabled={retryDisabled}
                  onClick={handleRetry}
                  title={config.labels.retryReply ?? "Retry"}
                  type="button"
                >
                  <RetryIcon />
                </button>
              ) : null}
            </div>
          ) : null}
        </footer>
      ) : null}
    </article>
  );
}

function getStepNodeState(
  entry: CodexItemState,
): "running" | "completed" | "failed" {
  if (entry.lifecycle === "started") return "running";
  if (getItemError(entry)) return "failed";
  const item = entry.item;
  if ("status" in item && item.status === "failed") return "failed";
  return "completed";
}

function getActiveProcessLabel(
  turn: CodexTurnState,
  process: CodexItemState[],
  hasFinals: boolean,
  config: ReturnType<typeof useCodexUiConfig>,
): string | null {
  if (turn.status !== "inProgress") return null;
  for (let i = process.length - 1; i >= 0; i -= 1) {
    const entry = process[i];
    if (!entry || entry.lifecycle !== "started") continue;
    const presentation =
      config.getToolPresentation === defaultToolPresentation
        ? defaultToolPresentation(entry, config.labels)
        : config.getToolPresentation(entry);
    if (presentation?.label) return presentation.label;
  }
  if (hasFinals) return null;
  for (let i = process.length - 1; i >= 0; i -= 1) {
    const entry = process[i];
    if (!entry) continue;
    if (entry.item.type === "agentMessage") {
      const summary = summarizeCommentaryLine(entry.item.text);
      if (summary) return summary;
      continue;
    }
    const presentation =
      config.getToolPresentation === defaultToolPresentation
        ? defaultToolPresentation(entry, config.labels)
        : config.getToolPresentation(entry);
    if (presentation?.label) return presentation.label;
  }
  return null;
}

function CodexProcessItem({
  customContent,
  itemState,
  turn,
}: {
  customContent?: ReactNode;
  itemState: CodexItemState;
  turn: CodexTurnState;
}) {
  const config = useCodexUiConfig();
  const custom =
    customContent !== undefined
      ? customContent
      : config.renderItem?.(itemState, turn);
  if (custom !== undefined) return custom;
  const item = itemState.item;
  if (item.type === "agentMessage") {
    return (
      <CodexAgentMessage itemState={itemState} tone="commentary" turn={turn} />
    );
  }
  if (item.type === "hookPrompt") {
    return (
      <div className="codex-ui-hook-prompt">
        <strong>{config.labels.hookPrompt}</strong>
        {item.fragments.map((fragment) => (
          <div key={fragment.hookRunId}>
            {config.renderMarkdown(fragment.text, "commentary")}
          </div>
        ))}
      </div>
    );
  }
  if (item.type === "reasoning") {
    return <CodexReasoning itemState={itemState} />;
  }
  if (item.type === "plan") {
    return item.text ? (
      <div className="codex-ui-process-row">
        <ReasoningIcon />
        {config.renderMarkdown(item.text, "commentary")}
      </div>
    ) : null;
  }

  return <CodexToolCall hideGeneratedImage hideIcon itemState={itemState} />;
}

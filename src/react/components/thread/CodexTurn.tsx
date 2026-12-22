"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type CodexApprovalState,
  type CodexItemState,
  type CodexTurnState,
  selectTurnItems,
} from "../../../core/index.js";
import {
  type CodexErrorRenderContext,
  CodexUiConfigProvider,
  useCodexUiConfig,
} from "../../context/ui-config-context.js";
import {
  type CodexMarkdownTone,
  type CodexToolPresentation,
  type CodexUiLabels,
  formatDuration,
  getTurnDuration,
  isRenderableImageSource,
} from "../../presentation.js";
import { CodexApprovalHistory } from "../approval/CodexApproval.js";
import { CheckIcon, CopyIcon, ReasoningIcon, Spinner } from "../icons/Icons.js";
import { CodexAgentMessage } from "../items/CodexAgentMessage.js";
import { CodexReasoning } from "../items/CodexReasoning.js";
import { CodexToolCall } from "../items/CodexToolCall.js";
import { CodexUserMessage } from "../items/CodexUserMessage.js";
import { getItemError, ToolDetails } from "../items/ToolDetails.js";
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
};

export function CodexTurn({
  approvals = [],
  getToolPresentation,
  labels: labelOverrides,
  now,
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
    <CodexTurnInner approvals={approvals} now={now} turn={turn} />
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
}

function CodexTurnInner({
  approvals,
  now,
  turn,
}: {
  approvals: CodexApprovalState[];
  now?: number;
  turn: CodexTurnState;
}) {
  const config = useCodexUiConfig();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        globalThis.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const items = selectTurnItems(turn);
  const users: CodexItemState[] = [];
  const finals: CodexItemState[] = [];
  const process: CodexItemState[] = [];
  const generatedImages: Array<{
    id: string;
    source: string;
    alt: string;
  }> = [];

  for (const entry of items) {
    if (entry.item.type === "userMessage") {
      users.push(entry);
    } else if (
      entry.item.type === "agentMessage" &&
      entry.item.phase !== "commentary"
    ) {
      finals.push(entry);
    } else {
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

  const hasProcess =
    process.length > 0 || Boolean(turn.plan) || Boolean(turn.diff);
  const stepCount = process.length + (turn.plan ? 1 : 0) + (turn.diff ? 1 : 0);
  const showProcess =
    turn.status !== "completed" || hasProcess || Boolean(turn.error);

  const activeLabel = getActiveProcessLabel(turn, process, config);
  const finalCopyText = finals
    .map((entry) =>
      entry.item.type === "agentMessage" ? entry.item.text.trim() : "",
    )
    .filter(Boolean)
    .join("\n\n");

  const showReplyFooter =
    turn.status !== "inProgress" &&
    (finals.length > 0 || generatedImages.length > 0);
  const turnDuration = formatDuration(
    getTurnDuration(turn, now ?? turn.completedAt ?? turn.startedAt ?? 0),
  );
  const elapsedText = config.labels.elapsed
    ? config.labels.elapsed(turnDuration)
    : turnDuration;
  const stepText =
    stepCount > 0
      ? (config.labels.stepCount?.(stepCount) ??
        `${stepCount} ${stepCount === 1 ? "step" : "steps"}`)
      : null;

  const handleCopy = async () => {
    if (!finalCopyText || !globalThis.navigator?.clipboard?.writeText) return;
    try {
      await globalThis.navigator.clipboard.writeText(finalCopyText);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        globalThis.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = globalThis.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      // Clipboard API may reject in restricted contexts
    }
  };

  return (
    <article className="codex-ui-turn" data-status={turn.status}>
      {users.map((entry) => (
        <CodexUserMessage itemState={entry} key={entry.id} turn={turn} />
      ))}
      {showProcess ? (
        <details
          className="codex-ui-process"
          open={turn.status === "inProgress"}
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
                      ) : (
                        <CheckIcon />
                      )}
                    </span>
                    <div className="codex-ui-timeline-content">
                      <CodexProcessItem itemState={entry} turn={turn} />
                    </div>
                  </div>
                );
              })}
              {turn.diff ? (
                <div className="codex-ui-timeline-step" data-state="completed">
                  <span aria-hidden="true" className="codex-ui-timeline-node">
                    <CheckIcon />
                  </span>
                  <div className="codex-ui-timeline-content">
                    <ToolDetails
                      label={config.labels.changes}
                      text={turn.diff}
                    />
                  </div>
                </div>
              ) : null}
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
      {showReplyFooter ? (
        <footer className="codex-ui-turn-footer">
          <div className="codex-ui-turn-meta">
            <span>{elapsedText}</span>
            {stepText ? (
              <>
                <span aria-hidden="true" className="codex-ui-turn-meta-sep">
                  ·
                </span>
                <span>{stepText}</span>
              </>
            ) : null}
          </div>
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
        </footer>
      ) : null}
      {turn.error ? (
        <CodexRenderedError
          context={{ scope: "turn", error: turn.error, turn }}
        />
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
  config: ReturnType<typeof useCodexUiConfig>,
): string | null {
  if (turn.status !== "inProgress") return null;
  for (let i = process.length - 1; i >= 0; i -= 1) {
    const entry = process[i];
    if (!entry || entry.lifecycle !== "started") continue;
    const presentation = config.getToolPresentation(entry);
    if (presentation?.label) return presentation.label;
  }
  return null;
}

function CodexProcessItem({
  itemState,
  turn,
}: {
  itemState: CodexItemState;
  turn: CodexTurnState;
}) {
  const config = useCodexUiConfig();
  const custom = config.renderItem?.(itemState, turn);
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

  return <CodexToolCall hideGeneratedImage itemState={itemState} />;
}

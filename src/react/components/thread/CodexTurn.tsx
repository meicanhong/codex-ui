import type { ReactNode } from "react";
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
import type {
  CodexMarkdownTone,
  CodexToolPresentation,
  CodexUiLabels,
} from "../../presentation.js";
import { CodexApprovalHistory } from "../approval/CodexApproval.js";
import { ReasoningIcon, Spinner } from "../icons/Icons.js";
import { CodexAgentMessage } from "../items/CodexAgentMessage.js";
import { CodexReasoning } from "../items/CodexReasoning.js";
import { CodexToolCall } from "../items/CodexToolCall.js";
import { CodexUserMessage } from "../items/CodexUserMessage.js";
import { ToolDetails } from "../items/ToolDetails.js";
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
  const items = selectTurnItems(turn);
  const users: CodexItemState[] = [];
  const finals: CodexItemState[] = [];
  const process: CodexItemState[] = [];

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
    }
  }

  const hasProcess =
    process.length > 0 || Boolean(turn.plan) || Boolean(turn.diff);

  return (
    <article className="codex-ui-turn" data-status={turn.status}>
      {users.map((entry) => (
        <CodexUserMessage itemState={entry} key={entry.id} turn={turn} />
      ))}
      <details className="codex-ui-process" open={turn.status === "inProgress"}>
        <summary>
          <CodexRunStatus now={now} turn={turn} />
        </summary>
        {hasProcess || turn.status === "inProgress" ? (
          <div className="codex-ui-process-items">
            {turn.plan ? <CodexPlan plan={turn.plan} /> : null}
            {process.map((entry) => (
              <CodexProcessItem itemState={entry} key={entry.id} turn={turn} />
            ))}
            {turn.diff ? (
              <ToolDetails label={config.labels.changes} text={turn.diff} />
            ) : null}
            {turn.status === "inProgress" && process.length === 0 ? (
              <div className="codex-ui-process-row codex-ui-muted">
                <Spinner />
                <span>{config.labels.starting}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </details>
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
      </div>
      {turn.error ? (
        <CodexRenderedError
          context={{ scope: "turn", error: turn.error, turn }}
        />
      ) : null}
    </article>
  );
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

  return <CodexToolCall itemState={itemState} />;
}

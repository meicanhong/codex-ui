import type { ReactNode } from "react";
import {
  type CodexItemState,
  type CodexThreadState,
  type CodexTurnState,
  selectTurns,
} from "../../../core/index.js";
import {
  type CodexEmptyRenderContext,
  type CodexErrorRenderContext,
  CodexUiConfigProvider,
  useCodexUiConfig,
} from "../../context/ui-config-context.js";
import {
  type CodexMarkdownTone,
  type CodexToolPresentation,
  type CodexUiLabels,
  joinClassNames,
} from "../../presentation.js";
import { selectApprovalHistory } from "../approval/approval-format.js";
import { CodexApprovalHistory } from "../approval/CodexApproval.js";
import { SparkIcon } from "../icons/Icons.js";
import { CodexRenderedError } from "./CodexError.js";
import { CodexTurn } from "./CodexTurn.js";

export type CodexThreadViewProps = {
  state: CodexThreadState;
  now?: number;
  className?: string;
  showTokenUsage?: boolean;
  labels?: Partial<CodexUiLabels>;
  renderMarkdown?: (text: string, tone: CodexMarkdownTone) => ReactNode;
  renderImage?: (source: string, alt: string) => ReactNode;
  renderItem?: (
    item: CodexItemState,
    turn: CodexTurnState,
  ) => ReactNode | undefined;
  renderEmpty?: (context: CodexEmptyRenderContext) => ReactNode | undefined;
  renderError?: (context: CodexErrorRenderContext) => ReactNode | undefined;
  getToolPresentation?: (item: CodexItemState) => CodexToolPresentation | null;
};

export function CodexThreadView({
  className,
  getToolPresentation,
  labels,
  now,
  renderEmpty,
  renderError,
  renderImage,
  renderItem,
  renderMarkdown,
  showTokenUsage = false,
  state,
}: CodexThreadViewProps) {
  return (
    <CodexUiConfigProvider
      getToolPresentation={getToolPresentation}
      labels={labels}
      renderError={renderError}
      renderImage={renderImage}
      renderItem={renderItem}
      renderMarkdown={renderMarkdown}
    >
      <CodexThreadViewInner
        className={className}
        now={now}
        renderEmpty={renderEmpty}
        showTokenUsage={showTokenUsage}
        state={state}
      />
    </CodexUiConfigProvider>
  );
}

function CodexThreadViewInner({
  className,
  now,
  renderEmpty,
  showTokenUsage,
  state,
}: {
  className?: string;
  now?: number;
  renderEmpty?: CodexThreadViewProps["renderEmpty"];
  showTokenUsage: boolean;
  state: CodexThreadState;
}) {
  const { labels } = useCodexUiConfig();
  const turns = selectTurns(state);
  const approvalHistory = selectApprovalHistory(state);

  if (turns.length === 0) {
    const customEmpty = renderEmpty?.({ labels, state });
    return (
      <div
        className={joinClassNames("codex-ui-thread codex-ui-empty", className)}
      >
        {customEmpty === undefined ? (
          <>
            <span aria-hidden="true" className="codex-ui-empty-mark">
              <SparkIcon />
            </span>
            <h2>{labels.emptyTitle}</h2>
            <p>{labels.emptyDescription}</p>
          </>
        ) : (
          customEmpty
        )}
        {state.lastError ? (
          <CodexRenderedError
            context={{ scope: "thread", error: state.lastError, state }}
          />
        ) : null}
        {approvalHistory.length > 0 ? (
          <CodexApprovalHistory approvals={approvalHistory} />
        ) : null}
      </div>
    );
  }

  const unscopedApprovals = approvalHistory.filter(
    (approval) =>
      !approval.turnId || state.turnsById[approval.turnId] === undefined,
  );

  return (
    <div className={joinClassNames("codex-ui-thread", className)}>
      {turns.map((turn) => (
        <CodexTurn
          approvals={approvalHistory.filter(
            (approval) => approval.turnId === turn.id,
          )}
          key={turn.id}
          now={now}
          turn={turn}
        />
      ))}
      {unscopedApprovals.length > 0 ? (
        <CodexApprovalHistory approvals={unscopedApprovals} />
      ) : null}
      {state.lastError ? (
        <CodexRenderedError
          context={{ scope: "thread", error: state.lastError, state }}
        />
      ) : null}
      {showTokenUsage && state.tokenUsage ? (
        <div className="codex-ui-token-usage">
          {labels.tokenUsage(state.tokenUsage.total.totalTokens)}
        </div>
      ) : null}
    </div>
  );
}

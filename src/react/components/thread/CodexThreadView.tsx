import { type ReactNode, useMemo } from "react";
import {
  type CodexApprovalState,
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
import { selectApprovalHistoryByMap } from "../approval/approval-format.js";
import { CodexApprovalHistory } from "../approval/CodexApproval.js";
import { SparkIcon } from "../icons/Icons.js";
import { CodexRenderedError } from "./CodexError.js";
import { CodexTurn } from "./CodexTurn.js";

const EMPTY_APPROVALS: CodexApprovalState[] = [];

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
  onRetryTurn?: (turn: CodexTurnState) => void;
};

export function CodexThreadView({
  className,
  getToolPresentation,
  labels,
  now,
  onRetryTurn,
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
        onRetryTurn={onRetryTurn}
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
  onRetryTurn,
  renderEmpty,
  showTokenUsage,
  state,
}: {
  className?: string;
  now?: number;
  onRetryTurn?: CodexThreadViewProps["onRetryTurn"];
  renderEmpty?: CodexThreadViewProps["renderEmpty"];
  showTokenUsage: boolean;
  state: CodexThreadState;
}) {
  const { labels } = useCodexUiConfig();
  const turns = selectTurns(state);
  const approvalHistory = useMemo(
    () => selectApprovalHistoryByMap(state.approvalsById),
    [state.approvalsById],
  );
  const { approvalsByTurnId, unscopedApprovals } = useMemo(() => {
    const byTurn = new Map<string, CodexApprovalState[]>();
    const unscoped: CodexApprovalState[] = [];
    for (const approval of approvalHistory) {
      if (
        approval.turnId &&
        Object.hasOwn(state.turnsById, approval.turnId) &&
        state.turnsById[approval.turnId] !== undefined
      ) {
        const list = byTurn.get(approval.turnId);
        if (list) {
          list.push(approval);
        } else {
          byTurn.set(approval.turnId, [approval]);
        }
      } else {
        unscoped.push(approval);
      }
    }
    return { approvalsByTurnId: byTurn, unscopedApprovals: unscoped };
  }, [approvalHistory, state.turnsById]);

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

  return (
    <div className={joinClassNames("codex-ui-thread", className)}>
      {turns.map((turn) => (
        <CodexTurn
          approvals={approvalsByTurnId.get(turn.id) ?? EMPTY_APPROVALS}
          key={turn.id}
          now={now}
          onRetryTurn={onRetryTurn}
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

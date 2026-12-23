"use client";

import type { ReactNode } from "react";
import {
  type CodexJsonValue,
  type CodexServerRequestState,
  selectPendingApprovals,
  selectPendingServerRequests,
} from "../../../core/index.js";
import {
  useCodexThreadActions,
  useCodexThreadState,
} from "../../context/thread-context.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import type { CodexUiLabels } from "../../presentation.js";
import { findApprovalItem } from "./approval-format.js";
import { CodexApproval } from "./CodexApproval.js";
import { CodexUserInputRequest } from "./CodexUserInputRequest.js";

export type CodexApprovalsProps = {
  labels?: Partial<CodexUiLabels>;
  renderServerRequest?: (
    request: CodexServerRequestState,
    respond: (result: CodexJsonValue) => Promise<boolean>,
  ) => ReactNode | undefined;
};

export function CodexApprovals({
  labels: labelOverrides,
  renderServerRequest,
}: CodexApprovalsProps) {
  const state = useCodexThreadState();
  const { respondToApproval, respondToServerRequest, transport } =
    useCodexThreadActions();
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  const approvals = selectPendingApprovals(state);
  const approvalIds = new Set(
    approvals.map((entry) => String(entry.requestId)),
  );
  const otherRequests = selectPendingServerRequests(state).filter(
    (entry) => !approvalIds.has(String(entry.requestId)),
  );
  if (approvals.length === 0 && otherRequests.length === 0) return null;
  return (
    <div className="codex-ui-approvals">
      {approvals.map((approval) => (
        <CodexApproval
          approval={approval}
          enabled={transport.capabilities.approvals}
          itemState={findApprovalItem(state, approval)}
          key={String(approval.requestId)}
          labels={labels}
          onDecision={(decision) =>
            respondToApproval(approval.requestId, decision)
          }
        />
      ))}
      {otherRequests.map((request) => {
        const respond = (result: CodexJsonValue) =>
          respondToServerRequest(request.requestId, result);
        const custom = renderServerRequest?.(request, respond);
        if (custom !== undefined) {
          return <div key={String(request.requestId)}>{custom}</div>;
        }
        if (request.method === "item/tool/requestUserInput") {
          return (
            <CodexUserInputRequest
              enabled={transport.capabilities.serverRequests}
              key={String(request.requestId)}
              labels={labels}
              onRespond={respond}
              request={request}
            />
          );
        }
        return (
          <section
            className="codex-ui-approval-card codex-ui-request-pending"
            key={String(request.requestId)}
          >
            <strong>{labels.approvalTitle}</strong>
            <p>{labels.serverRequestPending(request.method)}</p>
          </section>
        );
      })}
    </div>
  );
}

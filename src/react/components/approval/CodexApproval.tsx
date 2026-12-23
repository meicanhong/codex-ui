"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CodexApprovalDecision,
  CodexApprovalState,
  CodexItemState,
} from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import type { CodexUiLabels } from "../../presentation.js";
import {
  approvalDecisionKey,
  approvalDecisionPresentation,
  approvalStatusPresentation,
  getApprovalContextDetails,
} from "./approval-format.js";

export type CodexApprovalProps = {
  approval: CodexApprovalState;
  enabled: boolean;
  itemState?: CodexItemState;
  labels?: Partial<CodexUiLabels>;
  onDecision: (decision: CodexApprovalDecision) => Promise<boolean>;
};

export function CodexApproval({
  approval,
  enabled,
  itemState,
  labels: labelOverrides,
  onDecision,
}: CodexApprovalProps) {
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  const [resolving, setResolving] = useState(false);
  const [failed, setFailed] = useState(false);
  const resolvingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const contextDetails = getApprovalContextDetails(approval, itemState, labels);
  const decide = async (decision: CodexApprovalDecision) => {
    if (!enabled || resolvingRef.current) return;
    resolvingRef.current = true;
    setResolving(true);
    setFailed(false);
    try {
      const resolved = await onDecision(decision);
      if (mountedRef.current && !resolved) {
        setFailed(true);
      }
    } catch {
      if (mountedRef.current) {
        setFailed(true);
      }
    } finally {
      resolvingRef.current = false;
      if (mountedRef.current) {
        setResolving(false);
      }
    }
  };

  return (
    <section
      aria-busy={resolving}
      className="codex-ui-approval-card"
      data-status="pending"
    >
      <div className="codex-ui-approval-status">
        <span aria-hidden="true" className="codex-ui-approval-status-mark" />
        {labels.approvalWaiting}
      </div>
      <strong>{labels.approvalTitle}</strong>
      <p>{approval.reason || approval.method}</p>
      {contextDetails.length > 0 ? (
        <dl className="codex-ui-approval-details">
          {contextDetails.map((detail) => (
            <div className="codex-ui-approval-detail" key={detail.label}>
              <dt>{detail.label}</dt>
              <dd>
                <code>{detail.value}</code>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {!enabled ? <p>{labels.approvalUnavailable}</p> : null}
      {failed ? (
        <p className="codex-ui-approval-error" role="alert">
          {labels.approvalFailed}
        </p>
      ) : null}
      {enabled ? (
        <div className="codex-ui-approval-actions">
          {approval.availableDecisions.map((decision, index) => {
            const presentation = approvalDecisionPresentation(decision, labels);
            return (
              <button
                className="codex-ui-approval-action"
                data-primary={presentation.primary || undefined}
                disabled={resolving}
                key={`${approvalDecisionKey(decision)}:${index}`}
                onClick={() => void decide(decision)}
                type="button"
              >
                {presentation.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

export function CodexApprovalHistory({
  approvals,
  labels: labelOverrides,
}: {
  approvals: CodexApprovalState[];
  labels?: Partial<CodexUiLabels>;
}) {
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  return (
    <div className="codex-ui-approval-history">
      {approvals.map((approval) => {
        const presentation = approvalStatusPresentation(approval, labels);
        return (
          <div
            className="codex-ui-approval-history-row"
            data-status={presentation.status}
            key={String(approval.requestId)}
          >
            <span
              aria-hidden="true"
              className="codex-ui-approval-status-mark"
            />
            <span className="codex-ui-approval-history-label">
              {presentation.label}
            </span>
            <span className="codex-ui-approval-history-detail">
              {approval.reason || approval.method}
            </span>
          </div>
        );
      })}
    </div>
  );
}

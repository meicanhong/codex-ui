import type {
  CodexApprovalDecision,
  CodexApprovalState,
  CodexItemState,
  CodexJsonObject,
  CodexJsonValue,
  CodexThreadState,
} from "../../../core/index.js";
import { type CodexUiLabels, truncateText } from "../../presentation.js";

const APPROVAL_VALUE_LIMIT = 2_000;

export function findApprovalItem(
  state: CodexThreadState,
  approval: CodexApprovalState,
) {
  if (!approval.turnId || !approval.itemId) return undefined;
  if (!Object.hasOwn(state.turnsById, approval.turnId)) return undefined;
  const turn = state.turnsById[approval.turnId];
  if (!turn || !Object.hasOwn(turn.itemsById, approval.itemId))
    return undefined;
  return turn.itemsById[approval.itemId];
}

export function selectApprovalHistoryByMap(
  approvalsById: CodexThreadState["approvalsById"],
) {
  return Object.values(approvalsById)
    .filter((approval) => approval.status !== "pending")
    .sort((left, right) => {
      const leftTime = left.resolvedAt ?? left.startedAtMs ?? 0;
      const rightTime = right.resolvedAt ?? right.startedAtMs ?? 0;
      return leftTime - rightTime;
    });
}

export function selectApprovalHistory(state: CodexThreadState) {
  return selectApprovalHistoryByMap(state.approvalsById);
}

export function approvalStatusPresentation(
  approval: CodexApprovalState,
  labels: CodexUiLabels,
) {
  if (approval.status === "failed") {
    return { label: labels.approvalCanceled, status: "canceled" as const };
  }
  if (approval.decision === "decline") {
    return { label: labels.approvalRejected, status: "rejected" as const };
  }
  if (approval.decision === "cancel") {
    return { label: labels.approvalCanceled, status: "canceled" as const };
  }
  if (
    approval.decision &&
    typeof approval.decision === "object" &&
    "applyNetworkPolicyAmendment" in approval.decision &&
    approval.decision.applyNetworkPolicyAmendment.network_policy_amendment
      .action === "deny"
  ) {
    return { label: labels.approvalRejected, status: "rejected" as const };
  }
  if (approval.decision) {
    return { label: labels.approvalAccepted, status: "accepted" as const };
  }
  return { label: labels.approvalResolved, status: "resolved" as const };
}

export function getApprovalContextDetails(
  approval: CodexApprovalState,
  itemState: CodexItemState | undefined,
  labels: CodexUiLabels,
) {
  const params = approval.params;
  const command =
    stringValue(params.command) ??
    stringArray(params.command)?.join(" ") ??
    commandActionsValue(params.commandActions);
  const cwd = stringValue(params.cwd);
  const networkContext = objectValue(params.networkApprovalContext);
  const networkHost =
    stringValue(networkContext?.host) ?? proposedNetworkHost(params);
  const fileChanges = objectValue(params.fileChanges);
  const files = new Set(fileChanges ? Object.keys(fileChanges) : []);
  if (itemState?.item.type === "fileChange") {
    for (const change of itemState.item.changes) files.add(change.path);
  }
  const grantRoot = stringValue(params.grantRoot);
  return [
    command
      ? {
          label: labels.approvalCommand,
          value: truncateText(command, APPROVAL_VALUE_LIMIT),
        }
      : null,
    cwd
      ? {
          label: labels.approvalWorkingDirectory,
          value: truncateText(cwd, APPROVAL_VALUE_LIMIT),
        }
      : null,
    networkHost
      ? {
          label: labels.approvalNetworkHost,
          value: truncateText(networkHost, APPROVAL_VALUE_LIMIT),
        }
      : null,
    files.size > 0
      ? {
          label: labels.approvalFiles,
          value: truncateText([...files].join("\n"), APPROVAL_VALUE_LIMIT),
        }
      : null,
    grantRoot
      ? {
          label: labels.approvalWriteRoot,
          value: truncateText(grantRoot, APPROVAL_VALUE_LIMIT),
        }
      : null,
  ].filter((detail): detail is { label: string; value: string } =>
    Boolean(detail),
  );
}

export function approvalDecisionPresentation(
  decision: CodexApprovalDecision,
  labels: CodexUiLabels,
) {
  if (decision === "accept") return { label: labels.approve, primary: true };
  if (decision === "acceptForSession") {
    return { label: labels.approveForSession, primary: true };
  }
  if (decision === "decline") return { label: labels.decline, primary: false };
  if (decision === "cancel") return { label: labels.cancel, primary: false };
  if ("acceptWithExecpolicyAmendment" in decision) {
    return { label: labels.approveWithExecPolicy, primary: true };
  }
  if ("applyNetworkPolicyAmendment" in decision) {
    const amendment =
      decision.applyNetworkPolicyAmendment.network_policy_amendment;
    return {
      label: labels.applyNetworkPolicy(amendment.host, amendment.action),
      primary: amendment.action === "allow",
    };
  }
  return { label: labels.approvalResolved, primary: false };
}

export function approvalDecisionKey(decision: CodexApprovalDecision) {
  return typeof decision === "string" ? decision : JSON.stringify(decision);
}

function commandActionsValue(value: CodexJsonValue | undefined) {
  if (!Array.isArray(value)) return null;
  const commands = value.flatMap((entry) => {
    const command = stringValue(objectValue(entry)?.command);
    return command ? [command] : [];
  });
  return commands.length > 0 ? commands.join(" && ") : null;
}

function proposedNetworkHost(params: CodexJsonObject) {
  const amendments = params.proposedNetworkPolicyAmendments;
  if (!Array.isArray(amendments)) return null;
  for (const amendment of amendments) {
    const host = stringValue(objectValue(amendment)?.host);
    if (host) return host;
  }
  return null;
}

function objectValue(value: CodexJsonValue | undefined) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function stringValue(value: CodexJsonValue | undefined) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function stringArray(value: CodexJsonValue | undefined) {
  return Array.isArray(value) &&
    value.every((entry) => typeof entry === "string")
    ? value
    : null;
}

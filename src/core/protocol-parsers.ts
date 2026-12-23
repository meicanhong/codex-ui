import type {
  CodexApprovalDecision,
  CodexAppServerEnvelope,
  CodexNetworkPolicyAmendment,
} from "./events.js";
import { asObject, isString, readNumber, readString } from "./json.js";
import type {
  CodexErrorInfo,
  CodexJsonValue,
  CodexThreadTokenUsage,
  CodexTurnError,
  CodexTurnStatus,
} from "./protocol.js";

export const LEGACY_APPROVAL_METHODS = [
  "applyPatchApproval",
  "execCommandApproval",
] as const;

export function isLegacyApprovalRequest(method: string): boolean {
  return (LEGACY_APPROVAL_METHODS as readonly string[]).includes(method);
}

export function isApprovalRequest(method: string): boolean {
  return (
    method === "item/commandExecution/requestApproval" ||
    method === "item/fileChange/requestApproval" ||
    isLegacyApprovalRequest(method)
  );
}

export function parseTurnStatus(
  value: CodexJsonValue | undefined,
): CodexTurnStatus | null {
  return value === "completed" ||
    value === "interrupted" ||
    value === "failed" ||
    value === "inProgress"
    ? value
    : null;
}

export function parseTurnError(
  value: CodexJsonValue | undefined,
): CodexTurnError | null {
  if (value === null || value === undefined) return null;
  const error = asObject(value);
  const message = readString(error?.message);
  if (!error || message === null) return null;
  return {
    message,
    codexErrorInfo: parseCodexErrorInfo(error.codexErrorInfo),
    additionalDetails: readString(error.additionalDetails),
  };
}

export function parseCodexErrorInfo(
  value: CodexJsonValue | undefined,
): CodexErrorInfo | null {
  if (
    value === "contextWindowExceeded" ||
    value === "usageLimitExceeded" ||
    value === "serverOverloaded" ||
    value === "cyberPolicy" ||
    value === "internalServerError" ||
    value === "unauthorized" ||
    value === "badRequest" ||
    value === "threadRollbackFailed" ||
    value === "sandboxError" ||
    value === "other"
  ) {
    return value;
  }
  const object = asObject(value);
  if (!object) return null;
  const httpKeys = [
    "httpConnectionFailed",
    "responseStreamConnectionFailed",
    "responseStreamDisconnected",
    "responseTooManyFailedAttempts",
  ] as const;
  for (const key of httpKeys) {
    const details = Object.hasOwn(object, key) ? asObject(object[key]) : null;
    if (!details) continue;
    const rawStatus = Object.hasOwn(details, "httpStatusCode")
      ? details.httpStatusCode
      : undefined;
    const status = readNumber(rawStatus);
    if (rawStatus === undefined || rawStatus === null || status !== null) {
      return { [key]: { httpStatusCode: status } } as CodexErrorInfo;
    }
  }
  const activeTurn = asObject(object.activeTurnNotSteerable);
  const turnKind = readString(activeTurn?.turnKind);
  return turnKind === "review" || turnKind === "compact"
    ? { activeTurnNotSteerable: { turnKind } }
    : null;
}

export function parseTokenUsage(
  value: CodexJsonValue | undefined,
): CodexThreadTokenUsage | null {
  const usage = asObject(value);
  const total = parseTokenBreakdown(usage?.total);
  const last = parseTokenBreakdown(usage?.last);
  if (!usage || !total || !last) return null;
  return {
    total,
    last,
    modelContextWindow: readNumber(usage.modelContextWindow),
  };
}

function parseTokenBreakdown(value: CodexJsonValue | undefined) {
  const breakdown = asObject(value);
  if (!breakdown) return null;
  const keys = [
    "totalTokens",
    "inputTokens",
    "cachedInputTokens",
    "outputTokens",
    "reasoningOutputTokens",
  ] as const;
  const values = keys.map((key) => readNumber(breakdown[key]));
  if (values.some((entry) => entry === null)) return null;
  return {
    totalTokens: values[0] as number,
    inputTokens: values[1] as number,
    cachedInputTokens: values[2] as number,
    outputTokens: values[3] as number,
    reasoningOutputTokens: values[4] as number,
  };
}

export function parseAvailableApprovalDecisions(
  event: Extract<CodexAppServerEnvelope, { kind: "serverRequest" }>,
): CodexApprovalDecision[] | null {
  const raw = event.params.availableDecisions;
  if (raw === undefined || raw === null) {
    return deriveDefaultApprovalDecisions(event);
  }
  if (!Array.isArray(raw)) {
    return null;
  }

  const decisions: CodexApprovalDecision[] = [];
  for (const value of raw) {
    const decision = parseApprovalDecision(value);
    if (decision) decisions.push(decision);
  }
  if (raw.length > 0 && decisions.length === 0) {
    return deriveDefaultApprovalDecisions(event);
  }
  return decisions;
}

export function deriveDefaultApprovalDecisions(
  event: Extract<CodexAppServerEnvelope, { kind: "serverRequest" }>,
): CodexApprovalDecision[] {
  if (
    event.method === "item/fileChange/requestApproval" ||
    event.method === "applyPatchApproval"
  ) {
    return ["accept", "acceptForSession", "cancel"];
  }
  if (event.method === "execCommandApproval") {
    return ["accept", "cancel"];
  }

  const networkContext = asObject(event.params.networkApprovalContext);
  if (networkContext) {
    const decisions: CodexApprovalDecision[] = ["accept", "acceptForSession"];
    const amendments = event.params.proposedNetworkPolicyAmendments;
    if (Array.isArray(amendments)) {
      const amendment = amendments
        .map(parseNetworkPolicyAmendment)
        .find((entry) => entry?.action === "allow");
      if (amendment) {
        decisions.push({
          applyNetworkPolicyAmendment: {
            network_policy_amendment: amendment,
          },
        });
      }
    }
    decisions.push("cancel");
    return decisions;
  }

  if (asObject(event.params.additionalPermissions)) {
    return ["accept", "cancel"];
  }

  const decisions: CodexApprovalDecision[] = ["accept"];
  const execPolicy = event.params.proposedExecpolicyAmendment;
  if (Array.isArray(execPolicy) && execPolicy.every(isString)) {
    decisions.push({
      acceptWithExecpolicyAmendment: {
        execpolicy_amendment: execPolicy,
      },
    });
  }
  decisions.push("cancel");
  return decisions;
}

export function parseNetworkPolicyAmendment(
  value: CodexJsonValue | undefined,
): CodexNetworkPolicyAmendment | null {
  const amendment = asObject(value);
  const host = readString(amendment?.host);
  const action = amendment?.action;
  return host !== null && (action === "allow" || action === "deny")
    ? { host, action }
    : null;
}

export function parseApprovalDecision(
  value: CodexJsonValue,
): CodexApprovalDecision | null {
  if (
    value === "accept" ||
    value === "acceptForSession" ||
    value === "decline" ||
    value === "cancel"
  ) {
    return value;
  }

  const decision = asObject(value);
  const execPolicy = asObject(decision?.acceptWithExecpolicyAmendment);
  const amendment = execPolicy?.execpolicy_amendment;
  if (Array.isArray(amendment) && amendment.every(isString)) {
    return {
      acceptWithExecpolicyAmendment: {
        execpolicy_amendment: amendment,
      },
    };
  }

  const networkPolicy = asObject(decision?.applyNetworkPolicyAmendment);
  const networkAmendment = parseNetworkPolicyAmendment(
    networkPolicy?.network_policy_amendment,
  );
  return networkAmendment
    ? {
        applyNetworkPolicyAmendment: {
          network_policy_amendment: networkAmendment,
        },
      }
    : null;
}

import type { CodexAppServerEnvelope, CodexLocalEvent } from "../events.js";
import { readNumber, readString } from "../json.js";
import {
  isApprovalRequest,
  isLegacyApprovalRequest,
  parseAvailableApprovalDecisions,
} from "../protocol-parsers.js";
import type { CodexThreadState } from "../state.js";
import {
  getOwnRecordValue,
  preserveUnknown,
  resolveThreadId,
} from "./state-helpers.js";

export function applyApprovalResolved(
  state: CodexThreadState,
  event: Extract<CodexLocalEvent, { kind: "approvalResolved" }>,
): CodexThreadState {
  const key = String(event.requestId);
  const approval = getOwnRecordValue(state.approvalsById, key);
  if (!approval || approval.status !== "pending") return state;
  const request = getOwnRecordValue(state.serverRequestsById, key);
  return {
    ...state,
    approvalsById: {
      ...state.approvalsById,
      [key]: {
        ...approval,
        status: "resolved",
        decision: event.decision,
        resolvedAt: event.resolvedAt,
      },
    },
    serverRequestsById:
      request?.status === "pending"
        ? {
            ...state.serverRequestsById,
            [key]: {
              ...request,
              status: "resolved",
              resolvedAt: event.resolvedAt,
            },
          }
        : state.serverRequestsById,
  };
}

export function applyServerRequestResponded(
  state: CodexThreadState,
  event: Extract<CodexLocalEvent, { kind: "serverRequestResponded" }>,
): CodexThreadState {
  const key = String(event.requestId);
  const request = getOwnRecordValue(state.serverRequestsById, key);
  if (!request || request.status !== "pending") return state;
  const approval = getOwnRecordValue(state.approvalsById, key);
  return {
    ...state,
    serverRequestsById: {
      ...state.serverRequestsById,
      [key]: {
        ...request,
        status: "resolved",
        resolvedAt: event.resolvedAt,
      },
    },
    approvalsById:
      approval?.status === "pending"
        ? {
            ...state.approvalsById,
            [key]: {
              ...approval,
              status: "resolved",
              resolvedAt: event.resolvedAt,
            },
          }
        : state.approvalsById,
  };
}

export function applyServerRequest(
  state: CodexThreadState,
  event: Extract<CodexAppServerEnvelope, { kind: "serverRequest" }>,
): CodexThreadState {
  const key = String(event.requestId);
  const legacyApproval = isLegacyApprovalRequest(event.method);
  const threadId =
    readString(event.params.threadId) ??
    (legacyApproval ? readString(event.params.conversationId) : null);
  const turnId =
    readString(event.params.turnId) ??
    (legacyApproval ? findActiveTurnId(state, threadId) : null);
  const request = {
    requestId: event.requestId,
    method: event.method,
    threadId,
    turnId,
    itemId:
      readString(event.params.itemId) ??
      (legacyApproval ? readString(event.params.callId) : null),
    status: "pending" as const,
    receivedAt: event.receivedAt,
    resolvedAt: null,
    params: event.params,
    raw: event.raw,
  };
  if (isApprovalRequest(event.method)) {
    const availableDecisions = parseAvailableApprovalDecisions(event);
    if (!availableDecisions) {
      return preserveUnknown(state, event);
    }
    return {
      ...state,
      threadId: resolveThreadId(state.threadId, request.threadId),
      serverRequestsById: {
        ...state.serverRequestsById,
        [key]: request,
      },
      approvalsById: {
        ...state.approvalsById,
        [key]: {
          requestId: event.requestId,
          method: event.method,
          threadId: request.threadId,
          turnId: request.turnId,
          itemId: request.itemId,
          reason: readString(event.params.reason),
          startedAtMs: readNumber(event.params.startedAtMs),
          availableDecisions,
          status: "pending",
          decision: null,
          resolvedAt: null,
          params: event.params,
          raw: event.raw,
        },
      },
    };
  }
  return {
    ...state,
    threadId: state.threadId ?? request.threadId,
    serverRequestsById: {
      ...state.serverRequestsById,
      [key]: request,
    },
  };
}

export function applyServerRequestResolved(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const requestId = event.params.requestId;
  if (typeof requestId !== "string" && typeof requestId !== "number") {
    return preserveUnknown(state, event);
  }
  const key = String(requestId);
  const request = getOwnRecordValue(state.serverRequestsById, key);
  const approval = getOwnRecordValue(state.approvalsById, key);
  const canResolveRequest = request?.status === "pending";
  const canResolveApproval = approval?.status === "pending";
  if (!canResolveRequest && !canResolveApproval) return state;
  return {
    ...state,
    serverRequestsById: canResolveRequest
      ? {
          ...state.serverRequestsById,
          [key]: {
            ...request,
            status: "resolved",
            resolvedAt: event.receivedAt,
          },
        }
      : state.serverRequestsById,
    approvalsById: canResolveApproval
      ? {
          ...state.approvalsById,
          [key]: {
            ...approval,
            status: "resolved",
            resolvedAt: event.receivedAt,
          },
        }
      : state.approvalsById,
  };
}

export function failPendingRequests<
  T extends {
    status: "pending" | "resolved" | "failed";
    turnId: string | null;
    resolvedAt: number | null;
  },
>(records: Record<string, T>, turnId: string | null, failedAt: number) {
  let changed = false;
  const next = Object.fromEntries(
    Object.entries(records).map(([key, value]) => {
      if (
        value.status !== "pending" ||
        (turnId !== null && value.turnId !== turnId)
      ) {
        return [key, value];
      }
      changed = true;
      return [key, { ...value, status: "failed", resolvedAt: failedAt }];
    }),
  ) as Record<string, T>;
  return changed ? next : records;
}

function findActiveTurnId(state: CodexThreadState, threadId: string | null) {
  if (threadId && state.threadId && threadId !== state.threadId) return null;
  for (let index = state.turnOrder.length - 1; index >= 0; index -= 1) {
    const turnId = state.turnOrder[index];
    if (
      turnId &&
      getOwnRecordValue(state.turnsById, turnId)?.status === "inProgress"
    ) {
      return turnId;
    }
  }
  return null;
}

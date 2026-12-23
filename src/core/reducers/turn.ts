import type { CodexAppServerEnvelope } from "../events.js";
import { asObject, readNumber, readString } from "../json.js";
import { normalizeCodexThreadItem } from "../normalizer.js";
import type {
  CodexJsonValue,
  CodexTurnPlan,
  CodexTurnStatus,
} from "../protocol.js";
import {
  parseTokenUsage,
  parseTurnError,
  parseTurnStatus,
} from "../protocol-parsers.js";
import {
  type CodexThreadState,
  type CodexTurnState,
  createCodexTurnState,
} from "../state.js";
import { upsertItem } from "./item.js";
import { failPendingRequests } from "./requests.js";
import {
  getOwnRecordValue,
  preserveUnknown,
  resolveThreadId,
  upsertTurn,
} from "./state-helpers.js";

export function finishTurn(
  state: CodexThreadState,
  options: {
    turnId: string | null;
    threadId: string | null;
    status: "interrupted" | "failed";
    finishedAt: number;
    requireInProgress?: boolean;
  },
): CodexThreadState {
  const turn = options.turnId
    ? getOwnRecordValue(state.turnsById, options.turnId)
    : undefined;
  const isActiveTurn = Boolean(turn && turn.status === "inProgress");
  if (options.requireInProgress && !isActiveTurn) return state;

  const failedState: CodexThreadState = {
    ...state,
    approvalsById: failPendingRequests(
      state.approvalsById,
      options.turnId,
      options.finishedAt,
    ),
    serverRequestsById: failPendingRequests(
      state.serverRequestsById,
      options.turnId,
      options.finishedAt,
    ),
  };
  if (!turn || !isActiveTurn) return failedState;

  return upsertTurn(
    failedState,
    {
      ...turn,
      status: options.status,
      completedAt: options.finishedAt,
      durationMs:
        turn.startedAt === null
          ? turn.durationMs
          : Math.max(0, options.finishedAt - turn.startedAt),
    },
    options.threadId,
  );
}

export function applyTurnSnapshot(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
  forcedStatus: CodexTurnStatus | null,
): CodexThreadState {
  const turnValue = asObject(event.params.turn);
  const turnId = readString(turnValue?.id);
  const threadId = readString(event.params.threadId);
  if (!turnId) return preserveUnknown(state, event);

  const existing = getOwnRecordValue(state.turnsById, turnId);
  if (
    existing &&
    isTerminalTurnStatus(existing.status) &&
    forcedStatus === "inProgress"
  ) {
    return state;
  }

  const current = existing ?? createCodexTurnState(turnId);
  const nextStatus =
    forcedStatus ?? parseTurnStatus(turnValue?.status) ?? current.status;
  let turn = {
    ...current,
    status: nextStatus,
    error: parseTurnError(turnValue?.error),
    startedAt: turnTimestampMs(turnValue?.startedAt) ?? current.startedAt,
    completedAt: turnTimestampMs(turnValue?.completedAt) ?? current.completedAt,
    durationMs: readNumber(turnValue?.durationMs) ?? current.durationMs,
  };

  const itemLifecycle = nextStatus === "inProgress" ? "started" : "completed";
  const items = Array.isArray(turnValue?.items) ? turnValue.items : [];
  for (const rawItem of items) {
    const normalized = normalizeCodexThreadItem(rawItem);
    if (!normalized) continue;
    turn = upsertItem(
      turn,
      normalized,
      itemLifecycle,
      event.sequence,
      null,
      null,
      asObject(rawItem) ?? {},
    );
  }
  const updated = upsertTurn(state, turn, threadId);
  if (event.method !== "turn/completed") return updated;
  const completedAt = turn.completedAt ?? event.receivedAt;
  const settled: CodexThreadState = {
    ...updated,
    approvalsById: failPendingRequests(
      updated.approvalsById,
      turnId,
      completedAt,
    ),
    serverRequestsById: failPendingRequests(
      updated.serverRequestsById,
      turnId,
      completedAt,
    ),
  };
  return clearTerminalProtocolError(settled, turn);
}

export function applyPlan(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const turnId = readString(event.params.turnId);
  const threadId = readString(event.params.threadId);
  const rawPlan = Array.isArray(event.params.plan) ? event.params.plan : null;
  if (!turnId || !rawPlan) return preserveUnknown(state, event);
  const steps = rawPlan.flatMap((entry) => {
    const value = asObject(entry);
    const step = readString(value?.step);
    const status = readString(value?.status);
    if (!step || !isPlanStatus(status)) return [];
    return [{ step, status }];
  });
  const plan: CodexTurnPlan = {
    explanation: readString(event.params.explanation),
    steps,
  };
  const turn =
    getOwnRecordValue(state.turnsById, turnId) ?? createCodexTurnState(turnId);
  return upsertTurn(state, { ...turn, plan }, threadId);
}

export function applyTurnDiff(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const turnId = readString(event.params.turnId);
  const threadId = readString(event.params.threadId);
  const diff = readString(event.params.diff);
  if (!turnId || diff === null) return preserveUnknown(state, event);
  const turn =
    getOwnRecordValue(state.turnsById, turnId) ?? createCodexTurnState(turnId);
  return upsertTurn(state, { ...turn, diff }, threadId);
}

export function applyTokenUsage(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const tokenUsage = parseTokenUsage(event.params.tokenUsage);
  if (!tokenUsage) return preserveUnknown(state, event);
  return {
    ...state,
    threadId: resolveThreadId(
      state.threadId,
      readString(event.params.threadId),
    ),
    tokenUsage,
  };
}

export function applyProtocolError(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const error = parseTurnError(event.params.error);
  const willRetry = event.params.willRetry;
  if (!error || typeof willRetry !== "boolean") {
    return preserveUnknown(state, event);
  }
  const turnId = readString(event.params.turnId);
  if (willRetry) {
    return state.lastError?.code === "codex_app_server_error" &&
      state.lastError.turnId === turnId
      ? { ...state, lastError: null }
      : state;
  }
  return {
    ...state,
    lastError: {
      code: "codex_app_server_error",
      message: error.message,
      threadId: readString(event.params.threadId),
      turnId,
      occurredAt: event.receivedAt,
    },
  };
}

function clearTerminalProtocolError(
  state: CodexThreadState,
  turn: CodexTurnState,
): CodexThreadState {
  const error = state.lastError;
  if (
    !error ||
    error.code !== "codex_app_server_error" ||
    error.turnId !== turn.id
  ) {
    return state;
  }
  if (turn.status === "failed" && !turn.error) return state;
  return { ...state, lastError: null };
}

function isTerminalTurnStatus(status: CodexTurnStatus): boolean {
  return (
    status === "completed" || status === "failed" || status === "interrupted"
  );
}

function isPlanStatus(
  value: string | null,
): value is "pending" | "inProgress" | "completed" {
  return value === "pending" || value === "inProgress" || value === "completed";
}

function turnTimestampMs(value: CodexJsonValue | undefined): number | null {
  const timestamp = readNumber(value);
  if (timestamp === null) return null;
  // Turn snapshots use Unix seconds; item `*AtMs` and local controller events
  // already use milliseconds.
  return timestamp >= 1_000_000_000 && timestamp < 100_000_000_000
    ? timestamp * 1_000
    : timestamp;
}

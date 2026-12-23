import type { CodexAppServerEnvelope, CodexEvent } from "./events.js";
import { asObject, readString } from "./json.js";
import { isLegacyApprovalRequest } from "./protocol-parsers.js";
import {
  applyFileChangePatchUpdated,
  applyIndexedTextDelta,
  applyItemSnapshot,
  applyProgress,
  applyReasoningSummaryPartAdded,
  applyTextDelta,
} from "./reducers/item.js";
import {
  applyApprovalResolved,
  applyServerRequest,
  applyServerRequestResolved,
  applyServerRequestResponded,
} from "./reducers/requests.js";
import {
  getOwnRecordValue,
  preserveUnknown,
  resolveThreadId,
} from "./reducers/state-helpers.js";
import {
  applyPlan,
  applyProtocolError,
  applyTokenUsage,
  applyTurnDiff,
  applyTurnSnapshot,
  finishTurn,
} from "./reducers/turn.js";
import { type CodexThreadState, createCodexThreadState } from "./state.js";

const MAX_SEEN_EVENT_KEYS = 4_096;
const seenEventKeysCache = new WeakMap<CodexThreadState, Set<string>>();

export function reduceCodexEvent(
  state: CodexThreadState,
  event: CodexEvent,
): CodexThreadState {
  if (event.kind === "resetThread") {
    return createCodexThreadState(event.threadId);
  }

  if (event.kind === "clearTransportError") {
    return state.lastError ? { ...state, lastError: null } : state;
  }

  if (event.kind === "turnInterrupted") {
    if (isMismatchedThread(state.threadId, event.threadId)) {
      return state;
    }
    return finishTurn(state, {
      turnId: event.turnId,
      threadId: event.threadId,
      status: "interrupted",
      finishedAt: event.interruptedAt,
      requireInProgress: true,
    });
  }

  if (event.kind === "approvalResolved") {
    return applyApprovalResolved(state, event);
  }

  if (event.kind === "serverRequestResponded") {
    return applyServerRequestResponded(state, event);
  }

  if (event.kind === "transportError") {
    if (isMismatchedThread(state.threadId, event.threadId)) {
      return state;
    }
    const withError: CodexThreadState = {
      ...state,
      lastError: {
        code: event.code,
        message: event.message,
        threadId: event.threadId,
        turnId: event.turnId,
        occurredAt: event.occurredAt,
      },
    };
    return finishTurn(withError, {
      turnId: event.turnId,
      threadId: event.threadId,
      status: "failed",
      finishedAt: event.occurredAt,
    });
  }

  if (!Number.isFinite(event.sequence)) return state;

  const eventThreadId = readEnvelopeThreadId(event);
  if (isMismatchedThread(state.threadId, eventThreadId)) {
    return state;
  }

  const streamId =
    typeof event.streamId === "string" && event.streamId.length > 0
      ? event.streamId
      : undefined;
  const eventKey = createEventKey(event, streamId);
  if (hasSeenEventKey(state, eventKey)) return state;
  if (
    streamId !== undefined &&
    event.sequence <=
      (getOwnRecordValue(state.latestSequenceByStream, streamId) ?? -1)
  ) {
    return state;
  }

  const next: CodexThreadState = {
    ...state,
    seenEventKeys: appendSeenEventKey(state.seenEventKeys, eventKey),
    latestSequenceByStream:
      streamId !== undefined
        ? {
            ...state.latestSequenceByStream,
            [streamId]: event.sequence,
          }
        : state.latestSequenceByStream,
  };

  const result = reduceAppServerEnvelope(next, event);
  trackSeenEventKey(state, result, eventKey);
  return result;
}

function reduceAppServerEnvelope(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  if (event.kind === "serverRequest") {
    return applyServerRequest(state, event);
  }

  switch (event.method) {
    case "thread/started": {
      const threadId = readEnvelopeThreadId(event);
      if (!threadId) return preserveUnknown(state, event);
      const nextThreadId = resolveThreadId(state.threadId, threadId);
      return nextThreadId !== state.threadId
        ? { ...state, threadId: nextThreadId }
        : state;
    }
    case "turn/started":
      return applyTurnSnapshot(state, event, "inProgress");
    case "turn/completed":
      return applyTurnSnapshot(state, event, null);
    case "item/started":
      return applyItemSnapshot(state, event, "started");
    case "item/completed":
      return applyItemSnapshot(state, event, "completed");
    case "item/agentMessage/delta":
      return applyTextDelta(state, event, "agentMessage");
    case "item/reasoning/summaryTextDelta":
      return applyIndexedTextDelta(state, event, "summary", "reasoning");
    case "item/reasoning/summaryPartAdded":
      return applyReasoningSummaryPartAdded(state, event);
    case "item/reasoning/textDelta":
      return applyIndexedTextDelta(state, event, "content", "reasoning");
    case "item/commandExecution/outputDelta":
      return applyTextDelta(state, event, "commandExecution");
    case "item/fileChange/patchUpdated":
      return applyFileChangePatchUpdated(state, event);
    case "item/plan/delta":
      return applyTextDelta(state, event, "plan");
    case "item/mcpToolCall/progress":
      return applyProgress(state, event);
    case "turn/plan/updated":
      return applyPlan(state, event);
    case "turn/diff/updated":
      return applyTurnDiff(state, event);
    case "thread/tokenUsage/updated":
      return applyTokenUsage(state, event);
    case "serverRequest/resolved":
      return applyServerRequestResolved(state, event);
    case "error":
      return applyProtocolError(state, event);
    default:
      return preserveUnknown(state, event);
  }
}

function appendSeenEventKey(seenEventKeys: string[], key: string): string[] {
  if (seenEventKeys.length < MAX_SEEN_EVENT_KEYS) {
    return [...seenEventKeys, key];
  }
  return [
    ...seenEventKeys.slice(seenEventKeys.length - MAX_SEEN_EVENT_KEYS + 1),
    key,
  ];
}

function hasSeenEventKey(state: CodexThreadState, key: string): boolean {
  let set = seenEventKeysCache.get(state);
  if (!set || set.size !== state.seenEventKeys.length) {
    set = new Set(state.seenEventKeys);
    seenEventKeysCache.set(state, set);
  }
  return set.has(key);
}

function trackSeenEventKey(
  prevState: CodexThreadState,
  nextState: CodexThreadState,
  key: string,
): void {
  const prevSet = seenEventKeysCache.get(prevState);
  if (prevSet && prevSet.size === prevState.seenEventKeys.length) {
    seenEventKeysCache.delete(prevState);
    prevSet.add(key);
    if (prevSet.size > MAX_SEEN_EVENT_KEYS) {
      const overflow = prevSet.size - MAX_SEEN_EVENT_KEYS;
      let removed = 0;
      for (const oldest of prevSet) {
        prevSet.delete(oldest);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
    seenEventKeysCache.set(nextState, prevSet);
  } else {
    seenEventKeysCache.set(nextState, new Set(nextState.seenEventKeys));
  }
}

function isMismatchedThread(
  stateThreadId: string | null,
  eventThreadId: string | null,
): boolean {
  return (
    typeof stateThreadId === "string" &&
    stateThreadId.length > 0 &&
    eventThreadId !== null &&
    eventThreadId !== stateThreadId
  );
}

function readEnvelopeThreadId(event: CodexAppServerEnvelope): string | null {
  const direct = readString(event.params.threadId);
  if (direct) return direct;
  const thread = asObject(event.params.thread);
  const fromThread = readString(thread?.id);
  if (fromThread) return fromThread;
  if (event.kind === "serverRequest" && isLegacyApprovalRequest(event.method)) {
    return readString(event.params.conversationId);
  }
  return null;
}

function createEventKey(
  event: CodexAppServerEnvelope,
  streamId: string | undefined,
) {
  if (streamId) return `${streamId}:${event.sequence}`;
  const turn = asObject(event.params.turn);
  const turnId = readString(event.params.turnId) ?? readString(turn?.id);
  const threadId = readEnvelopeThreadId(event) ?? "unknown-thread";
  const scope =
    turnId ??
    (event.kind === "serverRequest"
      ? `request:${String(event.requestId)}`
      : `${event.method}:${event.receivedAt}`);
  return `${threadId}:${scope}:${event.sequence}`;
}

export { createCodexThreadState };

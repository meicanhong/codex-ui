import type { CodexAppServerEnvelope, CodexEvent } from "./events.js";
import { asObject, readString } from "./json.js";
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
  applyPlan,
  applyProtocolError,
  applyTokenUsage,
  applyTurnDiff,
  applyTurnSnapshot,
  finishTurn,
} from "./reducers/turn.js";
import { type CodexThreadState, createCodexThreadState } from "./state.js";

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

  const eventKey = createEventKey(event);
  if (hasSeenEventKey(state, eventKey)) return state;
  const streamId = event.streamId;
  if (
    streamId !== undefined &&
    event.sequence <= (state.latestSequenceByStream[streamId] ?? -1)
  ) {
    return state;
  }

  const next: CodexThreadState = {
    ...state,
    seenEventKeys: [...state.seenEventKeys, eventKey],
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
      return { ...state, unknownEvents: [...state.unknownEvents, event] };
  }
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
    seenEventKeysCache.set(nextState, prevSet);
  } else {
    seenEventKeysCache.set(nextState, new Set(nextState.seenEventKeys));
  }
}

function createEventKey(event: CodexAppServerEnvelope) {
  if (event.streamId) return `${event.streamId}:${event.sequence}`;
  const turn = asObject(event.params.turn);
  const turnId = readString(event.params.turnId) ?? readString(turn?.id);
  const threadId = readString(event.params.threadId) ?? "unknown-thread";
  const scope =
    turnId ??
    (event.kind === "serverRequest"
      ? `request:${String(event.requestId)}`
      : `${event.method}:${event.receivedAt}`);
  return `${threadId}:${scope}:${event.sequence}`;
}

export { createCodexThreadState };

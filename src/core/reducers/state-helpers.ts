import type { CodexAppServerEnvelope } from "../events.js";
import type { CodexThreadState, CodexTurnState } from "../state.js";

export const MAX_UNKNOWN_EVENTS = 200;

export function getOwnRecordValue<T>(
  record: Record<string, T>,
  key: string,
): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function resolveThreadId(
  currentThreadId: string | null,
  incomingThreadId: string | null,
): string | null {
  return typeof currentThreadId === "string" && currentThreadId.length > 0
    ? currentThreadId
    : (incomingThreadId ?? currentThreadId);
}

export function upsertTurn(
  state: CodexThreadState,
  turn: CodexTurnState,
  threadId: string | null,
): CodexThreadState {
  return {
    ...state,
    threadId: resolveThreadId(state.threadId, threadId),
    turnOrder: state.turnOrder.includes(turn.id)
      ? state.turnOrder
      : [...state.turnOrder, turn.id],
    turnsById: { ...state.turnsById, [turn.id]: turn },
  };
}

export function preserveUnknown(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const unknownEvents =
    state.unknownEvents.length < MAX_UNKNOWN_EVENTS
      ? [...state.unknownEvents, event]
      : [
          ...state.unknownEvents.slice(
            state.unknownEvents.length - MAX_UNKNOWN_EVENTS + 1,
          ),
          event,
        ];
  return { ...state, unknownEvents };
}

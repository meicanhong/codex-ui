import type { CodexAppServerEnvelope } from "../events.js";
import type { CodexThreadState, CodexTurnState } from "../state.js";

export function upsertTurn(
  state: CodexThreadState,
  turn: CodexTurnState,
  threadId: string | null,
): CodexThreadState {
  return {
    ...state,
    threadId: threadId ?? state.threadId,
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
  return { ...state, unknownEvents: [...state.unknownEvents, event] };
}

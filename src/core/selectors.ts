import type {
  CodexItemState,
  CodexThreadState,
  CodexTurnState,
} from "./state.js";

export function selectTurns(state: CodexThreadState): CodexTurnState[] {
  const turns: CodexTurnState[] = [];
  for (const turnId of state.turnOrder) {
    if (Object.hasOwn(state.turnsById, turnId)) {
      const turn = state.turnsById[turnId];
      if (turn) turns.push(turn);
    }
  }
  return turns;
}

export function selectTurnItems(turn: CodexTurnState): CodexItemState[] {
  const items: CodexItemState[] = [];
  for (const itemId of turn.itemOrder) {
    if (Object.hasOwn(turn.itemsById, itemId)) {
      const item = turn.itemsById[itemId];
      if (item) items.push(item);
    }
  }
  return items;
}

export function selectPendingApprovals(state: CodexThreadState) {
  return Object.values(state.approvalsById).filter(
    (approval) => approval.status === "pending",
  );
}

export function selectPendingServerRequests(state: CodexThreadState) {
  return Object.values(state.serverRequestsById).filter(
    (request) => request.status === "pending",
  );
}

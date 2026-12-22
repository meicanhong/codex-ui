import type { CodexAppServerEnvelope } from "../events.js";
import { asObject, readNumber, readNumberOrNull, readString } from "../json.js";
import { normalizeCodexThreadItem } from "../normalizer.js";
import type {
  CodexJsonObject,
  CodexRenderableThreadItem,
} from "../protocol.js";
import {
  type CodexItemState,
  type CodexThreadState,
  type CodexTurnState,
  createCodexTurnState,
} from "../state.js";
import { preserveUnknown, upsertTurn } from "./state-helpers.js";

export function applyItemSnapshot(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
  lifecycle: "started" | "completed",
): CodexThreadState {
  const turnId = readString(event.params.turnId);
  const threadId = readString(event.params.threadId);
  const item = normalizeCodexThreadItem(event.params.item);
  if (!turnId || !item) return preserveUnknown(state, event);

  const current = state.turnsById[turnId] ?? createCodexTurnState(turnId);
  const turn = upsertItem(
    current,
    item,
    lifecycle,
    event.sequence,
    readNumberOrNull(event.params.startedAtMs),
    readNumberOrNull(event.params.completedAtMs),
    asObject(event.params.item) ?? {},
  );
  return upsertTurn(state, turn, threadId);
}

export function applyTextDelta(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
  itemType: "agentMessage" | "commandExecution" | "plan",
): CodexThreadState {
  const delta = readString(event.params.delta);
  if (delta === null) return preserveUnknown(state, event);

  return updateActiveItem(state, event, (currentItem, itemId) => {
    const item = currentItem?.item ?? createPlaceholderItem(itemType, itemId);
    if (item.type === "agentMessage") {
      return { item: { ...item, text: item.text + delta } };
    }
    if (item.type === "commandExecution") {
      return {
        item: {
          ...item,
          aggregatedOutput: `${item.aggregatedOutput ?? ""}${delta}`,
        },
      };
    }
    if (item.type === "plan") {
      return { item: { ...item, text: item.text + delta } };
    }
    return null;
  });
}

export function applyIndexedTextDelta(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
  field: "summary" | "content",
  itemType: "reasoning",
): CodexThreadState {
  const delta = readString(event.params.delta);
  const index = readNumber(
    event.params[field === "summary" ? "summaryIndex" : "contentIndex"],
  );
  if (delta === null || index === null || index < 0) {
    return preserveUnknown(state, event);
  }

  return updateActiveItem(state, event, (currentItem, itemId) => {
    const item = currentItem?.item ?? createPlaceholderItem(itemType, itemId);
    if (item.type !== "reasoning") return null;
    const values = [...item[field]];
    while (values.length <= index) values.push("");
    values[index] = `${values[index] ?? ""}${delta}`;
    return { item: { ...item, [field]: values } };
  });
}

export function applyReasoningSummaryPartAdded(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const summaryIndex = readNumber(event.params.summaryIndex);
  if (
    summaryIndex === null ||
    !Number.isInteger(summaryIndex) ||
    summaryIndex < 0
  ) {
    return preserveUnknown(state, event);
  }

  return updateActiveItem(state, event, (currentItem, itemId) => {
    const item =
      currentItem?.item ?? createPlaceholderItem("reasoning", itemId);
    if (item.type !== "reasoning") return null;
    const summary = [...item.summary];
    while (summary.length <= summaryIndex) summary.push("");
    return { item: { ...item, summary } };
  });
}

export function applyFileChangePatchUpdated(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const changes = event.params.changes;
  if (!Array.isArray(changes)) {
    return preserveUnknown(state, event);
  }

  return updateActiveItem(state, event, (currentItem, itemId) => {
    const currentFileChange =
      currentItem?.item.type === "fileChange" ? currentItem.item : null;
    if (currentItem && !currentFileChange) return null;

    const candidate = {
      type: "fileChange",
      id: itemId,
      changes,
      status: currentFileChange?.status ?? "inProgress",
    } as const;
    const item = normalizeCodexThreadItem(candidate);
    if (!item || item.type !== "fileChange") return null;
    return { item, raw: candidate };
  });
}

export function applyProgress(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
): CodexThreadState {
  const message = readString(event.params.message);
  if (message === null) return preserveUnknown(state, event);

  return updateActiveItem(state, event, (currentItem, itemId) => {
    const item =
      currentItem?.item ?? createPlaceholderItem("mcpToolCall", itemId);
    const base = currentItem ?? createItemState(item, event.sequence, {});
    return {
      itemState: {
        ...base,
        item,
        progress: [...base.progress, message],
        lastSeenSequence: event.sequence,
      },
    };
  });
}

export function upsertItem(
  turn: CodexTurnState,
  item: CodexRenderableThreadItem,
  lifecycle: "started" | "completed",
  sequence: number,
  startedAtMs: number | null,
  completedAtMs: number | null,
  raw: CodexJsonObject,
): CodexTurnState {
  const existing = turn.itemsById[item.id];
  if (existing?.lifecycle === "completed" && lifecycle === "started") {
    return turn;
  }
  const nextItem: CodexItemState = existing
    ? {
        ...existing,
        item,
        lifecycle,
        lastSeenSequence: sequence,
        startedAtMs: startedAtMs ?? existing.startedAtMs,
        completedAtMs: completedAtMs ?? existing.completedAtMs,
        raw,
      }
    : {
        ...createItemState(item, sequence, raw),
        lifecycle,
        startedAtMs,
        completedAtMs,
      };
  return {
    ...turn,
    itemOrder: turn.itemOrder.includes(item.id)
      ? turn.itemOrder
      : [...turn.itemOrder, item.id],
    itemsById: { ...turn.itemsById, [item.id]: nextItem },
  };
}

type ActiveItemUpdate =
  | { item: CodexRenderableThreadItem; raw?: CodexJsonObject }
  | { itemState: CodexItemState };

function updateActiveItem(
  state: CodexThreadState,
  event: CodexAppServerEnvelope,
  updater: (
    currentItem: CodexItemState | undefined,
    itemId: string,
  ) => ActiveItemUpdate | null,
): CodexThreadState {
  const location = readItemLocation(event);
  if (!location) return preserveUnknown(state, event);

  const currentTurn =
    state.turnsById[location.turnId] ?? createCodexTurnState(location.turnId);
  const currentItem = currentTurn.itemsById[location.itemId];
  if (currentItem?.lifecycle === "completed") return state;

  const updated = updater(currentItem, location.itemId);
  if (!updated) return preserveUnknown(state, event);

  const turn =
    "itemState" in updated
      ? {
          ...currentTurn,
          itemOrder: currentTurn.itemOrder.includes(location.itemId)
            ? currentTurn.itemOrder
            : [...currentTurn.itemOrder, location.itemId],
          itemsById: {
            ...currentTurn.itemsById,
            [location.itemId]: updated.itemState,
          },
        }
      : upsertItem(
          currentTurn,
          updated.item,
          "started",
          event.sequence,
          null,
          null,
          updated.raw ?? currentItem?.raw ?? {},
        );
  return upsertTurn(state, turn, location.threadId);
}

function createItemState(
  item: CodexRenderableThreadItem,
  sequence: number,
  raw: CodexJsonObject,
): CodexItemState {
  return {
    id: item.id,
    item,
    lifecycle: "started",
    firstSeenSequence: sequence,
    lastSeenSequence: sequence,
    startedAtMs: null,
    completedAtMs: null,
    progress: [],
    raw,
  };
}

function createPlaceholderItem(
  type:
    | "agentMessage"
    | "reasoning"
    | "commandExecution"
    | "plan"
    | "mcpToolCall",
  id: string,
): CodexRenderableThreadItem {
  if (type === "agentMessage") {
    return { type, id, text: "", phase: null, memoryCitation: null };
  }
  if (type === "reasoning") return { type, id, summary: [], content: [] };
  if (type === "plan") return { type, id, text: "" };
  if (type === "commandExecution") {
    return {
      type,
      id,
      command: "",
      cwd: "",
      processId: null,
      source: "agent",
      status: "inProgress",
      commandActions: [],
      aggregatedOutput: "",
      exitCode: null,
      durationMs: null,
    };
  }
  return {
    type,
    id,
    server: "",
    tool: "",
    status: "inProgress",
    arguments: null,
    appContext: null,
    pluginId: null,
    result: null,
    error: null,
    durationMs: null,
  };
}

function readItemLocation(event: CodexAppServerEnvelope) {
  const threadId = readString(event.params.threadId);
  const turnId = readString(event.params.turnId);
  const itemId = readString(event.params.itemId);
  return turnId && itemId ? { threadId, turnId, itemId } : null;
}

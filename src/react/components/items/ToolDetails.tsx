import type { CodexItemState } from "../../../core/index.js";

export function getItemError(itemState: CodexItemState) {
  const item = itemState.item;
  if (item.type === "mcpToolCall" && item.error?.message) {
    return item.error.message;
  }
  if (
    item.type === "commandExecution" &&
    item.exitCode !== null &&
    item.exitCode !== 0
  ) {
    return `Exit code ${item.exitCode}`;
  }
  if (item.type === "dynamicToolCall" && item.success === false) {
    return "Tool call failed";
  }
  return null;
}

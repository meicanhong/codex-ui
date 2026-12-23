import type { CodexItemState } from "../../../core/index.js";

export function getItemError(itemState: CodexItemState) {
  const item = itemState.item;
  if (item.type === "mcpToolCall") {
    if (item.error?.message) return item.error.message;
    if (item.status === "failed") return "Tool call failed";
  }
  if (item.type === "commandExecution") {
    if (item.exitCode !== null && item.exitCode !== 0) {
      return `Exit code ${item.exitCode}`;
    }
    if (item.status === "failed") return "Command failed";
  }
  if (item.type === "dynamicToolCall") {
    if (item.success === false || item.status === "failed") {
      return "Tool call failed";
    }
  }
  if (item.type === "fileChange" && item.status === "failed") {
    return "File change failed";
  }
  if (item.type === "collabAgentToolCall" && item.status === "failed") {
    return "Agent coordination failed";
  }
  if (item.type === "imageGeneration" && item.status === "failed") {
    return "Image generation failed";
  }
  return null;
}

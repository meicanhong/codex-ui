import type {
  CodexFunctionCallOutputBody,
  CodexItemState,
} from "../../../core/index.js";
import { truncateText } from "../../presentation.js";

const DETAILS_CHAR_LIMIT = 12_000;

export function ToolDetails({ label, text }: { label: string; text: string }) {
  return (
    <details className="codex-ui-tool-details">
      <summary>{label}</summary>
      <pre>{text}</pre>
    </details>
  );
}

export function getItemError(itemState: CodexItemState) {
  const item = itemState.item;
  if (item.type === "mcpToolCall") return item.error?.message ?? null;
  if (item.type === "commandExecution" && item.status === "failed") {
    return item.exitCode === null
      ? "Command failed"
      : `Command failed (${item.exitCode})`;
  }
  if (item.type === "fileChange" && item.status === "failed") {
    return "File change failed";
  }
  if (item.type === "dynamicToolCall" && item.status === "failed") {
    return "Tool call failed";
  }
  return null;
}

export function getItemDetails(itemState: CodexItemState) {
  const item = itemState.item;
  switch (item.type) {
    case "commandExecution":
      return item.aggregatedOutput || item.command || null;
    case "fileChange":
      return item.changes
        .map((change) => `${change.path}\n${change.diff}`)
        .filter(Boolean)
        .join("\n\n");
    case "mcpToolCall":
      return stringifyDetails({
        arguments: item.arguments,
        result: item.result,
        durationMs: item.durationMs,
      });
    case "dynamicToolCall":
      return stringifyDetails({
        arguments: item.arguments,
        contentItems: item.contentItems,
        success: item.success,
        durationMs: item.durationMs,
      });
    case "functionCallOutput":
      return formatFunctionCallOutput(item.output);
    case "collabAgentToolCall":
      return stringifyDetails({
        receivers: item.receiverThreadIds,
        prompt: item.prompt,
        agents: item.agentsStates,
      });
    case "subAgentActivity":
      return stringifyDetails({
        kind: item.kind,
        agentPath: item.agentPath,
        agentThreadId: item.agentThreadId,
        ...(item.model ? { model: item.model } : {}),
        ...(item.reasoningEffort
          ? { reasoningEffort: item.reasoningEffort }
          : {}),
      });
    case "webSearch":
      return item.action ? stringifyDetails(item.action) : item.query;
    case "imageGeneration":
      return stringifyDetails({
        revisedPrompt: item.revisedPrompt,
        result: item.result,
        savedPath: item.savedPath,
      });
    case "enteredReviewMode":
    case "exitedReviewMode":
      return item.review;
    case "unknown":
      return stringifyDetails(item.raw);
    default:
      return null;
  }
}

function formatFunctionCallOutput(output: CodexFunctionCallOutputBody) {
  if (typeof output === "string") {
    return output ? truncateText(output, DETAILS_CHAR_LIMIT) : null;
  }
  const textParts = output
    .map((entry) => {
      switch (entry.type) {
        case "input_text":
          return entry.text;
        case "input_image":
          return "image_url" in entry
            ? `[Image] ${entry.image_url}`
            : `[Image] ${entry.file_id}`;
        case "input_audio":
          return "audio_url" in entry
            ? `[Audio] ${entry.audio_url}`
            : `[Audio] ${entry.file_id}`;
        case "encrypted_content":
          return "[Encrypted content]";
        default:
          return "";
      }
    })
    .filter(Boolean);
  return textParts.length > 0
    ? truncateText(textParts.join("\n"), DETAILS_CHAR_LIMIT)
    : null;
}

function stringifyDetails(value: unknown) {
  try {
    return truncateText(
      JSON.stringify(value, null, 2) ?? String(value),
      DETAILS_CHAR_LIMIT,
    );
  } catch {
    return truncateText(String(value), DETAILS_CHAR_LIMIT);
  }
}

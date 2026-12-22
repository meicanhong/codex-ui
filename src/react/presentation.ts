import type {
  CodexItemState,
  CodexRenderableThreadItem,
  CodexTurnState,
} from "../core/index.js";

export {
  type CodexSessionLabels,
  type CodexUiLabels,
  defaultCodexSessionLabels,
  defaultCodexUiLabels,
  zhCNCodexLabels,
} from "./i18n/labels.js";

export type CodexMarkdownTone = "commentary" | "reasoning" | "answer" | "code";

export type CodexToolPresentation = {
  label: string;
  detail?: string | null;
};

export function defaultToolPresentation(
  itemState: CodexItemState,
): CodexToolPresentation | null {
  const item = itemState.item;
  const done = itemState.lifecycle === "completed";
  switch (item.type) {
    case "commandExecution":
      return {
        label:
          item.status === "failed"
            ? "Command failed"
            : item.status === "declined"
              ? "Command declined"
              : done
                ? "Ran a command"
                : "Running a command",
        detail: summarizeCommand(item.command),
      };
    case "fileChange":
      return {
        label:
          item.status === "failed"
            ? "File change failed"
            : item.status === "declined"
              ? "File change declined"
              : done
                ? "Edited files"
                : "Editing files",
        detail: summarizeFilePaths(item.changes.map((change) => change.path)),
      };
    case "mcpToolCall":
      return {
        label:
          item.status === "failed"
            ? `${item.server} failed`
            : done
              ? `Used ${item.server}`
              : `Using ${item.server}`,
        detail: item.tool,
      };
    case "dynamicToolCall":
      return {
        label:
          item.status === "failed"
            ? `${item.tool} failed`
            : done
              ? `Used ${item.tool}`
              : `Using ${item.tool}`,
        detail: item.namespace,
      };
    case "functionCallOutput":
      return {
        label: `Output from ${item.name}`,
        detail: item.namespace ?? null,
      };
    case "collabAgentToolCall":
      return {
        label:
          item.status === "failed"
            ? "Agent coordination failed"
            : done
              ? "Coordinated agents"
              : "Coordinating agents",
        detail: item.tool,
      };
    case "subAgentActivity":
      return { label: "Updated a sub-agent", detail: item.agentPath };
    case "webSearch":
      return {
        label: done ? "Searched the web" : "Searching the web",
        detail: item.query,
      };
    case "imageView":
      return { label: "Viewed an image", detail: item.path };
    case "imageGeneration":
      return { label: done ? "Generated an image" : "Generating an image" };
    case "sleep":
      return { label: `Waited ${formatDuration(item.durationMs)}` };
    case "enteredReviewMode":
      return { label: "Entered review mode" };
    case "exitedReviewMode":
      return { label: "Exited review mode" };
    case "contextCompaction":
      return { label: "Compacted context" };
    case "unknown":
      return { label: `Received ${item.originalType}` };
    default:
      return null;
  }
}

export function getTurnDuration(turn: CodexTurnState, now: number) {
  if (turn.durationMs !== null) return turn.durationMs;
  if (turn.startedAt === null) return 0;
  return Math.max(0, (turn.completedAt ?? now) - turn.startedAt);
}

export function formatDuration(durationMs: number) {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

export function formatStepDuration(durationMs: number) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return "";
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  if (durationMs < 60_000) {
    const seconds = durationMs / 1000;
    const rounded = Math.round(seconds * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}s` : `${rounded.toFixed(1)}s`;
  }
  return formatDuration(durationMs);
}

export function isRenderableImageSource(value: string) {
  return (
    value.startsWith("data:image/") ||
    value.startsWith("blob:") ||
    value.startsWith("https://") ||
    value.startsWith("http://")
  );
}

export function extractUserText(item: CodexRenderableThreadItem) {
  if (item.type !== "userMessage") return "";
  return item.content
    .map((content) => {
      switch (content.type) {
        case "text":
          return content.text;
        case "image":
          return formatMediaReference(content.url);
        case "localImage":
          return formatMediaReference(content.path);
        case "skill":
          return `$${content.name}`;
        case "mention":
          return `@${content.name}`;
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join("\n");
}

function formatMediaReference(reference: string) {
  return reference.startsWith("data:") ? "[Image]" : `[Image] ${reference}`;
}

export function truncateText(value: string, limit: number) {
  return value.length > limit
    ? `${value.slice(0, limit)}\n… (${value.length - limit} more characters)`
    : value;
}

export function joinClassNames(...values: Array<string | undefined>) {
  return values.filter(Boolean).join(" ");
}

function summarizeCommand(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;
  const unwrapped = trimmed.replace(
    /^(?:\/(?:usr\/)?bin\/(?:zsh|bash|sh)\s+-(?:l?c)\s+)(["'])(.*)\1$/s,
    "$2",
  );
  const singleLine = unwrapped.replace(/\s+/g, " ").trim();
  if (!singleLine) return null;
  return singleLine.length > 72 ? `${singleLine.slice(0, 71)}…` : singleLine;
}

function summarizeFilePaths(paths: string[]): string | null {
  if (paths.length === 0) return null;
  const names = paths.map((entry) => entry.split("/").pop() || entry);
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

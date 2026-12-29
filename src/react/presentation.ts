import type {
  CodexItemState,
  CodexRenderableThreadItem,
  CodexTurnState,
} from "../core/index.js";

import type { CodexUiLabels } from "./i18n/labels.js";

export {
  type CodexSessionLabels,
  type CodexToolActionLabels,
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
  labels?: Partial<CodexUiLabels>,
): CodexToolPresentation | null {
  const item = itemState.item;
  const done = itemState.lifecycle === "completed";
  const actions = labels?.toolActions;
  switch (item.type) {
    case "commandExecution":
      return {
        label:
          item.status === "failed"
            ? (actions?.commandFailed ?? "Command failed")
            : item.status === "declined"
              ? (actions?.commandDeclined ?? "Command declined")
              : done
                ? (actions?.commandCompleted ?? "Ran a command")
                : (actions?.commandRunning ?? "Running a command"),
        detail: summarizeCommand(item.command),
      };
    case "fileChange":
      return {
        label:
          item.status === "failed"
            ? (actions?.fileChangeFailed ?? "File change failed")
            : item.status === "declined"
              ? (actions?.fileChangeDeclined ?? "File change declined")
              : done
                ? (actions?.fileChangeCompleted ?? "Edited files")
                : (actions?.fileChangeRunning ?? "Editing files"),
        detail: summarizeFilePaths(item.changes.map((change) => change.path)),
      };
    case "mcpToolCall":
      return {
        label:
          item.status === "failed"
            ? (actions?.mcpFailed?.(item.server) ?? `${item.server} failed`)
            : done
              ? (actions?.mcpCompleted?.(item.server) ?? `Used ${item.server}`)
              : (actions?.mcpRunning?.(item.server) ?? `Using ${item.server}`),
        detail: item.tool,
      };
    case "dynamicToolCall":
      return {
        label:
          item.status === "failed"
            ? (actions?.dynamicToolFailed?.(item.tool) ?? `${item.tool} failed`)
            : done
              ? (actions?.dynamicToolCompleted?.(item.tool) ??
                `Used ${item.tool}`)
              : (actions?.dynamicToolRunning?.(item.tool) ??
                `Using ${item.tool}`),
        detail: item.namespace,
      };
    case "functionCallOutput":
      return {
        label:
          actions?.functionCallOutput?.(item.name) ??
          `Output from ${item.name}`,
        detail: item.namespace ?? null,
      };
    case "collabAgentToolCall":
      return {
        label:
          item.status === "failed"
            ? (actions?.collabAgentFailed ?? "Agent coordination failed")
            : done
              ? (actions?.collabAgentCompleted ?? "Coordinated agents")
              : (actions?.collabAgentRunning ?? "Coordinating agents"),
        detail: item.tool,
      };
    case "subAgentActivity":
      return {
        label: actions?.subAgentActivity ?? "Updated a sub-agent",
        detail: item.agentPath,
      };
    case "webSearch":
      return {
        label: done
          ? (actions?.webSearchCompleted ?? "Searched the web")
          : (actions?.webSearchRunning ?? "Searching the web"),
        detail: item.query,
      };
    case "imageView":
      return {
        label: actions?.imageView ?? "Viewed an image",
        detail: item.path,
      };
    case "imageGeneration":
      return {
        label: done
          ? (actions?.imageGenerationCompleted ?? "Generated an image")
          : (actions?.imageGenerationRunning ?? "Generating an image"),
      };
    case "sleep": {
      const duration = formatDuration(item.durationMs);
      return {
        label: actions?.sleep?.(duration) ?? `Waited ${duration}`,
      };
    }
    case "enteredReviewMode":
      return { label: actions?.enteredReviewMode ?? "Entered review mode" };
    case "exitedReviewMode":
      return { label: actions?.exitedReviewMode ?? "Exited review mode" };
    case "contextCompaction":
      return { label: actions?.contextCompaction ?? "Compacted context" };
    case "unknown":
      return {
        label:
          labels?.unknownItem?.(item.originalType) ??
          `Received ${item.originalType}`,
      };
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

const MIN_REAL_TIMESTAMP_MS = 946_684_800_000; // 2000-01-01T00:00:00Z

export function formatMessageTimestamp(
  timestampMs: number | null | undefined,
): string | null {
  if (
    typeof timestampMs !== "number" ||
    !Number.isFinite(timestampMs) ||
    timestampMs < MIN_REAL_TIMESTAMP_MS
  ) {
    return null;
  }
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

export function formatStepDuration(durationMs: number) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return "";
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  if (durationMs < 60_000) {
    const seconds = durationMs / 1000;
    const rounded = Math.round(seconds * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}s` : `${rounded.toFixed(1)}s`;
  }
  return formatDuration(durationMs);
}

const SAFE_DATA_IMAGE_PATTERN = /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);/i;

export function isRenderableImageSource(value: string) {
  if (!value) return false;
  return (
    SAFE_DATA_IMAGE_PATTERN.test(value) ||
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
    /^(?:(?:\/usr\/bin\/env\s+|\/(?:usr\/)?bin\/)(?:zsh|bash|sh)\s+-(?:l?c)\s+)(["'])(.*)\1$/s,
    "$2",
  );
  const singleLine = unwrapped.replace(/\s+/g, " ").trim();
  if (!singleLine) return null;
  return singleLine.length > 72 ? `${singleLine.slice(0, 71)}…` : singleLine;
}

function summarizeFilePaths(paths: string[]): string | null {
  const names = paths
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => entry.split(/[\\/]/).pop() || entry);
  if (names.length === 0) return null;
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2}`;
}

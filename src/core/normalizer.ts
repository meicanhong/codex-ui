import {
  asObject,
  isBoolean,
  isNumber,
  isString,
  isStringArray,
  readString,
} from "./json.js";
import type {
  CodexAsyncUserInputQuestion,
  CodexCollabAgentStatus,
  CodexCommandAction,
  CodexFileUpdateChange,
  CodexFunctionCallOutputBody,
  CodexFunctionCallOutputContentItem,
  CodexHookPromptFragment,
  CodexImageDetail,
  CodexJsonObject,
  CodexJsonValue,
  CodexMcpToolCallResult,
  CodexMemoryCitation,
  CodexMessagePhase,
  CodexRenderableThreadItem,
  CodexTextElement,
  CodexThreadItem,
  CodexThreadItemTimestamps,
  CodexUserInput,
  CodexWebSearchAction,
} from "./protocol.js";

const COMMAND_SOURCES = [
  "agent",
  "userShell",
  "unifiedExecStartup",
  "unifiedExecInteraction",
] as const;

const COMMAND_STATUSES = [
  "inProgress",
  "completed",
  "failed",
  "declined",
] as const;

const TOOL_STATUSES = ["inProgress", "completed", "failed"] as const;

const COLLAB_TOOLS = [
  "spawnAgent",
  "sendInput",
  "resumeAgent",
  "wait",
  "closeAgent",
] as const;

const COLLAB_AGENT_STATUSES: readonly CodexCollabAgentStatus[] = [
  "pendingInit",
  "running",
  "interrupted",
  "completed",
  "errored",
  "shutdown",
  "notFound",
];

const SUB_AGENT_ACTIVITY_KINDS = [
  "started",
  "interacted",
  "interrupted",
  "completed",
] as const;

export function normalizeCodexThreadItem(
  value: CodexJsonValue | undefined,
): CodexRenderableThreadItem | null {
  const raw = asObject(value);
  const originalType = readString(raw?.type);
  const id = readString(raw?.id);
  if (!raw || !originalType || !id) return null;
  const timestamps = parseTimestamps(raw);
  if (!timestamps) {
    return { type: "unknown", id, originalType, raw };
  }
  const parsed = parseKnownItem(raw, id, originalType, timestamps);
  if (!parsed) {
    return { type: "unknown", id, originalType, raw };
  }
  return parsed;
}

function parseKnownItem(
  raw: CodexJsonObject,
  id: string,
  type: string,
  timestamps: CodexThreadItemTimestamps,
): CodexThreadItem | null {
  switch (type) {
    case "userMessage": {
      const clientId = parseNullableString(raw.clientId);
      const content = parseArray(raw.content, parseUserInput);
      if (clientId === undefined || !content) return null;
      return { ...timestamps, type: "userMessage", id, clientId, content };
    }
    case "hookPrompt": {
      const fragments = parseArray(raw.fragments, parseHookPromptFragment);
      if (!fragments) return null;
      return { ...timestamps, type: "hookPrompt", id, fragments };
    }
    case "agentMessage": {
      const text = readString(raw.text);
      const phase = parseMessagePhase(raw.phase);
      const memoryCitation = parseNullable(
        raw.memoryCitation,
        parseMemoryCitation,
      );
      const questions = parseOptionalNullable(
        raw.questions,
        parseAsyncUserInputQuestions,
      );
      if (
        text === null ||
        phase === undefined ||
        memoryCitation === undefined ||
        questions === undefined
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "agentMessage",
        id,
        text,
        phase,
        memoryCitation,
        ...(raw.questions !== undefined ? { questions } : {}),
      };
    }
    case "functionCallOutput": {
      const name = readString(raw.name);
      const namespace = parseOptionalNullableString(raw.namespace);
      const output = parseFunctionCallOutputBody(raw.output);
      if (name === null || namespace === undefined || output === null) {
        return null;
      }
      return {
        ...timestamps,
        type: "functionCallOutput",
        id,
        name,
        ...(raw.namespace !== undefined ? { namespace } : {}),
        output,
      };
    }
    case "plan": {
      const text = readString(raw.text);
      if (text === null) return null;
      return { ...timestamps, type: "plan", id, text };
    }
    case "reasoning": {
      if (!isStringArray(raw.summary) || !isStringArray(raw.content)) {
        return null;
      }
      return {
        ...timestamps,
        type: "reasoning",
        id,
        summary: raw.summary,
        content: raw.content,
      };
    }
    case "commandExecution": {
      const command = readString(raw.command);
      const cwd = readString(raw.cwd);
      const processId = parseNullableString(raw.processId);
      const source = parseOneOf(raw.source, COMMAND_SOURCES);
      const status = parseOneOf(raw.status, COMMAND_STATUSES);
      const commandActions = parseArray(raw.commandActions, parseCommandAction);
      const aggregatedOutput = parseNullableString(raw.aggregatedOutput);
      const exitCode = parseNullableNumber(raw.exitCode);
      const durationMs = parseNullableNumber(raw.durationMs);
      if (
        command === null ||
        cwd === null ||
        processId === undefined ||
        !source ||
        !status ||
        !commandActions ||
        aggregatedOutput === undefined ||
        exitCode === undefined ||
        durationMs === undefined
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "commandExecution",
        id,
        command,
        cwd,
        processId,
        source,
        status,
        commandActions,
        aggregatedOutput,
        exitCode,
        durationMs,
      };
    }
    case "fileChange": {
      const changes = parseArray(raw.changes, parseFileUpdateChange);
      const status = parseOneOf(raw.status, COMMAND_STATUSES);
      if (!changes || !status) return null;
      return { ...timestamps, type: "fileChange", id, changes, status };
    }
    case "mcpToolCall": {
      const server = readString(raw.server);
      const tool = readString(raw.tool);
      const status = parseOneOf(raw.status, TOOL_STATUSES);
      const appContext = parseNullable(raw.appContext, parseMcpAppContext);
      const mcpAppResourceUri = parseOptionalNullableString(
        raw.mcpAppResourceUri,
      );
      const mcpAppUi = parseOptionalNullable(raw.mcpAppUi, asObject);
      const pluginId = parseNullableString(raw.pluginId);
      const readOnlyHint = parseOptionalNullableBoolean(raw.readOnlyHint);
      const result = parseNullable(raw.result, parseMcpResult);
      const error = parseNullable(raw.error, parseMessageError);
      const durationMs = parseNullableNumber(raw.durationMs);
      if (
        server === null ||
        tool === null ||
        !status ||
        raw.arguments === undefined ||
        appContext === undefined ||
        mcpAppResourceUri === undefined ||
        mcpAppUi === undefined ||
        pluginId === undefined ||
        readOnlyHint === undefined ||
        result === undefined ||
        error === undefined ||
        durationMs === undefined
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "mcpToolCall",
        id,
        server,
        tool,
        status,
        arguments: raw.arguments,
        appContext,
        ...(raw.mcpAppResourceUri !== undefined ? { mcpAppResourceUri } : {}),
        ...(raw.mcpAppUi !== undefined ? { mcpAppUi } : {}),
        pluginId,
        ...(raw.readOnlyHint !== undefined ? { readOnlyHint } : {}),
        result,
        error,
        durationMs,
      };
    }
    case "dynamicToolCall": {
      const namespace = parseNullableString(raw.namespace);
      const tool = readString(raw.tool);
      const status = parseOneOf(raw.status, TOOL_STATUSES);
      const contentItems = parseNullable(raw.contentItems, (value) =>
        parseArray(value, parseDynamicContentItem),
      );
      const success = parseNullableBoolean(raw.success);
      const durationMs = parseNullableNumber(raw.durationMs);
      if (
        namespace === undefined ||
        tool === null ||
        raw.arguments === undefined ||
        !status ||
        contentItems === undefined ||
        success === undefined ||
        durationMs === undefined
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "dynamicToolCall",
        id,
        namespace,
        tool,
        arguments: raw.arguments,
        status,
        contentItems,
        success,
        durationMs,
      };
    }
    case "collabAgentToolCall": {
      const tool = parseOneOf(raw.tool, COLLAB_TOOLS);
      const status = parseOneOf(raw.status, TOOL_STATUSES);
      const senderThreadId = readString(raw.senderThreadId);
      const prompt = parseNullableString(raw.prompt);
      const model = parseNullableString(raw.model);
      const reasoningEffort = parseNullableString(raw.reasoningEffort);
      const agentsStates = parseAgentStates(raw.agentsStates);
      if (
        !tool ||
        !status ||
        senderThreadId === null ||
        !isStringArray(raw.receiverThreadIds) ||
        prompt === undefined ||
        model === undefined ||
        reasoningEffort === undefined ||
        !agentsStates
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "collabAgentToolCall",
        id,
        tool,
        status,
        senderThreadId,
        receiverThreadIds: raw.receiverThreadIds,
        prompt,
        model,
        reasoningEffort,
        agentsStates,
      };
    }
    case "subAgentActivity": {
      const kind = parseOneOf(raw.kind, SUB_AGENT_ACTIVITY_KINDS);
      const agentThreadId = readString(raw.agentThreadId);
      const agentPath = readString(raw.agentPath);
      const model = parseOptionalNullableString(raw.model);
      const reasoningEffort = parseOptionalNullableString(raw.reasoningEffort);
      if (
        !kind ||
        agentThreadId === null ||
        agentPath === null ||
        model === undefined ||
        reasoningEffort === undefined
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "subAgentActivity",
        id,
        kind,
        agentThreadId,
        agentPath,
        ...(raw.model !== undefined ? { model } : {}),
        ...(raw.reasoningEffort !== undefined ? { reasoningEffort } : {}),
      };
    }
    case "webSearch": {
      const query = readString(raw.query);
      const action = parseNullable(raw.action, parseWebSearchAction);
      if (query === null || action === undefined) return null;
      return { ...timestamps, type: "webSearch", id, query, action };
    }
    case "imageView": {
      const path = readString(raw.path);
      if (path === null) return null;
      return { ...timestamps, type: "imageView", id, path };
    }
    case "sleep": {
      if (!isNumber(raw.durationMs)) return null;
      return { ...timestamps, type: "sleep", id, durationMs: raw.durationMs };
    }
    case "imageGeneration": {
      const status = readString(raw.status);
      const revisedPrompt = parseNullableString(raw.revisedPrompt);
      const result = readString(raw.result);
      const savedPath = parseOptionalNullableString(raw.savedPath);
      if (
        status === null ||
        revisedPrompt === undefined ||
        result === null ||
        savedPath === undefined
      ) {
        return null;
      }
      return {
        ...timestamps,
        type: "imageGeneration",
        id,
        status,
        revisedPrompt,
        result,
        ...(raw.savedPath !== undefined ? { savedPath } : {}),
      };
    }
    case "enteredReviewMode": {
      const review = readString(raw.review);
      if (review === null) return null;
      return { ...timestamps, type: "enteredReviewMode", id, review };
    }
    case "exitedReviewMode": {
      const review = readString(raw.review);
      if (review === null) return null;
      return { ...timestamps, type: "exitedReviewMode", id, review };
    }
    case "contextCompaction":
      return { ...timestamps, type: "contextCompaction", id };
    default:
      return null;
  }
}

function parseTimestamps(
  raw: CodexJsonObject,
): CodexThreadItemTimestamps | null {
  const startedAtMs = parseOptionalNullableNumber(raw.startedAtMs);
  const completedAtMs = parseOptionalNullableNumber(raw.completedAtMs);
  if (startedAtMs === undefined || completedAtMs === undefined) return null;
  return {
    ...(raw.startedAtMs !== undefined ? { startedAtMs } : {}),
    ...(raw.completedAtMs !== undefined ? { completedAtMs } : {}),
  };
}

function parseMessagePhase(
  value: CodexJsonValue | undefined,
): CodexMessagePhase | null | undefined {
  if (value === null) return null;
  if (value === "commentary" || value === "final_answer") return value;
  return undefined;
}

function parseAsyncUserInputQuestions(
  value: CodexJsonValue,
): CodexAsyncUserInputQuestion[] | null {
  return parseArray(value, (entry) => {
    const question = asObject(entry);
    const title = readString(question?.title);
    if (!question || title === null) return null;
    if (question.options === null) return { title, options: null };
    if (isStringArray(question.options)) {
      return { title, options: question.options };
    }
    return null;
  });
}

function parseFunctionCallOutputBody(
  value: CodexJsonValue | undefined,
): CodexFunctionCallOutputBody | null {
  if (isString(value)) return value;
  return parseArray(value, parseFunctionCallOutputContentItem);
}

function parseFunctionCallOutputContentItem(
  value: CodexJsonValue,
): CodexFunctionCallOutputContentItem | null {
  const item = asObject(value);
  if (!item) return null;
  switch (item.type) {
    case "input_text": {
      const text = readString(item.text);
      return text !== null ? { type: "input_text", text } : null;
    }
    case "input_image": {
      const detail = parseOptionalImageDetail(item.detail);
      if (detail === undefined) return null;
      const imageUrl = readString(item.image_url);
      if (imageUrl !== null) {
        return {
          type: "input_image",
          ...(item.detail !== undefined ? { detail } : {}),
          image_url: imageUrl,
        };
      }
      const fileId = readString(item.file_id);
      if (fileId !== null) {
        return {
          type: "input_image",
          ...(item.detail !== undefined ? { detail } : {}),
          file_id: fileId,
        };
      }
      return null;
    }
    case "input_audio": {
      const audioUrl = readString(item.audio_url);
      if (audioUrl !== null) {
        return { type: "input_audio", audio_url: audioUrl };
      }
      const fileId = readString(item.file_id);
      if (fileId !== null) {
        return { type: "input_audio", file_id: fileId };
      }
      return null;
    }
    case "encrypted_content": {
      const encryptedContent = readString(item.encrypted_content);
      return encryptedContent !== null
        ? { type: "encrypted_content", encrypted_content: encryptedContent }
        : null;
    }
    default:
      return null;
  }
}

function parseUserInput(value: CodexJsonValue): CodexUserInput | null {
  const input = asObject(value);
  if (!input) return null;
  switch (input.type) {
    case "text": {
      const text = readString(input.text);
      const textElements = parseArray(input.text_elements, parseTextElement);
      if (text === null || !textElements) return null;
      return { type: "text", text, text_elements: textElements };
    }
    case "image": {
      const url = readString(input.url);
      const detail = parseOptionalImageDetail(input.detail);
      if (url === null || detail === undefined) return null;
      return {
        type: "image",
        url,
        ...(input.detail !== undefined ? { detail } : {}),
      };
    }
    case "localImage": {
      const path = readString(input.path);
      const detail = parseOptionalImageDetail(input.detail);
      if (path === null || detail === undefined) return null;
      return {
        type: "localImage",
        path,
        ...(input.detail !== undefined ? { detail } : {}),
      };
    }
    case "skill":
    case "mention": {
      const name = readString(input.name);
      const path = readString(input.path);
      if (name === null || path === null) return null;
      return { type: input.type, name, path };
    }
    default:
      return null;
  }
}

function parseTextElement(value: CodexJsonValue): CodexTextElement | null {
  const element = asObject(value);
  const range = asObject(element?.byteRange);
  const placeholder = parseNullableString(element?.placeholder);
  if (
    !element ||
    !range ||
    !isNumber(range.start) ||
    !isNumber(range.end) ||
    placeholder === undefined
  ) {
    return null;
  }
  return {
    byteRange: { start: range.start, end: range.end },
    placeholder,
  };
}

function parseHookPromptFragment(
  value: CodexJsonValue,
): CodexHookPromptFragment | null {
  const fragment = asObject(value);
  const text = readString(fragment?.text);
  const hookRunId = readString(fragment?.hookRunId);
  if (!fragment || text === null || hookRunId === null) return null;
  return { text, hookRunId };
}

function parseMemoryCitation(
  value: CodexJsonValue,
): CodexMemoryCitation | null {
  const citation = asObject(value);
  if (!citation || !isStringArray(citation.threadIds)) return null;
  const entries = parseArray(citation.entries, (entry) => {
    const object = asObject(entry);
    const path = readString(object?.path);
    const note = readString(object?.note);
    if (
      !object ||
      path === null ||
      !isNumber(object.lineStart) ||
      !isNumber(object.lineEnd) ||
      note === null
    ) {
      return null;
    }
    return {
      path,
      lineStart: object.lineStart,
      lineEnd: object.lineEnd,
      note,
    };
  });
  return entries ? { entries, threadIds: citation.threadIds } : null;
}

function parseCommandAction(value: CodexJsonValue): CodexCommandAction | null {
  const action = asObject(value);
  const command = readString(action?.command);
  if (!action || command === null) return null;
  switch (action.type) {
    case "read": {
      const name = readString(action.name);
      const path = readString(action.path);
      return name !== null && path !== null
        ? { type: "read", command, name, path }
        : null;
    }
    case "listFiles": {
      const path = parseNullableString(action.path);
      return path !== undefined ? { type: "listFiles", command, path } : null;
    }
    case "search": {
      const query = parseNullableString(action.query);
      const path = parseNullableString(action.path);
      return query !== undefined && path !== undefined
        ? { type: "search", command, query, path }
        : null;
    }
    case "unknown":
      return { type: "unknown", command };
    default:
      return null;
  }
}

function parseFileUpdateChange(
  value: CodexJsonValue,
): CodexFileUpdateChange | null {
  const change = asObject(value);
  const kind = asObject(change?.kind);
  const path = readString(change?.path);
  const diff = readString(change?.diff);
  if (!change || !kind || path === null || diff === null) return null;
  if (kind.type === "add" || kind.type === "delete") {
    return { path, kind: { type: kind.type }, diff };
  }
  if (kind.type === "update") {
    const movePath = parseNullableString(kind.move_path);
    if (movePath === undefined) return null;
    return { path, kind: { type: "update", move_path: movePath }, diff };
  }
  return null;
}

function parseMcpAppContext(value: CodexJsonValue) {
  const context = asObject(value);
  const connectorId = readString(context?.connectorId);
  const linkId = parseNullableString(context?.linkId);
  const resourceUri = parseNullableString(context?.resourceUri);
  if (
    !context ||
    connectorId === null ||
    linkId === undefined ||
    resourceUri === undefined
  ) {
    return null;
  }
  return { connectorId, linkId, resourceUri };
}

function parseMcpResult(value: CodexJsonValue): CodexMcpToolCallResult | null {
  const result = asObject(value);
  if (!result || !Array.isArray(result.content)) {
    return null;
  }
  const structuredContent = Object.hasOwn(result, "structuredContent")
    ? (result.structuredContent ?? null)
    : null;
  const meta = Object.hasOwn(result, "_meta") ? (result._meta ?? null) : null;
  return {
    content: result.content,
    structuredContent,
    _meta: meta,
  };
}

function parseMessageError(value: CodexJsonValue) {
  const error = asObject(value);
  const message = readString(error?.message);
  return error && message !== null ? { message } : null;
}

function parseDynamicContentItem(
  value: CodexJsonValue,
):
  | { type: "inputText"; text: string }
  | { type: "inputImage"; imageUrl: string }
  | null {
  const content = asObject(value);
  if (!content) return null;
  if (content.type === "inputText" && isString(content.text)) {
    return { type: "inputText", text: content.text };
  }
  if (content.type === "inputImage" && isString(content.imageUrl)) {
    return { type: "inputImage", imageUrl: content.imageUrl };
  }
  return null;
}

function parseAgentStates(value: CodexJsonValue | undefined) {
  const states = asObject(value);
  if (!states) return null;
  const result: {
    [key: string]:
      | { status: CodexCollabAgentStatus; message: string | null }
      | undefined;
  } = {};
  for (const [key, entry] of Object.entries(states)) {
    if (entry === undefined) {
      Object.defineProperty(result, key, {
        value: undefined,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      continue;
    }
    const state = asObject(entry);
    const status = parseOneOf(state?.status, COLLAB_AGENT_STATUSES);
    const message = parseNullableString(state?.message);
    if (!state || !status || message === undefined) return null;
    Object.defineProperty(result, key, {
      value: { status, message },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return result;
}

function parseWebSearchAction(
  value: CodexJsonValue,
): CodexWebSearchAction | null {
  const action = asObject(value);
  if (!action) return null;
  switch (action.type) {
    case "search": {
      const query = parseNullableString(action.query);
      const queries =
        action.queries === null
          ? null
          : isStringArray(action.queries)
            ? action.queries
            : undefined;
      return query !== undefined && queries !== undefined
        ? { type: "search", query, queries }
        : null;
    }
    case "openPage": {
      const url = parseNullableString(action.url);
      return url !== undefined ? { type: "openPage", url } : null;
    }
    case "findInPage": {
      const url = parseNullableString(action.url);
      const pattern = parseNullableString(action.pattern);
      return url !== undefined && pattern !== undefined
        ? { type: "findInPage", url, pattern }
        : null;
    }
    case "other":
      return { type: "other" };
    default:
      return null;
  }
}

function parseOptionalImageDetail(
  value: CodexJsonValue | undefined,
): CodexImageDetail | null | undefined {
  if (value === undefined || value === null) return null;
  if (
    value === "auto" ||
    value === "low" ||
    value === "high" ||
    value === "original"
  ) {
    return value;
  }
  return undefined;
}

function parseArray<T>(
  value: CodexJsonValue | undefined,
  parser: (entry: CodexJsonValue) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const result: T[] = [];
  for (const entry of value) {
    const parsed = parser(entry);
    if (parsed === null) return null;
    result.push(parsed);
  }
  return result;
}

function parseNullable<T>(
  value: CodexJsonValue | undefined,
  parser: (entry: CodexJsonValue) => T | null,
): T | null | undefined {
  if (value === null) return null;
  if (value === undefined) return undefined;
  const parsed = parser(value);
  return parsed === null ? undefined : parsed;
}

function parseOptionalNullable<T>(
  value: CodexJsonValue | undefined,
  parser: (entry: CodexJsonValue) => T | null,
): T | null | undefined {
  if (value === undefined || value === null) return null;
  const parsed = parser(value);
  return parsed === null ? undefined : parsed;
}

function parseOneOf<const T extends string>(
  value: CodexJsonValue | undefined,
  options: readonly T[],
): T | null {
  return typeof value === "string" &&
    (options as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function parseNullableString(
  value: CodexJsonValue | undefined,
): string | null | undefined {
  if (value === null) return null;
  return isString(value) ? value : undefined;
}

function parseOptionalNullableString(
  value: CodexJsonValue | undefined,
): string | null | undefined {
  if (value === undefined || value === null) return null;
  return isString(value) ? value : undefined;
}

function parseNullableNumber(
  value: CodexJsonValue | undefined,
): number | null | undefined {
  if (value === null) return null;
  return isNumber(value) ? value : undefined;
}

function parseOptionalNullableNumber(
  value: CodexJsonValue | undefined,
): number | null | undefined {
  if (value === undefined || value === null) return null;
  return isNumber(value) ? value : undefined;
}

function parseNullableBoolean(
  value: CodexJsonValue | undefined,
): boolean | null | undefined {
  if (value === null) return null;
  return isBoolean(value) ? value : undefined;
}

function parseOptionalNullableBoolean(
  value: CodexJsonValue | undefined,
): boolean | null | undefined {
  if (value === undefined || value === null) return null;
  return isBoolean(value) ? value : undefined;
}

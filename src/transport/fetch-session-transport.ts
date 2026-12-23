import type { CodexJsonObject } from "../core/index.js";
import {
  asObject,
  readObjectBoolean,
  readObjectField,
  readObjectNumber,
  readObjectString,
} from "../core/json.js";
import {
  jsonHeaders,
  normalizeTimeout,
  type RequestHeaders,
  readAbortReason,
  resolveHeaders,
  responseError,
  runRequestWithTimeout,
} from "./http-client.js";
import type {
  CodexSession,
  CodexSessionPage,
  CodexSessionTransport,
} from "./session-types.js";
import { CodexTransportError } from "./types.js";

export type CodexFetchSessionTransportOptions = {
  sessionsUrl: string;
  headers?: RequestHeaders;
  fetch?: typeof globalThis.fetch;
  requestTimeoutMs?: number;
};

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export function createFetchCodexSessionTransport(
  options: CodexFetchSessionTransportOptions,
): CodexSessionTransport {
  const request = options.fetch ?? globalThis.fetch;
  if (!request) {
    throw new CodexTransportError(
      "codex_session_fetch_unavailable",
      "This environment does not provide fetch",
    );
  }
  const timeoutMs = normalizeTimeout(
    options.requestTimeoutMs,
    DEFAULT_REQUEST_TIMEOUT_MS,
    "requestTimeoutMs",
    (message) => new TypeError(message),
  );

  return {
    async listSessions(listRequest = {}, requestOptions) {
      if (
        listRequest.limit !== undefined &&
        (!Number.isInteger(listRequest.limit) || listRequest.limit <= 0)
      ) {
        throw new CodexTransportError(
          "codex_session_invalid_request",
          "limit must be a positive integer",
          { limit: listRequest.limit },
        );
      }
      const url = new URL(options.sessionsUrl, resolveBaseUrl());
      if (listRequest.cursor)
        url.searchParams.set("cursor", listRequest.cursor);
      if (listRequest.limit !== undefined)
        url.searchParams.set("limit", String(listRequest.limit));
      if (listRequest.includeArchived)
        url.searchParams.set("include_archived", "true");
      const value = await requestJson(
        request,
        relativeUrl(options.sessionsUrl, url),
        async () => ({
          headers: (await resolveHeaders(options.headers)) ?? {},
        }),
        timeoutMs,
        requestOptions?.signal,
        "codex_session_list_failed",
      );
      return parseSessionPage(value);
    },
    async createSession(createRequest = {}, requestOptions) {
      const value = await requestJson(
        request,
        options.sessionsUrl,
        async () => ({
          method: "POST",
          headers: await jsonHeaders(options.headers),
          body: JSON.stringify(
            createRequest.title ? { title: createRequest.title } : {},
          ),
        }),
        timeoutMs,
        requestOptions?.signal,
        "codex_session_create_failed",
      );
      return parseSession(readObjectField(value, "session") ?? value);
    },
    async renameSession(sessionId, title, requestOptions) {
      const value = await requestJson(
        request,
        sessionUrl(options.sessionsUrl, sessionId),
        async () => ({
          method: "PATCH",
          headers: await jsonHeaders(options.headers),
          body: JSON.stringify({ title }),
        }),
        timeoutMs,
        requestOptions?.signal,
        "codex_session_rename_failed",
      );
      return parseSession(readObjectField(value, "session") ?? value);
    },
    async archiveSession(sessionId, requestOptions) {
      await requestVoid(
        request,
        sessionUrl(options.sessionsUrl, sessionId, "/archive"),
        async () => ({
          method: "POST",
          headers: await jsonHeaders(options.headers),
        }),
        timeoutMs,
        requestOptions?.signal,
        "codex_session_archive_failed",
      );
    },
    async unarchiveSession(sessionId, requestOptions) {
      const value = await requestJson(
        request,
        sessionUrl(options.sessionsUrl, sessionId, "/unarchive"),
        async () => ({
          method: "POST",
          headers: await jsonHeaders(options.headers),
        }),
        timeoutMs,
        requestOptions?.signal,
        "codex_session_unarchive_failed",
      );
      return parseSession(readObjectField(value, "session") ?? value);
    },
    async deleteSession(sessionId, requestOptions) {
      await requestVoid(
        request,
        sessionUrl(options.sessionsUrl, sessionId),
        async () => ({
          method: "DELETE",
          headers: (await resolveHeaders(options.headers)) ?? {},
        }),
        timeoutMs,
        requestOptions?.signal,
        "codex_session_delete_failed",
      );
    },
  };
}

async function requestJson(
  request: typeof globalThis.fetch,
  url: string,
  buildInit: () => Promise<RequestInit>,
  timeoutMs: number,
  externalSignal: AbortSignal | undefined,
  code: string,
): Promise<CodexJsonObject> {
  try {
    return await runRequestWithTimeout(
      code,
      timeoutMs,
      externalSignal,
      async (signal) => {
        const init = await buildInit();
        const response = await request(url, { ...init, signal });
        if (!response.ok) {
          throw await responseError(response, code);
        }
        const value = await response.json().catch(() => null);
        const object = asObject(value);
        if (!object) {
          throw new CodexTransportError(
            code,
            `Codex session request failed: ${code}`,
            value,
          );
        }
        return object;
      },
    );
  } catch (error) {
    throw normalizeSessionRequestError(error, externalSignal, code);
  }
}

async function requestVoid(
  request: typeof globalThis.fetch,
  url: string,
  buildInit: () => Promise<RequestInit>,
  timeoutMs: number,
  externalSignal: AbortSignal | undefined,
  code: string,
): Promise<void> {
  try {
    await runRequestWithTimeout(
      code,
      timeoutMs,
      externalSignal,
      async (signal) => {
        const init = await buildInit();
        const response = await request(url, { ...init, signal });
        if (!response.ok) {
          throw await responseError(response, code);
        }
        if (response.status === 204) return;
        const body = await response.text().catch(() => "");
        if (body.trim() === "") return;
      },
    );
  } catch (error) {
    throw normalizeSessionRequestError(error, externalSignal, code);
  }
}

function normalizeSessionRequestError(
  error: unknown,
  externalSignal: AbortSignal | undefined,
  code: string,
): Error {
  if (externalSignal?.aborted) {
    return readAbortReason(externalSignal);
  }
  if (error instanceof CodexTransportError) {
    if (error.code === "codex_request_timeout") {
      return new CodexTransportError(
        "codex_session_request_timeout",
        "Codex session request timed out",
        error,
      );
    }
    return error;
  }
  return new CodexTransportError(
    code,
    `Codex session request failed: ${code}`,
    error,
  );
}

function parseSessionPage(value: CodexJsonObject): CodexSessionPage {
  const rawSessions = value.sessions ?? value.data;
  if (!Array.isArray(rawSessions)) {
    throw new CodexTransportError(
      "codex_session_invalid_response",
      "Codex session list is missing sessions",
      value,
    );
  }
  return {
    sessions: rawSessions.map((entry) => parseSession(entry)),
    nextCursor: readNonEmptyString(value, "nextCursor", "next_cursor"),
  };
}

function parseSession(value: unknown): CodexSession {
  const object = asObject(value);
  if (!object) return invalidSession(value);
  const id = readNonEmptyString(object, "id", "conversation_id");
  const threadId = readNonEmptyString(object, "threadId", "thread_id");
  const createdAt = parseTimestamp(object, "createdAt", "created_at");
  const updatedAt = parseTimestamp(object, "updatedAt", "updated_at");
  if (!id || !threadId || createdAt === null || updatedAt === null) {
    return invalidSession(value);
  }
  return {
    id,
    threadId,
    title: readNonEmptyString(object, "title", "name") ?? "New session",
    preview: readObjectString(object, "preview") ?? "",
    createdAt,
    updatedAt,
    archived: readObjectBoolean(object, "archived") ?? false,
    raw: object,
  };
}

function parseTimestamp(
  object: CodexJsonObject,
  ...keys: string[]
): number | null {
  const numeric = readObjectNumber(object, ...keys);
  if (numeric !== null) return numeric;
  for (const key of keys) {
    const raw = readObjectString(object, key);
    if (raw === null || raw.trim() === "") continue;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function readNonEmptyString(
  object: CodexJsonObject,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = readObjectString(object, key);
    if (value !== null && value.trim() !== "") return value.trim();
  }
  return null;
}

function invalidSession(value: unknown): never {
  throw new CodexTransportError(
    "codex_session_invalid_response",
    "Codex session response is invalid",
    value,
  );
}

function sessionUrl(base: string, id: string, suffix = "") {
  const trimmed = id.trim();
  if (trimmed === "" || trimmed === "." || trimmed === "..") {
    throw new CodexTransportError(
      "codex_session_invalid_id",
      `Invalid session id: ${JSON.stringify(id)}`,
      { sessionId: id },
    );
  }
  const url = new URL(base, resolveBaseUrl());
  const normalizedPath = url.pathname.replace(/\/+$/, "");
  url.pathname = `${normalizedPath}/${encodeURIComponent(id)}${suffix}`;
  return relativeUrl(base, url);
}

function resolveBaseUrl() {
  return typeof window === "undefined"
    ? "http://codex-ui.local"
    : window.location.href;
}

function relativeUrl(original: string, resolved: URL) {
  if (/^https?:\/\//.test(original)) return resolved.toString();
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

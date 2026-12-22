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
  resolveHeaders,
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
    async listSessions(listRequest = {}) {
      const url = new URL(options.sessionsUrl, resolveBaseUrl());
      if (listRequest.cursor)
        url.searchParams.set("cursor", listRequest.cursor);
      if (listRequest.limit)
        url.searchParams.set("limit", String(listRequest.limit));
      if (listRequest.includeArchived)
        url.searchParams.set("include_archived", "true");
      const value = await requestJson(
        request,
        relativeUrl(options.sessionsUrl, url),
        { headers: (await resolveHeaders(options.headers)) ?? {} },
        timeoutMs,
        "codex_session_list_failed",
      );
      return parseSessionPage(value);
    },
    async createSession(createRequest = {}) {
      const value = await requestJson(
        request,
        options.sessionsUrl,
        {
          method: "POST",
          headers: await jsonHeaders(options.headers),
          body: JSON.stringify(
            createRequest.title ? { title: createRequest.title } : {},
          ),
        },
        timeoutMs,
        "codex_session_create_failed",
      );
      return parseSession(readObjectField(value, "session") ?? value);
    },
    async renameSession(sessionId, title) {
      const value = await requestJson(
        request,
        sessionUrl(options.sessionsUrl, sessionId),
        {
          method: "PATCH",
          headers: await jsonHeaders(options.headers),
          body: JSON.stringify({ title }),
        },
        timeoutMs,
        "codex_session_rename_failed",
      );
      return parseSession(readObjectField(value, "session") ?? value);
    },
    async archiveSession(sessionId) {
      await requestJson(
        request,
        `${sessionUrl(options.sessionsUrl, sessionId)}/archive`,
        { method: "POST", headers: await jsonHeaders(options.headers) },
        timeoutMs,
        "codex_session_archive_failed",
      );
    },
    async unarchiveSession(sessionId) {
      const value = await requestJson(
        request,
        `${sessionUrl(options.sessionsUrl, sessionId)}/unarchive`,
        { method: "POST", headers: await jsonHeaders(options.headers) },
        timeoutMs,
        "codex_session_unarchive_failed",
      );
      return parseSession(readObjectField(value, "session") ?? value);
    },
    async deleteSession(sessionId) {
      await requestJson(
        request,
        sessionUrl(options.sessionsUrl, sessionId),
        {
          method: "DELETE",
          headers: (await resolveHeaders(options.headers)) ?? {},
        },
        timeoutMs,
        "codex_session_delete_failed",
      );
    },
  };
}

async function requestJson(
  request: typeof globalThis.fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  code: string,
): Promise<CodexJsonObject> {
  try {
    return await runRequestWithTimeout(
      code,
      timeoutMs,
      undefined,
      async (signal) => {
        const response = await request(url, { ...init, signal });
        const value = await response.json().catch(() => null);
        const object = asObject(value);
        if (!response.ok || !object) {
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
    if (error instanceof CodexTransportError) {
      if (error.code === "codex_request_timeout") {
        throw new CodexTransportError(
          "codex_session_request_timeout",
          "Codex session request timed out",
          error,
        );
      }
      throw error;
    }
    throw new CodexTransportError(
      code,
      `Codex session request failed: ${code}`,
      error,
    );
  }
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
    nextCursor: readObjectString(value, "nextCursor", "next_cursor"),
  };
}

function parseSession(value: unknown): CodexSession {
  const object = asObject(value);
  if (!object) return invalidSession(value);
  const id = readObjectString(object, "id", "conversation_id");
  const threadId = readObjectString(object, "threadId", "thread_id");
  const createdAt = readObjectNumber(object, "createdAt", "created_at");
  const updatedAt = readObjectNumber(object, "updatedAt", "updated_at");
  if (!id || !threadId || createdAt === null || updatedAt === null) {
    return invalidSession(value);
  }
  return {
    id,
    threadId,
    title: readObjectString(object, "title", "name") ?? "New session",
    preview: readObjectString(object, "preview") ?? "",
    createdAt,
    updatedAt,
    archived: readObjectBoolean(object, "archived") ?? false,
    raw: object,
  };
}

function invalidSession(value: unknown): never {
  throw new CodexTransportError(
    "codex_session_invalid_response",
    "Codex session response is invalid",
    value,
  );
}

function sessionUrl(base: string, id: string) {
  return `${base.replace(/\/$/, "")}/${encodeURIComponent(id)}`;
}

function resolveBaseUrl() {
  return typeof window === "undefined"
    ? "http://codex-ui.local"
    : window.location.href;
}

function relativeUrl(original: string, resolved: URL) {
  if (/^https?:\/\//.test(original)) return resolved.toString();
  return `${resolved.pathname}${resolved.search}`;
}

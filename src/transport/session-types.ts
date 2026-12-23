import type { CodexJsonObject } from "../core/index.js";

export type CodexSession = {
  /** Stable host-owned id exposed to the browser. */
  id: string;
  /** Native Codex App Server thread id. */
  threadId: string;
  title: string;
  preview: string;
  createdAt: number;
  updatedAt: number;
  archived: boolean;
  raw: CodexJsonObject;
};

export type CodexSessionPage = {
  sessions: CodexSession[];
  nextCursor: string | null;
};

export type CodexListSessionsRequest = {
  cursor?: string;
  limit?: number;
  includeArchived?: boolean;
};

export type CodexSessionRequestOptions = {
  signal?: AbortSignal;
};

export interface CodexSessionTransport {
  listSessions(
    request?: CodexListSessionsRequest,
    options?: CodexSessionRequestOptions,
  ): Promise<CodexSessionPage>;
  createSession(
    request?: { title?: string },
    options?: CodexSessionRequestOptions,
  ): Promise<CodexSession>;
  renameSession(
    sessionId: string,
    title: string,
    options?: CodexSessionRequestOptions,
  ): Promise<CodexSession>;
  archiveSession(
    sessionId: string,
    options?: CodexSessionRequestOptions,
  ): Promise<void>;
  unarchiveSession(
    sessionId: string,
    options?: CodexSessionRequestOptions,
  ): Promise<CodexSession>;
  deleteSession(
    sessionId: string,
    options?: CodexSessionRequestOptions,
  ): Promise<void>;
}

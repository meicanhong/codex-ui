"use client";

import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type CodexSession,
  type CodexSessionTransport,
  CodexTransportError,
} from "../../transport/index.js";
import { useCodexThreadActions } from "./thread-context.js";

export type CodexSessionController = {
  sessions: CodexSession[];
  activeSession: CodexSession | null;
  loading: boolean;
  mutating: boolean;
  error: Error | null;
  refreshSessions: () => Promise<boolean>;
  createSession: (title?: string) => Promise<boolean>;
  switchSession: (sessionId: string) => Promise<boolean>;
  renameSession: (sessionId: string, title: string) => Promise<boolean>;
  archiveSession: (sessionId: string) => Promise<boolean>;
  unarchiveSession: (sessionId: string) => Promise<boolean>;
  deleteSession: (sessionId: string) => Promise<boolean>;
};

export type CodexSessionProviderProps = PropsWithChildren<{
  transport: CodexSessionTransport;
  initialSessionId?: string | null;
  autoLoad?: boolean;
  autoCreate?: boolean;
  includeArchived?: boolean;
  onError?: (error: Error) => void;
  onSessionChange?: (session: CodexSession | null) => void;
}>;

const CodexSessionContext = createContext<CodexSessionController | null>(null);

export function CodexSessionProvider({
  autoCreate = true,
  autoLoad = true,
  children,
  includeArchived = true,
  initialSessionId = null,
  onError,
  onSessionChange,
  transport,
}: CodexSessionProviderProps) {
  const thread = useCodexThreadActions();
  const [sessions, setSessions] = useState<CodexSession[]>([]);
  const [activeSession, setActiveSession] = useState<CodexSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const mountedRef = useRef(false);
  const activeRef = useRef<CodexSession | null>(null);
  const sessionsRef = useRef<CodexSession[]>(sessions);
  const didAutoLoadRef = useRef(false);
  const wasRunningRef = useRef(thread.running);
  const wasRunningSessionIdRef = useRef<string | null>(null);
  const switchingSessionRef = useRef(false);
  const listRefreshEpochRef = useRef(0);

  useEffect(() => {
    activeRef.current = activeSession;
  }, [activeSession]);

  const updateSessions = useCallback(
    (updater: (current: CodexSession[]) => CodexSession[]) => {
      listRefreshEpochRef.current += 1;
      const next = updater(sessionsRef.current);
      sessionsRef.current = next;
      setSessions(next);
      return next;
    },
    [],
  );

  const reportError = useCallback(
    (value: unknown) => {
      const nextError =
        value instanceof Error ? value : new Error(String(value));
      if (mountedRef.current) setError(nextError);
      onError?.(nextError);
      return nextError;
    },
    [onError],
  );

  const activate = useCallback(
    async (session: CodexSession) => {
      if (thread.running && thread.capabilities.backgroundTurns !== true) {
        reportError(
          new CodexTransportError(
            "codex_session_switch_while_running",
            "Stop the active turn before switching sessions",
          ),
        );
        return false;
      }
      switchingSessionRef.current = true;
      try {
        const loaded = await thread.loadThread({
          conversationId: session.id,
          threadId: session.threadId,
        });
        if (!loaded || !mountedRef.current) return false;
        const latest =
          sessionsRef.current.find((entry) => entry.id === session.id) ??
          session;
        activeRef.current = latest;
        setActiveSession(latest);
        setError(null);
        onSessionChange?.(latest);
        return true;
      } finally {
        switchingSessionRef.current = false;
      }
    },
    [onSessionChange, reportError, thread],
  );

  const createSession = useCallback(
    async (title?: string) => {
      if (thread.running && thread.capabilities.backgroundTurns !== true) {
        reportError(
          new CodexTransportError(
            "codex_session_create_while_running",
            "Stop the active turn before creating a session",
          ),
        );
        return false;
      }
      return mutateSession(
        mountedRef,
        setMutating,
        setError,
        reportError,
        async () => {
          const session = await transport.createSession({ title });
          if (!mountedRef.current) return false;
          updateSessions((current) =>
            sortSessions([session, ...withoutSession(current, session.id)]),
          );
          return activate(session);
        },
      );
    },
    [
      activate,
      reportError,
      thread.capabilities.backgroundTurns,
      thread.running,
      transport,
      updateSessions,
    ],
  );

  const refreshSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await transport.listSessions({ includeArchived });
      if (!mountedRef.current) return false;
      const nextSessions = updateSessions(() => sortSessions(page.sessions));
      const preferred =
        nextSessions.find((session) => session.id === activeRef.current?.id) ??
        nextSessions.find((session) => session.id === initialSessionId) ??
        nextSessions.find((session) => !session.archived) ??
        null;
      if (preferred) return activate(preferred);
      if (autoCreate) return createSession();
      if (!thread.resetThread()) return false;
      activeRef.current = null;
      setActiveSession(null);
      onSessionChange?.(null);
      return true;
    } catch (value) {
      reportError(value);
      return false;
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [
    activate,
    autoCreate,
    createSession,
    includeArchived,
    initialSessionId,
    onSessionChange,
    reportError,
    thread,
    transport,
    updateSessions,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    if (autoLoad && !didAutoLoadRef.current) {
      didAutoLoadRef.current = true;
      void refreshSessions();
    }
    return () => {
      mountedRef.current = false;
    };
  }, [autoLoad, refreshSessions]);

  useEffect(() => {
    const currentSessionId = activeSession?.id ?? null;
    const turnCompleted =
      wasRunningRef.current &&
      !thread.running &&
      !switchingSessionRef.current &&
      currentSessionId !== null &&
      wasRunningSessionIdRef.current === currentSessionId;
    wasRunningRef.current = thread.running;
    wasRunningSessionIdRef.current = thread.running ? currentSessionId : null;
    if (!turnCompleted) return;
    const refreshEpoch = listRefreshEpochRef.current + 1;
    listRefreshEpochRef.current = refreshEpoch;
    void transport
      .listSessions({ includeArchived })
      .then((page) => {
        if (
          !mountedRef.current ||
          listRefreshEpochRef.current !== refreshEpoch
        ) {
          return;
        }
        const nextSessions = updateSessions(() => sortSessions(page.sessions));
        const nextActive =
          nextSessions.find(
            (session) => session.id === activeRef.current?.id,
          ) ?? null;
        if (nextActive) {
          setActiveSession(nextActive);
          activeRef.current = nextActive;
          onSessionChange?.(nextActive);
        }
      })
      .catch((value) => {
        if (
          mountedRef.current &&
          listRefreshEpochRef.current === refreshEpoch
        ) {
          reportError(value);
        }
      });
  }, [
    activeSession?.id,
    includeArchived,
    onSessionChange,
    reportError,
    thread.running,
    transport,
    updateSessions,
  ]);

  const switchSession = useCallback(
    async (sessionId: string) => {
      const session = sessionsRef.current.find(
        (entry) => entry.id === sessionId,
      );
      if (!session || session.archived) return false;
      if (session.id === activeRef.current?.id) return true;
      setLoading(true);
      try {
        return await activate(session);
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [activate],
  );

  const renameSession = useCallback(
    async (sessionId: string, rawTitle: string) => {
      const title = rawTitle.trim();
      if (!title) return false;
      return mutateSession(
        mountedRef,
        setMutating,
        setError,
        reportError,
        async () => {
          const session = await transport.renameSession(sessionId, title);
          if (!mountedRef.current) return false;
          updateSessions((current) =>
            sortSessions(
              current.map((entry) =>
                entry.id === sessionId ? session : entry,
              ),
            ),
          );
          if (activeRef.current?.id === sessionId) {
            activeRef.current = session;
            setActiveSession(session);
            onSessionChange?.(session);
          }
          return true;
        },
      );
    },
    [onSessionChange, reportError, transport, updateSessions],
  );

  const moveAwayFrom = useCallback(
    async (sessionId: string, nextSessions: CodexSession[]) => {
      if (activeRef.current?.id !== sessionId) return true;
      const next = nextSessions.find((entry) => !entry.archived) ?? null;
      if (next) return activate(next);
      if (!thread.resetThread()) return false;
      activeRef.current = null;
      setActiveSession(null);
      onSessionChange?.(null);
      return true;
    },
    [activate, onSessionChange, thread],
  );

  const archiveSession = useCallback(
    async (sessionId: string) =>
      mutateSession(
        mountedRef,
        setMutating,
        setError,
        reportError,
        async () => {
          if (thread.running && activeRef.current?.id === sessionId) {
            throw new CodexTransportError(
              "codex_session_archive_while_running",
              "Stop the active turn before archiving its session",
            );
          }
          await transport.archiveSession(sessionId);
          if (!mountedRef.current) return false;
          const nextSessions = updateSessions((current) =>
            sortSessions(
              current.map((entry) =>
                entry.id === sessionId ? { ...entry, archived: true } : entry,
              ),
            ),
          );
          return moveAwayFrom(sessionId, nextSessions);
        },
      ),
    [moveAwayFrom, reportError, thread.running, transport, updateSessions],
  );

  const unarchiveSession = useCallback(
    async (sessionId: string) =>
      mutateSession(
        mountedRef,
        setMutating,
        setError,
        reportError,
        async () => {
          const session = await transport.unarchiveSession(sessionId);
          if (!mountedRef.current) return false;
          updateSessions((current) =>
            sortSessions(
              current.map((entry) =>
                entry.id === sessionId ? session : entry,
              ),
            ),
          );
          return true;
        },
      ),
    [reportError, transport, updateSessions],
  );

  const deleteSession = useCallback(
    async (sessionId: string) =>
      mutateSession(
        mountedRef,
        setMutating,
        setError,
        reportError,
        async () => {
          if (thread.running && activeRef.current?.id === sessionId) {
            throw new CodexTransportError(
              "codex_session_delete_while_running",
              "Stop the active turn before deleting its session",
            );
          }
          await transport.deleteSession(sessionId);
          if (!mountedRef.current) return false;
          const nextSessions = updateSessions((current) =>
            current.filter((entry) => entry.id !== sessionId),
          );
          const moved = await moveAwayFrom(sessionId, nextSessions);
          if (
            moved &&
            nextSessions.every((entry) => entry.archived) &&
            autoCreate
          ) {
            return createSession();
          }
          return moved;
        },
      ),
    [
      autoCreate,
      createSession,
      moveAwayFrom,
      reportError,
      thread.running,
      transport,
      updateSessions,
    ],
  );

  const value = useMemo<CodexSessionController>(
    () => ({
      sessions,
      activeSession,
      loading,
      mutating,
      error,
      refreshSessions,
      createSession,
      switchSession,
      renameSession,
      archiveSession,
      unarchiveSession,
      deleteSession,
    }),
    [
      activeSession,
      archiveSession,
      createSession,
      deleteSession,
      error,
      loading,
      mutating,
      refreshSessions,
      renameSession,
      sessions,
      switchSession,
      unarchiveSession,
    ],
  );

  return (
    <CodexSessionContext.Provider value={value}>
      {children}
    </CodexSessionContext.Provider>
  );
}

export function useOptionalCodexSessions(): CodexSessionController | null {
  return useContext(CodexSessionContext);
}

export function useCodexSessions() {
  const context = useContext(CodexSessionContext);
  if (!context) {
    throw new Error(
      "useCodexSessions must be used inside CodexSessionProvider",
    );
  }
  return context;
}

async function mutateSession(
  mountedRef: { current: boolean },
  setMutating: (value: boolean) => void,
  setError: (value: Error | null) => void,
  reportError: (value: unknown) => Error,
  operation: () => Promise<boolean>,
) {
  setMutating(true);
  setError(null);
  try {
    return await operation();
  } catch (value) {
    reportError(value);
    return false;
  } finally {
    if (mountedRef.current) setMutating(false);
  }
}

function withoutSession(sessions: CodexSession[], sessionId: string) {
  return sessions.filter((session) => session.id !== sessionId);
}

function sortSessions(sessions: CodexSession[]) {
  return [...sessions].sort((left, right) => {
    if (left.archived !== right.archived) return left.archived ? 1 : -1;
    return right.updatedAt - left.updatedAt;
  });
}

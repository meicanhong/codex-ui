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
  useSyncExternalStore,
} from "react";
import {
  type CodexApprovalDecision,
  type CodexEvent,
  type CodexJsonValue,
  type CodexModelOption,
  type CodexSkillOption,
  type CodexThreadState,
  type CodexUserInput,
  createCodexThreadState,
  reduceCodexEvent,
} from "../../core/index.js";
import {
  type CodexImageInput,
  type CodexRuntimeStatus,
  type CodexSkillInput,
  type CodexTransport,
  type CodexTransportCapabilities,
  CodexTransportError,
} from "../../transport/index.js";
import {
  approvalDecisionEquals,
  createDefaultId,
  findRunningTurnId,
  readErrorCode,
  runTurnStream,
  toError,
} from "./turn-runner.js";

export type CodexDynamicToolContentItem =
  | { type: "inputText"; text: string }
  | { type: "inputImage"; imageUrl: string };

export type CodexDynamicToolResult = {
  contentItems: CodexDynamicToolContentItem[];
  success: boolean;
};

export type CodexDynamicToolContext = {
  callId: string;
  tool: string;
  threadId: string;
  turnId: string;
};

export type CodexDynamicToolHandler = (
  args: CodexJsonValue,
  context: CodexDynamicToolContext,
) => Promise<CodexDynamicToolResult> | CodexDynamicToolResult;

export type CodexThreadActions = {
  runtimeStatus: CodexRuntimeStatus | null;
  statusLoading: boolean;
  threadLoading: boolean;
  running: boolean;
  activeTurnId: string | null;
  error: Error | null;
  transport: CodexTransport;
  capabilities: CodexTransportCapabilities;
  models: CodexModelOption[];
  skills: CodexSkillOption[];
  refreshStatus: () => Promise<void>;
  refreshCatalog: () => Promise<void>;
  sendMessage: (
    message: string,
    images?: readonly CodexImageInput[],
    skills?: readonly CodexSkillInput[],
  ) => Promise<boolean>;
  steerTurn: (
    message: string,
    images?: readonly CodexImageInput[],
    skills?: readonly CodexSkillInput[],
  ) => Promise<boolean>;
  stop: () => Promise<void>;
  loadThread: (thread: string | CodexThreadReference) => Promise<boolean>;
  resetThread: (thread?: CodexThreadReference | null) => boolean;
  respondToApproval: (
    requestId: string | number,
    decision: CodexApprovalDecision,
  ) => Promise<boolean>;
  respondToServerRequest: (
    requestId: string | number,
    result: CodexJsonValue,
  ) => Promise<boolean>;
};

export type CodexThreadController = CodexThreadActions & {
  state: CodexThreadState;
};

export type CodexThreadReference = {
  /** Stable host-owned conversation key for subsequent turns. */
  conversationId: string;
  /** Native App Server thread id used to load protocol history. */
  threadId: string;
};

export type CodexThreadProviderProps = PropsWithChildren<{
  transport: CodexTransport;
  initialState?: CodexThreadState;
  initialThreadId?: string | null;
  initialConversationId?: string | null;
  createConversationId?: () => string;
  /** @deprecated Use createConversationId; kept as a compatibility alias. */
  createThreadId?: () => string;
  autoRefreshStatus?: boolean;
  dynamicTools?: Record<string, CodexDynamicToolHandler>;
  onError?: (error: Error) => void;
  onEvent?: (event: CodexEvent, state: CodexThreadState) => void;
}>;

type ThreadStateStore = {
  getState: () => CodexThreadState;
  subscribe: (listener: () => void) => () => void;
  dispatch: (event: CodexEvent) => CodexThreadState;
};

function createThreadStateStore(
  initialState: CodexThreadState,
  onEventRef: { current: CodexThreadProviderProps["onEvent"] },
): ThreadStateStore {
  let current = initialState;
  const listeners = new Set<() => void>();
  return {
    getState: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispatch: (event) => {
      const next = reduceCodexEvent(current, event);
      if (next !== current) {
        current = next;
        for (const listener of listeners) listener();
      }
      onEventRef.current?.(event, next);
      return next;
    },
  };
}

const CodexThreadStateContext = createContext<CodexThreadState | null>(null);
const CodexThreadActionsContext = createContext<CodexThreadActions | null>(
  null,
);

export function CodexThreadProvider({
  autoRefreshStatus = true,
  children,
  createConversationId,
  createThreadId,
  dynamicTools,
  initialConversationId = null,
  initialState,
  initialThreadId = null,
  onError,
  onEvent,
  transport,
}: CodexThreadProviderProps) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const dynamicToolsRef = useRef(dynamicTools);
  dynamicToolsRef.current = dynamicTools;

  const storeRef = useRef<ThreadStateStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createThreadStateStore(
      initialState ?? createCodexThreadState(initialThreadId),
      onEventRef,
    );
  }
  const store = storeRef.current;
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );

  const [runtimeStatus, setRuntimeStatus] = useState<CodexRuntimeStatus | null>(
    null,
  );
  const [statusLoading, setStatusLoading] = useState(false);
  const [threadLoading, setThreadLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [models, setModels] = useState<CodexModelOption[]>([]);
  const [skills, setSkills] = useState<CodexSkillOption[]>([]);

  const conversationIdRef = useRef<string | null>(initialConversationId);
  const abortRef = useRef<AbortController | null>(null);
  const activeTurnIdRef = useRef<string | null>(null);
  const backgroundTurnIdRef = useRef<string | null>(null);
  const resumeEpochRef = useRef<number | null>(null);
  const resumeTokenRef = useRef(0);
  const loadEpochRef = useRef(0);
  const loadActiveRef = useRef(false);
  const mountedRef = useRef(false);
  const handledDynamicToolIdsRef = useRef<Set<string>>(new Set());

  const runnerRefs = useMemo(
    () => ({
      abortRef,
      activeTurnIdRef,
      backgroundTurnIdRef,
      mountedRef,
    }),
    [],
  );

  const dispatch = useCallback(
    (event: CodexEvent) => {
      if (event.kind === "resetThread") {
        handledDynamicToolIdsRef.current.clear();
      }
      return store.dispatch(event);
    },
    [store],
  );

  const reportError = useCallback(
    (value: unknown) => {
      const nextError = toError(value);
      if (mountedRef.current) {
        setError(nextError);
        onError?.(nextError);
      }
      return nextError;
    },
    [onError],
  );

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    setError(null);
    try {
      const status = await transport.getStatus();
      if (mountedRef.current) setRuntimeStatus(status);
    } catch (value) {
      reportError(value);
      if (mountedRef.current) setRuntimeStatus(null);
    } finally {
      if (mountedRef.current) setStatusLoading(false);
    }
  }, [reportError, transport]);

  const refreshCatalog = useCallback(async () => {
    const canListModels =
      transport.capabilities.models === true &&
      typeof transport.listModels === "function";
    const canListSkills =
      transport.capabilities.skills === true &&
      typeof transport.listSkills === "function";
    if (!canListModels && !canListSkills) return;
    const [modelsResult, skillsResult] = await Promise.allSettled([
      canListModels && transport.listModels
        ? transport.listModels()
        : Promise.resolve(null),
      canListSkills && transport.listSkills
        ? transport.listSkills()
        : Promise.resolve(null),
    ]);
    if (!mountedRef.current) return;
    if (modelsResult.status === "fulfilled" && modelsResult.value !== null) {
      setModels(modelsResult.value);
    }
    if (skillsResult.status === "fulfilled" && skillsResult.value !== null) {
      setSkills(skillsResult.value);
    }
  }, [transport]);

  const resumeBackgroundTurn = useCallback(
    async (conversationId: string, expectedEpoch?: number) => {
      const targetEpoch = expectedEpoch ?? loadEpochRef.current;
      if (
        transport.capabilities.backgroundTurns !== true ||
        !transport.findActiveBackgroundTurn ||
        !transport.subscribeBackgroundTurn ||
        abortRef.current ||
        resumeEpochRef.current === targetEpoch
      ) {
        return false;
      }
      const token = resumeTokenRef.current + 1;
      resumeTokenRef.current = token;
      resumeEpochRef.current = targetEpoch;
      try {
        const backgroundTurn = await transport.findActiveBackgroundTurn({
          conversationId,
        });
        if (
          !backgroundTurn ||
          !mountedRef.current ||
          abortRef.current ||
          resumeTokenRef.current !== token ||
          loadEpochRef.current !== targetEpoch
        ) {
          return false;
        }
        const controller = new AbortController();
        abortRef.current = controller;
        backgroundTurnIdRef.current = backgroundTurn.turnId;
        conversationIdRef.current = conversationId;
        setRunning(true);
        setError(null);
        const subscribe = transport.subscribeBackgroundTurn;
        void runTurnStream({
          controller,
          dispatch,
          fallbackThreadId: store.getState().threadId,
          getState: store.getState,
          refs: runnerRefs,
          reportError,
          setActiveTurnId,
          setRunning,
          startStream: async () =>
            subscribe(
              {
                conversationId,
                turnId: backgroundTurn.turnId,
              },
              { signal: controller.signal },
            ),
        });
        return true;
      } catch (value) {
        if (
          mountedRef.current &&
          resumeTokenRef.current === token &&
          loadEpochRef.current === targetEpoch
        ) {
          reportError(value);
        }
        return false;
      } finally {
        if (resumeTokenRef.current === token) {
          resumeEpochRef.current = null;
        }
      }
    },
    [dispatch, reportError, runnerRefs, store, transport],
  );

  useEffect(() => {
    if (autoRefreshStatus) {
      void refreshStatus();
      void refreshCatalog();
    }
  }, [autoRefreshStatus, refreshCatalog, refreshStatus]);

  const didAutoResumeRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadEpochRef.current += 1;
      loadActiveRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (
      didAutoResumeRef.current ||
      !initialConversationId ||
      transport.capabilities.backgroundTurns !== true
    ) {
      return;
    }
    didAutoResumeRef.current = true;
    if (!abortRef.current && !loadActiveRef.current) {
      void resumeBackgroundTurn(initialConversationId, loadEpochRef.current);
    }
  }, [
    initialConversationId,
    resumeBackgroundTurn,
    transport.capabilities.backgroundTurns,
  ]);

  useEffect(() => {
    if (
      transport.capabilities.backgroundTurns !== true ||
      typeof window === "undefined"
    ) {
      return;
    }
    const handleOnline = () => {
      const conversationId = conversationIdRef.current;
      if (!conversationId || abortRef.current || loadActiveRef.current) return;
      void resumeBackgroundTurn(conversationId, loadEpochRef.current);
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [resumeBackgroundTurn, transport.capabilities.backgroundTurns]);

  useEffect(() => {
    if (initialConversationId) {
      void resumeBackgroundTurn(initialConversationId);
    }
  }, [initialConversationId, resumeBackgroundTurn]);

  const sendMessage = useCallback(
    async (
      rawMessage: string,
      images: readonly CodexImageInput[] = [],
      selectedSkills: readonly CodexSkillInput[] = [],
    ) => {
      const message = rawMessage.trim();
      if (!message && images.length === 0 && selectedSkills.length === 0) {
        return true;
      }
      if (abortRef.current) {
        throw new Error("codex_turn_already_running");
      }
      if (loadActiveRef.current) {
        throw new CodexTransportError(
          "codex_turn_start_while_loading",
          "Cannot start a turn while a thread is loading",
        );
      }

      const controller = new AbortController();
      const conversationId =
        conversationIdRef.current ??
        (createConversationId ?? createThreadId ?? createDefaultId)();
      conversationIdRef.current = conversationId;
      const threadId = store.getState().threadId ?? initialThreadId;
      abortRef.current = controller;
      setRunning(true);
      setActiveTurnId(null);
      activeTurnIdRef.current = null;
      setError(null);
      dispatch({ kind: "clearTransportError" });

      const request = {
        conversationId,
        threadId,
        message,
        ...(images.length ? { images } : {}),
        ...(selectedSkills.length ? { skills: selectedSkills } : {}),
      };

      return runTurnStream({
        controller,
        dispatch,
        fallbackThreadId: threadId,
        getState: store.getState,
        refs: runnerRefs,
        reportError,
        setActiveTurnId,
        setRunning,
        startStream: async () => {
          if (
            transport.capabilities.backgroundTurns === true &&
            transport.startBackgroundTurn &&
            transport.subscribeBackgroundTurn
          ) {
            const backgroundTurn = await transport.startBackgroundTurn(
              request,
              { signal: controller.signal },
            );
            backgroundTurnIdRef.current = backgroundTurn.turnId;
            return transport.subscribeBackgroundTurn(
              { conversationId, turnId: backgroundTurn.turnId },
              { signal: controller.signal },
            );
          }
          return transport.startTurn(request, { signal: controller.signal });
        },
      });
    },
    [
      createConversationId,
      createThreadId,
      dispatch,
      initialThreadId,
      reportError,
      runnerRefs,
      store,
      transport,
    ],
  );

  const steerTurn = useCallback(
    async (
      rawMessage: string,
      images: readonly CodexImageInput[] = [],
      selectedSkills: readonly CodexSkillInput[] = [],
    ) => {
      const message = rawMessage.trim();
      if (!message && images.length === 0 && selectedSkills.length === 0) {
        return true;
      }
      if (
        transport.capabilities.steer !== true ||
        typeof transport.steerTurn !== "function"
      ) {
        return false;
      }
      const currentState = store.getState();
      const threadId = currentState.threadId;
      const expectedTurnId =
        activeTurnIdRef.current ?? findRunningTurnId(currentState);
      if (!abortRef.current || !threadId || !expectedTurnId) {
        return false;
      }

      const input: CodexUserInput[] = [];
      if (message) {
        input.push({ type: "text", text: message, text_elements: [] });
      }
      for (const skill of selectedSkills) {
        input.push({
          type: "skill",
          name: skill.name,
          path: skill.path,
        });
      }
      for (const image of images) {
        input.push({
          type: "image",
          url: image.url,
          ...(image.detail ? { detail: image.detail } : {}),
        });
      }

      setError(null);
      try {
        await transport.steerTurn(
          { threadId, expectedTurnId, input },
          { signal: abortRef.current.signal },
        );
        return true;
      } catch (value) {
        reportError(value);
        return false;
      }
    },
    [reportError, store, transport],
  );

  const detachActiveStream = useCallback(() => {
    const controller = abortRef.current;
    if (!controller) return;
    abortRef.current = null;
    backgroundTurnIdRef.current = null;
    activeTurnIdRef.current = null;
    controller.abort();
    if (mountedRef.current) {
      setActiveTurnId(null);
      setRunning(false);
    }
  }, []);

  const stop = useCallback(async () => {
    const controller = abortRef.current;
    if (!controller) return;
    const currentState = store.getState();
    const threadId = currentState.threadId;
    const turnId = activeTurnIdRef.current ?? findRunningTurnId(currentState);
    const backgroundTurnId = backgroundTurnIdRef.current;
    const conversationId = conversationIdRef.current;
    abortRef.current = null;
    controller.abort();
    backgroundTurnIdRef.current = null;
    activeTurnIdRef.current = null;
    setActiveTurnId(null);
    setRunning(false);
    if (turnId) {
      dispatch({
        kind: "turnInterrupted",
        threadId,
        turnId,
        interruptedAt: Date.now(),
      });
    }
    if (
      backgroundTurnId &&
      conversationId &&
      transport.capabilities.backgroundTurns === true &&
      transport.interruptBackgroundTurn
    ) {
      void transport
        .interruptBackgroundTurn({ conversationId, turnId: backgroundTurnId })
        .catch((value) => {
          if (!mountedRef.current) return;
          const nextError = reportError(value);
          dispatch({
            kind: "transportError",
            threadId,
            turnId,
            code: readErrorCode(nextError),
            message: nextError.message,
            occurredAt: Date.now(),
          });
        });
    } else if (transport.capabilities.interrupt && threadId && turnId) {
      void Promise.resolve()
        .then(() => transport.interruptTurn({ threadId, turnId }))
        .catch((value) => {
          if (!mountedRef.current) return;
          const nextError = reportError(value);
          dispatch({
            kind: "transportError",
            threadId,
            turnId,
            code: readErrorCode(nextError),
            message: nextError.message,
            occurredAt: Date.now(),
          });
        });
    }
  }, [dispatch, reportError, store, transport]);

  const loadThread = useCallback(
    async (thread: string | CodexThreadReference) => {
      if (abortRef.current) {
        if (
          transport.capabilities.backgroundTurns === true &&
          backgroundTurnIdRef.current !== null
        ) {
          detachActiveStream();
        } else {
          reportError(
            new CodexTransportError(
              "codex_thread_load_while_running",
              "Cannot load a thread while a turn is running",
            ),
          );
          return false;
        }
      }
      const reference =
        typeof thread === "string"
          ? { conversationId: thread, threadId: thread }
          : thread;
      const epoch = loadEpochRef.current + 1;
      loadEpochRef.current = epoch;
      loadActiveRef.current = true;
      setThreadLoading(true);
      setError(null);
      try {
        const events = await transport.loadThread({
          threadId: reference.threadId,
          conversationId: reference.conversationId,
        });
        if (!mountedRef.current || loadEpochRef.current !== epoch) return false;
        conversationIdRef.current = reference.conversationId;
        dispatch({ kind: "resetThread", threadId: reference.threadId });
        for (const event of events) dispatch(event);
        await resumeBackgroundTurn(reference.conversationId, epoch);
        return true;
      } catch (value) {
        if (mountedRef.current && loadEpochRef.current === epoch) {
          reportError(value);
        }
        return false;
      } finally {
        if (mountedRef.current && loadEpochRef.current === epoch) {
          loadActiveRef.current = false;
          setThreadLoading(false);
        }
      }
    },
    [
      detachActiveStream,
      dispatch,
      reportError,
      resumeBackgroundTurn,
      transport,
    ],
  );

  const resetThread = useCallback(
    (thread: CodexThreadReference | null = null) => {
      if (loadActiveRef.current) return false;
      if (abortRef.current) {
        if (
          transport.capabilities.backgroundTurns === true &&
          backgroundTurnIdRef.current !== null
        ) {
          detachActiveStream();
        } else {
          return false;
        }
      }
      loadEpochRef.current += 1;
      conversationIdRef.current = thread?.conversationId ?? null;
      dispatch({ kind: "resetThread", threadId: thread?.threadId ?? null });
      setError(null);
      return true;
    },
    [detachActiveStream, dispatch, transport.capabilities.backgroundTurns],
  );

  const respondToApproval = useCallback(
    async (requestId: string | number, decision: CodexApprovalDecision) => {
      setError(null);
      try {
        const approval = store.getState().approvalsById[String(requestId)];
        if (!approval || approval.status !== "pending") {
          throw new CodexTransportError(
            "codex_approval_not_found",
            "Approval request is no longer pending",
          );
        }
        if (
          !approval.availableDecisions.some((entry) =>
            approvalDecisionEquals(entry, decision),
          )
        ) {
          throw new CodexTransportError(
            "codex_approval_decision_unavailable",
            "Approval decision was not offered by the server",
          );
        }
        await transport.respondToApproval({
          requestId,
          method: approval.method,
          decision,
        });
        dispatch({
          kind: "approvalResolved",
          requestId,
          decision,
          resolvedAt: Date.now(),
        });
        return true;
      } catch (value) {
        reportError(value);
        return false;
      }
    },
    [dispatch, reportError, store, transport],
  );

  const respondToServerRequest = useCallback(
    async (requestId: string | number, result: CodexJsonValue) => {
      setError(null);
      try {
        const request = store.getState().serverRequestsById[String(requestId)];
        if (!request || request.status !== "pending") {
          throw new CodexTransportError(
            "codex_server_request_not_found",
            "Server request is no longer pending",
          );
        }
        await transport.respondToServerRequest({
          requestId,
          method: request.method,
          result,
        });
        dispatch({
          kind: "serverRequestResponded",
          requestId,
          resolvedAt: Date.now(),
        });
        return true;
      } catch (value) {
        reportError(value);
        return false;
      }
    },
    [dispatch, reportError, store, transport],
  );

  useEffect(() => {
    const tools = dynamicToolsRef.current;
    if (!tools) return;
    for (const request of Object.values(state.serverRequestsById)) {
      if (request.status !== "pending" || request.method !== "item/tool/call") {
        continue;
      }
      const toolName =
        typeof request.params.tool === "string" ? request.params.tool : null;
      if (!toolName || !Object.hasOwn(tools, toolName)) continue;
      const handler = tools[toolName];
      if (typeof handler !== "function") continue;
      const requestKey = String(request.requestId);
      if (handledDynamicToolIdsRef.current.has(requestKey)) continue;
      handledDynamicToolIdsRef.current.add(requestKey);

      const epoch = loadEpochRef.current;
      const args = request.params.arguments ?? null;
      const callId =
        typeof request.params.callId === "string"
          ? request.params.callId
          : requestKey;
      const context: CodexDynamicToolContext = {
        callId,
        tool: toolName,
        threadId: request.threadId ?? state.threadId ?? "",
        turnId: request.turnId ?? "",
      };

      void Promise.resolve()
        .then(() => handler(args, context))
        .then((result) => {
          if (!mountedRef.current || loadEpochRef.current !== epoch) return;
          return respondToServerRequest(request.requestId, {
            contentItems: result.contentItems,
            success: result.success,
          });
        })
        .catch((value) => {
          if (!mountedRef.current || loadEpochRef.current !== epoch) return;
          const nextError = reportError(value);
          return respondToServerRequest(request.requestId, {
            contentItems: [{ type: "inputText", text: nextError.message }],
            success: false,
          });
        });
    }
  }, [
    reportError,
    respondToServerRequest,
    state.serverRequestsById,
    state.threadId,
  ]);

  const actions = useMemo<CodexThreadActions>(
    () => ({
      runtimeStatus,
      statusLoading,
      threadLoading,
      running,
      activeTurnId,
      error,
      transport,
      capabilities: transport.capabilities,
      models,
      skills,
      refreshStatus,
      refreshCatalog,
      sendMessage,
      steerTurn,
      stop,
      loadThread,
      resetThread,
      respondToApproval,
      respondToServerRequest,
    }),
    [
      activeTurnId,
      error,
      loadThread,
      models,
      refreshCatalog,
      refreshStatus,
      resetThread,
      respondToApproval,
      respondToServerRequest,
      running,
      runtimeStatus,
      sendMessage,
      skills,
      statusLoading,
      steerTurn,
      stop,
      threadLoading,
      transport,
    ],
  );

  return (
    <CodexThreadActionsContext.Provider value={actions}>
      <CodexThreadStateContext.Provider value={state}>
        {children}
      </CodexThreadStateContext.Provider>
    </CodexThreadActionsContext.Provider>
  );
}

export function useCodexThreadState() {
  const state = useContext(CodexThreadStateContext);
  if (!state) {
    throw new Error(
      "useCodexThreadState must be used inside CodexThreadProvider",
    );
  }
  return state;
}

export function useCodexThreadActions() {
  const actions = useContext(CodexThreadActionsContext);
  if (!actions) {
    throw new Error(
      "useCodexThreadActions must be used inside CodexThreadProvider",
    );
  }
  return actions;
}

export function useOptionalCodexThreadActions() {
  return useContext(CodexThreadActionsContext);
}

export function useCodexThread(): CodexThreadController {
  const state = useCodexThreadState();
  const actions = useCodexThreadActions();
  return useMemo(() => ({ ...actions, state }), [actions, state]);
}

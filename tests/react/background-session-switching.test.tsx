// @vitest-environment happy-dom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CodexAppServerEnvelope } from "../../src/core/index.js";
import {
  CodexSessionProvider,
  CodexSessionSwitcher,
  CodexThreadProvider,
  useCodexSessions,
  useCodexThread,
} from "../../src/react/index.js";
import type {
  CodexSession,
  CodexSessionTransport,
  CodexTransport,
} from "../../src/transport/index.js";

afterEach(cleanup);

function makeEnvelope(
  method: string,
  params: CodexAppServerEnvelope["params"],
  sequence: number,
  streamId = "bg-stream",
): CodexAppServerEnvelope {
  return {
    kind: "notification",
    method,
    params,
    streamId,
    sequence,
    receivedAt: Date.now(),
    raw: { method, params },
  };
}

function createDeferredStream() {
  let resolveNext:
    | ((result: IteratorResult<CodexAppServerEnvelope>) => void)
    | null = null;
  let closed = false;
  let aborted = false;
  const queue: CodexAppServerEnvelope[] = [];

  const push = (event: CodexAppServerEnvelope) => {
    if (closed) return;
    if (resolveNext) {
      const resolve = resolveNext;
      resolveNext = null;
      resolve({ value: event, done: false });
    } else {
      queue.push(event);
    }
  };

  const finish = () => {
    closed = true;
    if (resolveNext) {
      const resolve = resolveNext;
      resolveNext = null;
      resolve({ value: undefined, done: true });
    }
  };

  const makeIterable = (
    signal?: AbortSignal,
  ): AsyncIterable<CodexAppServerEnvelope> => ({
    [Symbol.asyncIterator]() {
      const onAbort = () => {
        aborted = true;
        finish();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      return {
        next() {
          if (queue.length > 0) {
            const value = queue.shift() as CodexAppServerEnvelope;
            return Promise.resolve({ value, done: false });
          }
          if (closed) {
            return Promise.resolve({ value: undefined, done: true });
          }
          return new Promise((resolve) => {
            resolveNext = resolve;
          });
        },
      };
    },
  });

  return {
    push,
    finish,
    makeIterable,
    wasAborted: () => aborted,
  };
}

describe("Background turn multi-session switching and auto-reconnect", () => {
  it("allows switching sessions while a background turn is running without interrupting it, and resumes when switching back", async () => {
    const streamA1 = createDeferredStream();
    const streamA2 = createDeferredStream();
    let subscribeCountA = 0;
    const interruptBackgroundTurn = vi.fn().mockResolvedValue(undefined);

    const sessions: CodexSession[] = [
      {
        id: "sess-a",
        threadId: "thread-a",
        title: "Session A",
        preview: "",
        archived: false,
        createdAt: 1,
        updatedAt: 20,
        raw: {},
      },
      {
        id: "sess-b",
        threadId: "thread-b",
        title: "Session B",
        preview: "",
        archived: false,
        createdAt: 1,
        updatedAt: 10,
        raw: {},
      },
    ];

    const sessionTransport: CodexSessionTransport = {
      listSessions: vi.fn().mockResolvedValue({ sessions }),
      createSession: vi.fn(),
      renameSession: vi.fn(),
      archiveSession: vi.fn(),
      unarchiveSession: vi.fn(),
      deleteSession: vi.fn(),
    };

    const transport: CodexTransport = {
      capabilities: {
        interrupt: true,
        loadThread: true,
        approvals: false,
        serverRequests: false,
        backgroundTurns: true,
      },
      getStatus: vi.fn().mockResolvedValue({
        state: "ready",
        runtimeReady: true,
        turnsEnabled: true,
        toolsEnabled: true,
        errorCode: null,
        raw: {},
      }),
      startTurn: vi.fn(),
      startBackgroundTurn: vi.fn().mockResolvedValue({
        turnId: "bg-turn-a",
        status: "running",
        lastSequence: 0,
      }),
      findActiveBackgroundTurn: vi
        .fn()
        .mockImplementation(async ({ conversationId }) => {
          if (conversationId === "sess-a" && subscribeCountA > 0) {
            return { turnId: "bg-turn-a", status: "running", lastSequence: 1 };
          }
          return null;
        }),
      subscribeBackgroundTurn: vi
        .fn()
        .mockImplementation(async ({ conversationId }, options) => {
          if (conversationId === "sess-a") {
            subscribeCountA += 1;
            return (subscribeCountA === 1 ? streamA1 : streamA2).makeIterable(
              options?.signal,
            );
          }
          return createDeferredStream().makeIterable(options?.signal);
        }),
      interruptBackgroundTurn,
      interruptTurn: vi.fn(),
      loadThread: vi.fn().mockResolvedValue([]),
      respondToApproval: vi.fn(),
      respondToServerRequest: vi.fn(),
    };

    let threadApi: ReturnType<typeof useCodexThread> | null = null;
    let sessionApi: ReturnType<typeof useCodexSessions> | null = null;

    function Harness() {
      threadApi = useCodexThread();
      sessionApi = useCodexSessions();
      return (
        <div>
          <span data-testid="active-session">
            {sessionApi.activeSession?.id ?? "none"}
          </span>
          <span data-testid="running">{String(threadApi.running)}</span>
          <CodexSessionSwitcher />
        </div>
      );
    }

    render(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <CodexSessionProvider transport={sessionTransport}>
          <Harness />
        </CodexSessionProvider>
      </CodexThreadProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("active-session").textContent).toBe("sess-a"),
    );

    // Start a long-running background turn in Session A
    await act(async () => {
      void threadApi?.sendMessage("Long task in A");
    });

    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("true"),
    );

    // Switch to Session B while Session A is still running in the background
    let switchedToB = false;
    await act(async () => {
      switchedToB = (await sessionApi?.switchSession("sess-b")) ?? false;
    });

    expect(switchedToB).toBe(true);
    expect(interruptBackgroundTurn).not.toHaveBeenCalled();
    expect(streamA1.wasAborted()).toBe(true);
    await waitFor(() =>
      expect(screen.getByTestId("active-session").textContent).toBe("sess-b"),
    );
    expect(screen.getByTestId("running").textContent).toBe("false");

    // Switch back to Session A -> automatically resumes the running background turn
    let switchedBackToA = false;
    await act(async () => {
      switchedBackToA = (await sessionApi?.switchSession("sess-a")) ?? false;
    });

    expect(switchedBackToA).toBe(true);
    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("true"),
    );
    expect(subscribeCountA).toBe(2);

    // Finish the resumed stream cleanly
    await act(async () => {
      streamA2.push(
        makeEnvelope(
          "turn/completed",
          {
            threadId: "thread-a",
            turn: {
              id: "bg-turn-a",
              status: "completed",
              items: [],
              error: null,
            },
          },
          2,
        ),
      );
      streamA2.finish();
    });

    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("false"),
    );
  });

  it("auto-resumes an active background turn on initial mount and on browser online recovery", async () => {
    const streamMount = createDeferredStream();
    const streamReconnect = createDeferredStream();
    let subCalls = 0;

    const findActiveBackgroundTurn = vi.fn().mockResolvedValue({
      turnId: "bg-turn-1",
      status: "running",
      lastSequence: 0,
    });

    const transport: CodexTransport = {
      capabilities: {
        interrupt: true,
        loadThread: true,
        approvals: false,
        serverRequests: false,
        backgroundTurns: true,
      },
      getStatus: vi.fn().mockResolvedValue({
        state: "ready",
        runtimeReady: true,
        turnsEnabled: true,
        toolsEnabled: true,
        errorCode: null,
        raw: {},
      }),
      startTurn: vi.fn(),
      startBackgroundTurn: vi.fn(),
      findActiveBackgroundTurn,
      subscribeBackgroundTurn: vi
        .fn()
        .mockImplementation(async (_req, options) => {
          subCalls += 1;
          return (subCalls === 1 ? streamMount : streamReconnect).makeIterable(
            options?.signal,
          );
        }),
      interruptBackgroundTurn: vi.fn(),
      interruptTurn: vi.fn(),
      loadThread: vi.fn().mockResolvedValue([]),
      respondToApproval: vi.fn(),
      respondToServerRequest: vi.fn(),
    };

    function StatusView() {
      const { running } = useCodexThread();
      return <span data-testid="running">{String(running)}</span>;
    }

    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        initialConversationId="conv-refresh"
        transport={transport}
      >
        <StatusView />
      </CodexThreadProvider>,
    );

    // 1. Initial mount auto-resumes
    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("true"),
    );
    expect(findActiveBackgroundTurn).toHaveBeenCalledWith({
      conversationId: "conv-refresh",
    });

    // Simulate stream dropping
    await act(async () => {
      streamMount.finish();
    });
    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("false"),
    );

    // 2. Browser comes back online -> auto-reconnects
    await act(async () => {
      fireEvent(window, new Event("online"));
    });

    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("true"),
    );
    expect(subCalls).toBe(2);

    await act(async () => {
      streamReconnect.finish();
    });
  });

  it("scopes afterSequence strictly to the same background turnId and never leaks history stream sequence", async () => {
    const stream1 = createDeferredStream();
    const stream2 = createDeferredStream();
    let subCalls = 0;

    const subscribeBackgroundTurn = vi
      .fn()
      .mockImplementation(async (_req, options) => {
        subCalls += 1;
        return (subCalls === 1 ? stream1 : stream2).makeIterable(
          options?.signal,
        );
      });

    const transport: CodexTransport = {
      capabilities: {
        interrupt: true,
        loadThread: true,
        approvals: false,
        serverRequests: false,
        backgroundTurns: true,
      },
      getStatus: vi.fn().mockResolvedValue({
        state: "ready",
        runtimeReady: true,
        turnsEnabled: true,
        toolsEnabled: true,
        errorCode: null,
        raw: {},
      }),
      startTurn: vi.fn(),
      startBackgroundTurn: vi.fn(),
      findActiveBackgroundTurn: vi.fn().mockResolvedValue({
        turnId: "bg-turn-fresh",
        status: "running",
        lastSequence: 0,
      }),
      subscribeBackgroundTurn,
      interruptBackgroundTurn: vi.fn(),
      interruptTurn: vi.fn(),
      loadThread: vi.fn().mockResolvedValue([
        makeEnvelope(
          "turn/completed",
          {
            threadId: "thread-hist",
            turn: {
              id: "old-turn",
              status: "completed",
              items: [],
              error: null,
            },
          },
          100,
          "history-stream-1",
        ),
      ]),
      respondToApproval: vi.fn(),
      respondToServerRequest: vi.fn(),
    };

    let threadApi: ReturnType<typeof useCodexThread> | null = null;
    function Harness() {
      threadApi = useCodexThread();
      return <span data-testid="running">{String(threadApi.running)}</span>;
    }

    render(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <Harness />
      </CodexThreadProvider>,
    );

    await act(async () => {
      await threadApi?.loadThread({
        conversationId: "conv-hist",
        threadId: "thread-hist",
      });
    });

    // First resume of bg-turn-fresh must NOT inherit history stream's sequence=100
    await waitFor(() =>
      expect(subscribeBackgroundTurn).toHaveBeenCalledTimes(1),
    );
    expect(subscribeBackgroundTurn.mock.calls[0]?.[0]).toEqual({
      conversationId: "conv-hist",
      turnId: "bg-turn-fresh",
    });

    // Consume sequence 3 on bg-turn-fresh, then drop and reconnect via online
    await act(async () => {
      stream1.push(
        makeEnvelope(
          "turn/started",
          {
            threadId: "thread-hist",
            turn: {
              id: "bg-turn-fresh",
              status: "inProgress",
              items: [],
              error: null,
            },
          },
          3,
          "bg-stream-fresh",
        ),
      );
      stream1.finish();
    });

    await waitFor(() =>
      expect(screen.getByTestId("running").textContent).toBe("false"),
    );

    await act(async () => {
      fireEvent(window, new Event("online"));
    });

    await waitFor(() =>
      expect(subscribeBackgroundTurn).toHaveBeenCalledTimes(2),
    );
    expect(subscribeBackgroundTurn.mock.calls[1]?.[0]).toEqual({
      conversationId: "conv-hist",
      turnId: "bg-turn-fresh",
      afterSequence: 3,
    });

    await act(async () => {
      stream2.finish();
    });
  });
});

// @vitest-environment happy-dom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as core from "../../src/core/index.js";
import {
  CodexAgentMessage,
  CodexChat,
  CodexRunStatus,
  CodexSessionProvider,
  CodexSessionSwitcher,
  CodexThreadProvider,
  CodexThreadView,
  useCodexSessions,
  useCodexThreadActions,
  zhCNCodexLabels,
} from "../../src/react/index.js";
import {
  type CodexSession,
  type CodexSessionTransport,
  type CodexTransport,
  CodexTransportError,
} from "../../src/transport/index.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function envelope(
  sequence: number,
  method: string,
  params: core.CodexAppServerEnvelope["params"],
): core.CodexAppServerEnvelope {
  return {
    kind: "notification",
    method,
    params,
    raw: {},
    sequence,
    receivedAt: sequence,
  };
}

function createTransport(
  startTurn: CodexTransport["startTurn"],
  overrides: Partial<CodexTransport> = {},
): CodexTransport {
  return {
    capabilities: {
      interrupt: false,
      loadThread: false,
      approvals: false,
      serverRequests: false,
    },
    getStatus: vi.fn().mockResolvedValue({
      state: "ready",
      runtimeReady: true,
      turnsEnabled: true,
      toolsEnabled: true,
      errorCode: null,
      raw: {},
    }),
    startTurn,
    interruptTurn: vi.fn(),
    loadThread: vi.fn().mockResolvedValue([]),
    respondToApproval: vi.fn().mockResolvedValue(undefined),
    respondToServerRequest: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("Phase 2 React refactor & 0.179.0 interactions", () => {
  it("invokes reduceCodexEvent strictly once per streamed event", async () => {
    const spy = vi.spyOn(core, "reduceCodexEvent");
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {
      yield envelope(1, "turn/started", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 10 },
      });
      yield envelope(2, "item/completed", {
        threadId: "thread-1",
        turnId: "turn-1",
        item: {
          type: "agentMessage",
          id: "msg-1",
          text: "single pass",
          phase: "final_answer",
          memoryCitation: null,
        },
      });
      yield envelope(3, "turn/completed", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "completed", items: [], durationMs: 50 },
      });
    });

    const user = userEvent.setup();
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        createConversationId={() => "conv-1"}
        transport={createTransport(startTurn)}
      >
        <CodexChat />
      </CodexThreadProvider>,
    );

    spy.mockClear();
    await user.type(
      screen.getByRole("textbox", { name: "Message Codex" }),
      "ping{Enter}",
    );
    expect(await screen.findByText("single pass")).toBeTruthy();

    // 1 clearTransportError + 3 streamed events = 4 total calls (no double reduce)
    expect(spy).toHaveBeenCalledTimes(4);
  });

  it("does not re-render useCodexThreadActions consumers on streaming state tokens", async () => {
    let actionRenderCount = 0;
    function ActionsOnlyProbe() {
      actionRenderCount += 1;
      const actions = useCodexThreadActions();
      return (
        <button
          onClick={() => void actions.sendMessage("stream")}
          type="button"
        >
          Trigger
        </button>
      );
    }

    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {
      yield envelope(1, "turn/started", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 1 },
      });
      yield envelope(2, "item/agentMessage/delta", {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "msg-1",
        delta: "a",
      });
      yield envelope(3, "item/agentMessage/delta", {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "msg-1",
        delta: "b",
      });
      yield envelope(4, "item/agentMessage/delta", {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "msg-1",
        delta: "c",
      });
      yield envelope(5, "turn/completed", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "completed", items: [], durationMs: 10 },
      });
    });

    const user = userEvent.setup();
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        createConversationId={() => "conv-1"}
        transport={createTransport(startTurn)}
      >
        <ActionsOnlyProbe />
        <CodexChat />
      </CodexThreadProvider>,
    );

    const beforeClick = actionRenderCount;
    await user.click(screen.getByRole("button", { name: "Trigger" }));
    expect(await screen.findByText("abc")).toBeTruthy();

    // Only running/activeTurnId transitions trigger action renders, not the 3 delta tokens
    expect(actionRenderCount - beforeClick).toBeLessThanOrEqual(4);
  });

  it("ticks CodexRunStatus internally when now is omitted and respects controlled now", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(10_000));

    const turn = core.createCodexTurnState("turn-1");
    turn.startedAt = 8_000;
    turn.status = "inProgress";

    const { rerender } = render(<CodexRunStatus turn={turn} />);
    expect(screen.getByText("Worked for 2s")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(screen.getByText("Worked for 5s")).toBeTruthy();

    // Controlled `now` overrides internal timer and does not advance with fake timers
    rerender(<CodexRunStatus now={9_000} turn={turn} />);
    expect(screen.getByText("Worked for 1s")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByText("Worked for 1s")).toBeTruthy();
  });

  it("preserves concurrent session mutations during async archiveSession and deleteSession", async () => {
    const s1: CodexSession = {
      id: "s1",
      threadId: "t1",
      title: "Session 1",
      preview: "",
      createdAt: 1,
      updatedAt: 3,
      archived: false,
      raw: {},
    };
    const s2: CodexSession = {
      id: "s2",
      threadId: "t2",
      title: "Session 2",
      preview: "",
      createdAt: 1,
      updatedAt: 2,
      archived: false,
      raw: {},
    };
    const s3: CodexSession = {
      id: "s3",
      threadId: "t3",
      title: "Session 3",
      preview: "",
      createdAt: 1,
      updatedAt: 1,
      archived: false,
      raw: {},
    };

    const archiveGate = deferred<void>();
    const deleteGate = deferred<void>();
    const sessionTransport: CodexSessionTransport = {
      listSessions: vi.fn().mockResolvedValue({
        sessions: [s1, s2, s3],
        nextCursor: null,
      }),
      createSession: vi.fn(),
      renameSession: vi.fn().mockResolvedValue({
        ...s2,
        title: "Session 2 Renamed",
        updatedAt: 4,
      }),
      archiveSession: vi.fn(() => archiveGate.promise),
      unarchiveSession: vi.fn(),
      deleteSession: vi.fn(() => deleteGate.promise),
    };

    let controllerRef!: ReturnType<typeof useCodexSessions>;
    function SessionProbe() {
      const ctrl = useCodexSessions();
      controllerRef = ctrl;
      return (
        <ul>
          {ctrl.sessions.map((entry) => (
            <li key={entry.id}>
              {entry.id}:{entry.title}:{entry.archived ? "archived" : "active"}
            </li>
          ))}
        </ul>
      );
    }

    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport(async function* () {}, {
          capabilities: {
            approvals: false,
            interrupt: false,
            loadThread: true,
            serverRequests: false,
          },
        })}
      >
        <CodexSessionProvider autoCreate={false} transport={sessionTransport}>
          <SessionProbe />
        </CodexSessionProvider>
      </CodexThreadProvider>,
    );

    expect(await screen.findByText("s1:Session 1:active")).toBeTruthy();

    // Start archive(s1) and delete(s3) while rename(s2) completes before them
    const archivePromise = controllerRef.archiveSession("s1");
    const deletePromise = controllerRef.deleteSession("s3");
    await act(async () => {
      await controllerRef.renameSession("s2", "Session 2 Renamed");
    });

    await act(async () => {
      archiveGate.resolve();
      await archivePromise;
    });
    await act(async () => {
      deleteGate.resolve();
      await deletePromise;
    });

    expect(screen.getByText("s2:Session 2 Renamed:active")).toBeTruthy();
    expect(screen.getByText("s1:Session 1:archived")).toBeTruthy();
    expect(screen.queryByText(/s3:/)).toBeNull();
  });

  it("does not overwrite new user draft when a prior failed message resolves", async () => {
    const turnFail = deferred<void>();
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {
      yield envelope(1, "turn/started", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 1 },
      });
      await turnFail.promise;
      throw new CodexTransportError("boom", "stream failed");
    });
    const steerTurn = vi.fn().mockResolvedValue(undefined);
    const transport = createTransport(startTurn, {
      capabilities: {
        approvals: false,
        interrupt: false,
        loadThread: false,
        serverRequests: false,
        steer: true,
      },
      steerTurn,
    });

    const user = userEvent.setup();
    render(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <CodexChat />
      </CodexThreadProvider>,
    );

    const composer = screen.getByRole("textbox", {
      name: "Message Codex",
    }) as HTMLTextAreaElement;
    await user.type(composer, "first draft{Enter}");
    await waitFor(() => expect(startTurn).toHaveBeenCalledTimes(1));

    // User begins typing a new draft while the first turn is still running
    await user.type(composer, "new draft");
    expect(composer.value).toBe("new draft");

    // First turn now fails; it must NOT overwrite "new draft" with "first draft"
    await act(async () => {
      turnFail.resolve();
    });
    expect(await screen.findByText("stream failed")).toBeTruthy();
    expect(composer.value).toBe("new draft");
  });

  it("allows steering an in-progress turn while keeping Stop available", async () => {
    const releaseTurn = deferred<void>();
    const steerTurn = vi.fn().mockResolvedValue(undefined);
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {
      yield envelope(1, "turn/started", {
        threadId: "thread-steer",
        turn: {
          id: "turn-steer-1",
          status: "inProgress",
          items: [],
          startedAt: 1,
        },
      });
      await releaseTurn.promise;
      yield envelope(2, "turn/completed", {
        threadId: "thread-steer",
        turn: {
          id: "turn-steer-1",
          status: "completed",
          items: [],
          durationMs: 100,
        },
      });
    });

    const transport = createTransport(startTurn, {
      capabilities: {
        approvals: false,
        interrupt: true,
        loadThread: false,
        serverRequests: false,
        steer: true,
      },
      steerTurn,
    });

    const user = userEvent.setup();
    render(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <CodexChat />
      </CodexThreadProvider>,
    );

    const composer = screen.getByRole("textbox", {
      name: "Message Codex",
    }) as HTMLTextAreaElement;
    await user.type(composer, "start task{Enter}");

    // Stop button appears, yet composer stays enabled for steering
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
    expect(composer.disabled).toBe(false);

    await user.type(composer, "focus on tests{Enter}");
    await waitFor(() => expect(steerTurn).toHaveBeenCalledTimes(1));
    expect(steerTurn).toHaveBeenCalledWith(
      {
        threadId: "thread-steer",
        expectedTurnId: "turn-steer-1",
        input: [{ type: "text", text: "focus on tests", text_elements: [] }],
      },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    await act(async () => releaseTurn.resolve());
  });

  it("renders built-in item/tool/requestUserInput card and submits structured answers", async () => {
    const respondToServerRequest = vi.fn().mockResolvedValue(undefined);
    const transport = createTransport(async function* () {}, {
      capabilities: {
        approvals: false,
        interrupt: false,
        loadThread: false,
        serverRequests: true,
      },
      respondToServerRequest,
    });

    const initialState = core.reduceCodexEvent(core.createCodexThreadState(), {
      kind: "serverRequest",
      requestId: "req-input-1",
      sequence: 1,
      receivedAt: 1,
      method: "item/tool/requestUserInput",
      params: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "item-1",
        questions: [
          {
            id: "env",
            header: "Environment",
            question: "Which environment should I target?",
            isOther: false,
            isSecret: false,
            options: [
              { label: "Staging", description: "Safe pre-prod cluster" },
              { label: "Production", description: "Live cluster" },
            ],
          },
          {
            id: "note",
            header: "Note",
            question: "Any extra note?",
            isOther: true,
            isSecret: false,
            options: null,
          },
        ],
      },
      raw: {},
    });

    const user = userEvent.setup();
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        initialState={initialState}
        transport={transport}
      >
        <CodexChat />
      </CodexThreadProvider>,
    );

    expect(screen.getByText("Which environment should I target?")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Staging/ }));
    await user.type(
      screen.getByRole("textbox", { name: "Any extra note?" }),
      "canary only",
    );
    await user.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() =>
      expect(respondToServerRequest).toHaveBeenCalledTimes(1),
    );
    expect(respondToServerRequest).toHaveBeenCalledWith({
      requestId: "req-input-1",
      method: "item/tool/requestUserInput",
      result: {
        answers: {
          env: { answers: ["Staging"] },
          note: { answers: ["canary only"] },
        },
      },
    });
  });

  it("auto-executes registered dynamicTools for item/tool/call once and delegates unregistered tools", async () => {
    const respondToServerRequest = vi.fn().mockResolvedValue(undefined);
    const lookupHandler = vi.fn().mockResolvedValue({
      contentItems: [{ type: "inputText", text: "Customer VIP" }],
      success: true,
    });
    const transport = createTransport(async function* () {}, {
      capabilities: {
        approvals: false,
        interrupt: false,
        loadThread: false,
        serverRequests: true,
      },
      respondToServerRequest,
    });

    let initialState = core.reduceCodexEvent(core.createCodexThreadState(), {
      kind: "serverRequest",
      requestId: "tool-call-1",
      sequence: 1,
      receivedAt: 1,
      method: "item/tool/call",
      params: {
        callId: "call-1",
        tool: "lookupCustomer",
        arguments: { id: 42 },
        threadId: "thread-1",
        turnId: "turn-1",
      },
      raw: {},
    });
    initialState = core.reduceCodexEvent(initialState, {
      kind: "serverRequest",
      requestId: "tool-call-2",
      sequence: 2,
      receivedAt: 2,
      method: "item/tool/call",
      params: {
        callId: "call-2",
        tool: "unregisteredTool",
        arguments: {},
        threadId: "thread-1",
        turnId: "turn-1",
      },
      raw: {},
    });

    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        dynamicTools={{ lookupCustomer: lookupHandler }}
        initialState={initialState}
        transport={transport}
      >
        <CodexChat
          renderServerRequest={(req) => (
            <div data-testid="fallback-request">
              Manual: {String(req.params.tool)}
            </div>
          )}
        />
      </CodexThreadProvider>,
    );

    await waitFor(() => expect(lookupHandler).toHaveBeenCalledTimes(1));
    expect(lookupHandler).toHaveBeenCalledWith(
      { id: 42 },
      {
        callId: "call-1",
        tool: "lookupCustomer",
        threadId: "thread-1",
        turnId: "turn-1",
      },
    );
    await waitFor(() =>
      expect(respondToServerRequest).toHaveBeenCalledTimes(1),
    );
    expect(respondToServerRequest).toHaveBeenCalledWith({
      requestId: "tool-call-1",
      method: "item/tool/call",
      result: {
        contentItems: [{ type: "inputText", text: "Customer VIP" }],
        success: true,
      },
    });

    // Unregistered tool remains pending for renderServerRequest
    expect(screen.getByTestId("fallback-request").textContent).toContain(
      "Manual: unregisteredTool",
    );
  });

  it("renders agentMessage.questions and triggers sendMessage when clicked", async () => {
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {});
    const initialState = core.replayCodexEvents(
      [
        envelope(1, "turn/started", {
          threadId: "thread-1",
          turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 1 },
        }),
        envelope(2, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "agentMessage",
            id: "answer-q",
            text: "Would you like to continue?",
            phase: "final_answer",
            memoryCitation: null,
            questions: [
              {
                title: "Choose next step",
                options: ["Run SQL report", "Export CSV"],
              },
            ],
          },
        }),
        envelope(3, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            items: [],
            durationMs: 10,
          },
        }),
      ],
      core.createCodexThreadState(),
    );

    const user = userEvent.setup();
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        createConversationId={() => "conv-q"}
        initialState={initialState}
        transport={createTransport(startTurn)}
      >
        <CodexChat />
      </CodexThreadProvider>,
    );

    expect(screen.getByText("Choose next step")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Run SQL report" }));

    await waitFor(() => expect(startTurn).toHaveBeenCalledTimes(1));
    expect(startTurn.mock.calls[0]?.[0].message).toBe("Run SQL report");
  });

  it("renders zhCNCodexLabels preset and 0.179.0 functionCallOutput items", () => {
    const state = core.replayCodexEvents(
      [
        envelope(1, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "functionCallOutput",
            id: "fco-1",
            name: "fetchMetrics",
            namespace: "analytics",
            output: [{ type: "input_text", text: "revenue=1200" }],
          },
        }),
      ],
      core.createCodexThreadState(),
    );

    render(<CodexThreadView labels={zhCNCodexLabels.ui} state={state} />);
    expect(screen.getByText("Output from fetchMetrics")).toBeTruthy();
    expect(screen.getByText("analytics")).toBeTruthy();
    expect(screen.getByText("revenue=1200")).toBeTruthy();
    expect(zhCNCodexLabels.session.newSession).toBe("新建会话");
    expect(zhCNCodexLabels.ui.cancel).toBe("取消");
    expect(zhCNCodexLabels.session.cancel).toBe("取消");

    // Standalone CodexAgentMessage with questions also works without provider
    const turn = core.createCodexTurnState("t-standalone");
    const onSelect = vi.fn();
    render(
      <CodexAgentMessage
        itemState={{
          id: "a1",
          lifecycle: "completed",
          firstSeenSequence: 1,
          lastSeenSequence: 1,
          startedAtMs: 1,
          completedAtMs: 2,
          progress: [],
          raw: {},
          item: {
            type: "agentMessage",
            id: "a1",
            text: "Next?",
            phase: "final_answer",
            memoryCitation: null,
            questions: [{ title: "Confirm", options: null }],
          },
        }}
        onSelectQuestion={onSelect}
        turn={turn}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onSelect).toHaveBeenCalledWith("Confirm");
  });

  it("updates SessionRow rename input when external session title changes", async () => {
    const session: CodexSession = {
      id: "s1",
      threadId: "t1",
      title: "Initial Title",
      preview: "",
      createdAt: 1,
      updatedAt: 2,
      archived: false,
      raw: {},
    };
    const renameSession = vi.fn().mockResolvedValue({
      ...session,
      title: "Updated External Title",
      updatedAt: 3,
    });
    const sessionTransport: CodexSessionTransport = {
      listSessions: vi
        .fn()
        .mockResolvedValue({ sessions: [session], nextCursor: null }),
      createSession: vi.fn(),
      renameSession,
      archiveSession: vi.fn(),
      unarchiveSession: vi.fn(),
      deleteSession: vi.fn(),
    };

    let ctrl!: ReturnType<typeof useCodexSessions>;
    function Capture() {
      ctrl = useCodexSessions();
      return null;
    }

    const user = userEvent.setup();
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport(async function* () {}, {
          capabilities: {
            approvals: false,
            interrupt: false,
            loadThread: true,
            serverRequests: false,
          },
        })}
      >
        <CodexSessionProvider autoCreate={false} transport={sessionTransport}>
          <Capture />
          <CodexSessionSwitcher />
        </CodexSessionProvider>
      </CodexThreadProvider>,
    );

    expect(await screen.findByText("Initial Title")).toBeTruthy();

    // Open drawer, trigger external rename via controller, then open Rename input
    await user.click(screen.getByRole("button", { name: /Initial Title/ }));
    await act(async () => {
      await ctrl.renameSession("s1", "Updated External Title");
    });

    await user.click(
      screen.getByRole("button", {
        name: "More actions: Updated External Title",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Rename" }));

    const input = screen.getByRole("textbox", {
      name: "Rename",
    }) as HTMLInputElement;
    expect(input.value).toBe("Updated External Title");
  });
});

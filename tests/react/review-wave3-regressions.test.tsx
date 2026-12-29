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
import {
  type CodexAppServerEnvelope,
  createCodexThreadState,
  reduceCodexEvent,
} from "../../src/core/index.js";
import { findApprovalItem } from "../../src/react/components/approval/approval-format.js";
import {
  CodexApprovals,
  CodexComposer,
  CodexFloatingWidget,
  CodexSessionProvider,
  CodexThreadProvider,
  CodexThreadView,
  CodexTurn,
  CodexUiConfigProvider,
  formatMessageTimestamp,
  isRenderableImageSource,
  useCodexSessions,
  useCodexThread,
} from "../../src/react/index.js";
import type {
  CodexSession,
  CodexSessionTransport,
  CodexTransport,
} from "../../src/transport/index.js";

afterEach(() => {
  cleanup();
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
  params: CodexAppServerEnvelope["params"],
  kind: CodexAppServerEnvelope["kind"] = "notification",
  requestId?: string | number,
): CodexAppServerEnvelope {
  if (kind === "serverRequest") {
    return {
      kind,
      method,
      params,
      raw: {},
      requestId: requestId ?? `req-${sequence}`,
      sequence,
      receivedAt: sequence,
    };
  }
  return {
    kind,
    method,
    params,
    raw: {},
    sequence,
    receivedAt: sequence,
  };
}

function createTransport(
  overrides: Partial<CodexTransport> = {},
): CodexTransport {
  return {
    capabilities: {
      interrupt: true,
      loadThread: true,
      approvals: true,
      serverRequests: true,
      imageInput: true,
      skills: true,
    },
    getStatus: vi.fn().mockResolvedValue({
      state: "ready",
      runtimeReady: true,
      turnsEnabled: true,
      toolsEnabled: true,
      errorCode: null,
      raw: {},
    }),
    listSkills: vi.fn().mockResolvedValue([
      {
        name: "deploy",
        path: "/skills/deploy/SKILL.md",
        description: "Deploy service",
        enabled: true,
      },
      {
        name: "review",
        path: "/skills/review/SKILL.md",
        description: "Review PR",
        enabled: true,
      },
    ]),
    startTurn: vi.fn<CodexTransport["startTurn"]>(async function* () {}),
    interruptTurn: vi.fn().mockResolvedValue(undefined),
    loadThread: vi.fn().mockResolvedValue([]),
    respondToApproval: vi.fn().mockResolvedValue(undefined),
    respondToServerRequest: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("Batch 3 React regressions", () => {
  it("ignores Enter when Safari reports IME keyCode 229 even if isComposing is false", async () => {
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {});
    const user = userEvent.setup();

    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport({ startTurn })}
      >
        <CodexComposer />
      </CodexThreadProvider>,
    );

    const textarea = screen.getByLabelText("Message Codex");
    await user.type(textarea, "你好");
    fireEvent.keyDown(textarea, {
      key: "Enter",
      keyCode: 229,
      isComposing: false,
    });

    expect(startTurn).not.toHaveBeenCalled();
  });

  it("does not trigger skills menu for $100 or /usr/bin, but triggers for $deploy", async () => {
    const user = userEvent.setup();
    render(
      <CodexThreadProvider autoRefreshStatus transport={createTransport()}>
        <CodexComposer />
      </CodexThreadProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Select skills" }),
      ).toBeTruthy();
    });

    const textarea = screen.getByLabelText("Message Codex");
    await user.type(textarea, "Cost is $100");
    expect(screen.queryByRole("listbox")).toBeNull();

    await user.clear(textarea);
    await user.type(textarea, "Check /usr/bin");
    expect(screen.queryByRole("listbox")).toBeNull();

    await user.clear(textarea);
    await user.type(textarea, "Run $dep");
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByRole("option")).toBeTruthy();
  });

  it("does not swallow paste when image input is disabled and validates unsupported/oversized images", async () => {
    const disabledTransport = createTransport({
      capabilities: {
        interrupt: true,
        loadThread: true,
        approvals: true,
        serverRequests: true,
        imageInput: false,
      },
    });
    const first = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={disabledTransport}
      >
        <CodexComposer />
      </CodexThreadProvider>,
    );
    const disabledTextarea = first.getByLabelText("Message Codex");
    const pngFile = new File(["img"], "shot.png", { type: "image/png" });
    const pasteEvent = new Event("paste", {
      bubbles: true,
      cancelable: true,
    }) as Event & { clipboardData: { files: File[] } };
    Object.defineProperty(pasteEvent, "clipboardData", {
      value: { files: [pngFile] },
    });
    fireEvent(disabledTextarea, pasteEvent);
    expect(pasteEvent.defaultPrevented).toBe(false);
    first.unmount();

    const enabled = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexComposer maxImageBytes={10} />
      </CodexThreadProvider>,
    );
    const input = enabled.container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;

    const svgFile = new File(["<svg/>"], "bad.svg", { type: "image/svg+xml" });
    fireEvent.change(input, { target: { files: [svgFile] } });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("bad.svg");
    });

    const largePng = new File(["01234567890123456789"], "big.png", {
      type: "image/png",
    });
    fireEvent.change(input, { target: { files: [largePng] } });
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("big.png");
    });
  });

  it("resets drag overlay when composer becomes disabled", () => {
    const transport = createTransport();
    const { container, rerender } = render(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <CodexComposer disabled={false} />
      </CodexThreadProvider>,
    );

    const form = container.querySelector("form") as HTMLFormElement;
    fireEvent.dragEnter(form, {
      dataTransfer: { types: ["Files"], files: [] },
    });
    expect(container.querySelector(".codex-ui-drop-overlay")).toBeTruthy();

    rerender(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <CodexComposer disabled />
      </CodexThreadProvider>,
    );
    expect(container.querySelector(".codex-ui-drop-overlay")).toBeNull();
  });

  it('guards approval lookup against prototype keys like "toString"', () => {
    const state = reduceCodexEvent(
      createCodexThreadState("thread-1"),
      envelope(
        1,
        "item/commandExecution/requestApproval",
        {
          threadId: "thread-1",
          turnId: "toString",
          itemId: "toString",
          command: "echo hi",
        },
        "serverRequest",
        "req-proto",
      ),
    );
    const approval = state.approvalsById["req-proto"];
    expect(approval).toBeDefined();
    if (!approval) return;
    expect(findApprovalItem(state, approval)).toBeUndefined();

    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        initialState={state}
        transport={createTransport()}
      >
        <CodexApprovals />
      </CodexThreadProvider>,
    );
    expect(screen.getByText("echo hi")).toBeTruthy();
  });

  it("blocks javascript: and data:image/svg+xml image sources in presentation and CodexUserMessage", () => {
    expect(isRenderableImageSource("javascript:alert(1)")).toBe(false);
    expect(
      isRenderableImageSource("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="),
    ).toBe(false);
    expect(isRenderableImageSource("data:image/png;base64,iVBORw0KGgo=")).toBe(
      true,
    );

    const state = reduceCodexEvent(
      createCodexThreadState("thread-1"),
      envelope(1, "item/completed", {
        threadId: "thread-1",
        turnId: "turn-1",
        item: {
          type: "userMessage",
          id: "u-1",
          clientId: null,
          content: [
            { type: "image", url: "javascript:alert(1)" },
            {
              type: "image",
              url: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
            },
            { type: "image", url: "https://example.com/safe.png" },
          ],
        },
      }),
    );

    const { container } = render(<CodexThreadView state={state} />);
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute("src")).toBe("https://example.com/safe.png");
    expect(screen.getAllByText("[Image]")).toHaveLength(2);
  });

  it("returns null from formatMessageTimestamp for out-of-range Date timestamps like 1e16", () => {
    expect(formatMessageTimestamp(1e16)).toBeNull();
  });

  it("keeps CodexTurn process panel collapsed when user closes it during streaming", () => {
    let state = createCodexThreadState("thread-1");
    state = reduceCodexEvent(
      state,
      envelope(1, "turn/started", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 100 },
      }),
    );
    state = reduceCodexEvent(
      state,
      envelope(2, "item/started", {
        threadId: "thread-1",
        turnId: "turn-1",
        item: {
          type: "reasoning",
          id: "r-1",
          summary: ["Thinking"],
          content: [],
        },
      }),
    );

    const turn1 = state.turnsById["turn-1"];
    expect(turn1).toBeDefined();
    if (!turn1) return;

    const { container, rerender } = render(<CodexTurn turn={turn1} />);
    const details = container.querySelector(
      "details.codex-ui-process",
    ) as HTMLDetailsElement;
    // Scheme A: collapsed by default while inProgress
    expect(details.open).toBe(false);

    // User manually opens process panel
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);

    // Streaming chunk arrives while turn is still inProgress — user toggle state is preserved
    const nextState = reduceCodexEvent(
      state,
      envelope(3, "item/agentMessage/delta", {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "m-1",
        delta: "Streaming chunk...",
      }),
    );
    const nextTurn1 = nextState.turnsById["turn-1"];
    expect(nextTurn1).toBeDefined();
    if (!nextTurn1) return;
    rerender(<CodexTurn turn={nextTurn1} />);
    expect(
      (
        container.querySelector(
          "details.codex-ui-process",
        ) as HTMLDetailsElement
      ).open,
    ).toBe(true);
  });

  it("does not trigger extra listSessions refresh when switching away from a running background session", async () => {
    const streamGate = deferred<void>();
    const sessions: CodexSession[] = [
      {
        id: "sess-1",
        threadId: "thread-1",
        title: "Session 1",
        preview: "",
        archived: false,
        createdAt: 1,
        updatedAt: 2,
        raw: {},
      },
      {
        id: "sess-2",
        threadId: "thread-2",
        title: "Session 2",
        preview: "",
        archived: false,
        createdAt: 1,
        updatedAt: 1,
        raw: {},
      },
    ];
    const listSessions = vi.fn().mockResolvedValue({ sessions });
    const sessionTransport: CodexSessionTransport = {
      listSessions,
      createSession: vi.fn().mockResolvedValue(sessions[0]),
      renameSession: vi.fn().mockResolvedValue(sessions[0]),
      archiveSession: vi.fn().mockResolvedValue(undefined),
      unarchiveSession: vi.fn().mockResolvedValue(sessions[0]),
      deleteSession: vi.fn().mockResolvedValue(undefined),
    };
    const transport = createTransport({
      capabilities: {
        interrupt: true,
        loadThread: true,
        approvals: true,
        serverRequests: true,
        backgroundTurns: true,
      },
      startBackgroundTurn: vi
        .fn()
        .mockResolvedValue({ conversationId: "sess-1", turnId: "bg-1" }),
      subscribeBackgroundTurn: vi.fn(async function* () {
        yield envelope(1, "turn/started", {
          threadId: "thread-1",
          turn: { id: "bg-1", status: "inProgress", items: [], startedAt: 10 },
        });
        await streamGate.promise;
      }),
      findActiveBackgroundTurn: vi.fn().mockResolvedValue(null),
      loadThread: vi.fn().mockResolvedValue([]),
    });

    let threadApi!: ReturnType<typeof useCodexThread>;
    let sessionApi!: ReturnType<typeof useCodexSessions>;
    function Harness() {
      threadApi = useCodexThread();
      sessionApi = useCodexSessions();
      return null;
    }

    render(
      <CodexThreadProvider autoRefreshStatus={false} transport={transport}>
        <CodexSessionProvider autoLoad transport={sessionTransport}>
          <Harness />
        </CodexSessionProvider>
      </CodexThreadProvider>,
    );

    await waitFor(() => {
      expect(sessionApi.activeSession?.id).toBe("sess-1");
    });
    expect(listSessions).toHaveBeenCalledTimes(1);

    await act(async () => {
      void threadApi.sendMessage("run in background");
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(threadApi.running).toBe(true);
    });

    await act(async () => {
      await sessionApi.switchSession("sess-2");
    });

    await waitFor(() => {
      expect(sessionApi.activeSession?.id).toBe("sess-2");
      expect(threadApi.running).toBe(false);
    });
    expect(listSessions).toHaveBeenCalledTimes(1);

    streamGate.resolve();
  });

  it("does not reuse stale initialThreadId after resetThread and avoids status refetch when onError changes", async () => {
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {});
    const transport = createTransport({ startTurn });
    let threadApi!: ReturnType<typeof useCodexThread>;
    function Harness() {
      threadApi = useCodexThread();
      return null;
    }

    const { rerender } = render(
      <CodexThreadProvider
        autoRefreshStatus
        initialThreadId="old-thread"
        onError={() => {}}
        transport={transport}
      >
        <Harness />
      </CodexThreadProvider>,
    );

    await waitFor(() => {
      expect(transport.getStatus).toHaveBeenCalledTimes(1);
    });

    rerender(
      <CodexThreadProvider
        autoRefreshStatus
        initialThreadId="old-thread"
        onError={() => {}}
        transport={transport}
      >
        <Harness />
      </CodexThreadProvider>,
    );
    expect(transport.getStatus).toHaveBeenCalledTimes(1);

    act(() => {
      expect(threadApi.resetThread()).toBe(true);
    });
    await act(async () => {
      await threadApi.sendMessage("fresh start");
    });
    expect(startTurn).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: null }),
      expect.anything(),
    );
  });

  it("preserves outer CodexUiConfigProvider labels when CodexFloatingWidget sets locale zh-CN and hides new session button when showSessionSwitcher is false", () => {
    const sessions: CodexSession[] = [
      {
        id: "sess-1",
        threadId: "thread-1",
        title: "S1",
        preview: "",
        archived: false,
        createdAt: 1,
        updatedAt: 2,
        raw: {},
      },
    ];
    const sessionTransport: CodexSessionTransport = {
      listSessions: vi.fn().mockResolvedValue({ sessions }),
      createSession: vi.fn().mockResolvedValue(sessions[0]),
      renameSession: vi.fn().mockResolvedValue(sessions[0]),
      archiveSession: vi.fn().mockResolvedValue(undefined),
      unarchiveSession: vi.fn().mockResolvedValue(sessions[0]),
      deleteSession: vi.fn().mockResolvedValue(undefined),
    };

    render(
      <CodexUiConfigProvider labels={{ emptyTitle: "宿主自定义标题" }}>
        <CodexThreadProvider
          autoRefreshStatus={false}
          transport={createTransport()}
        >
          <CodexSessionProvider
            autoCreate={false}
            autoLoad={false}
            transport={sessionTransport}
          >
            <CodexFloatingWidget
              defaultOpen
              locale="zh-CN"
              showSessionSwitcher={false}
            />
          </CodexSessionProvider>
        </CodexThreadProvider>
      </CodexUiConfigProvider>,
    );

    expect(screen.getByText("宿主自定义标题")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "新建会话" })).toBeNull();
  });
});

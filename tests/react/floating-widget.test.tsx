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
import {
  CodexFloatingWidget,
  CodexSessionProvider,
  CodexThreadProvider,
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
    },
    getStatus: vi.fn().mockResolvedValue({
      state: "ready",
      runtimeReady: true,
      turnsEnabled: true,
      toolsEnabled: true,
      errorCode: null,
      raw: {},
    }),
    startTurn: vi.fn<CodexTransport["startTurn"]>(async function* () {}),
    interruptTurn: vi.fn().mockResolvedValue(undefined),
    loadThread: vi.fn().mockResolvedValue([]),
    respondToApproval: vi.fn().mockResolvedValue(undefined),
    respondToServerRequest: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function createSessionTransport(
  sessions: CodexSession[],
): CodexSessionTransport {
  return {
    listSessions: vi.fn().mockResolvedValue({ sessions }),
    createSession: vi.fn().mockResolvedValue(sessions[0]),
    renameSession: vi.fn().mockResolvedValue(sessions[0]),
    archiveSession: vi.fn().mockResolvedValue(undefined),
    unarchiveSession: vi.fn().mockResolvedValue(sessions[0]),
    deleteSession: vi.fn().mockResolvedValue(undefined),
  };
}

describe("CodexFloatingWidget", () => {
  it("starts collapsed by default and toggles open/close via launcher and close button", async () => {
    const user = userEvent.setup();
    const initialState = reduceCodexEvent(
      createCodexThreadState("thread-1"),
      envelope(1, "item/completed", {
        threadId: "thread-1",
        turnId: "turn-1",
        item: {
          type: "agentMessage",
          id: "msg-1",
          text: "Persisted history reply",
          phase: "final_answer",
          memoryCitation: null,
        },
      }),
    );

    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        initialState={initialState}
        transport={createTransport()}
      >
        <CodexFloatingWidget />
      </CodexThreadProvider>,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    const launcher = screen.getByRole("button", {
      name: "Open Codex Assistant",
    });
    expect(launcher.getAttribute("aria-expanded")).toBe("false");

    await user.click(launcher);
    const dialog = screen.getByRole("dialog", { name: "Codex Assistant" });
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Persisted history reply")).toBeTruthy();

    // Close via header close button
    const closeButtons = screen.getAllByRole("button", {
      name: "Close Codex Assistant",
    });
    const closeButton = closeButtons[0];
    expect(closeButton).toBeDefined();
    if (!closeButton) return;
    await user.click(closeButton);
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen via launcher — history is immediately restored from outer CodexThreadProvider
    await user.click(
      screen.getByRole("button", { name: "Open Codex Assistant" }),
    );
    expect(screen.getByText("Persisted history reply")).toBeTruthy();
  });

  it("displays running pulse indicator and deduplicated pending approval + user input badge count", async () => {
    const gate = deferred<void>();
    const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {
      yield envelope(1, "turn/started", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 10 },
      });
      yield envelope(
        2,
        "item/commandExecution/requestApproval",
        {
          threadId: "thread-1",
          turnId: "turn-1",
          itemId: "cmd-1",
          command: "ls -la",
        },
        "serverRequest",
        "req-approval-1",
      );
      yield envelope(
        3,
        "item/tool/requestUserInput",
        {
          threadId: "thread-1",
          turnId: "turn-1",
          questions: [{ id: "q1", question: "Pick env", options: [] }],
        },
        "serverRequest",
        "req-input-1",
      );
      await gate.promise;
      yield envelope(4, "turn/completed", {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "completed", items: [], durationMs: 40 },
      });
    });

    const user = userEvent.setup();
    const { container } = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport({ startTurn })}
      >
        <CodexFloatingWidget defaultOpen />
      </CodexThreadProvider>,
    );

    const textarea = screen.getByLabelText("Message Codex");
    await user.type(textarea, "run check{enter}");

    await waitFor(() => {
      const badge = container.querySelector(".codex-ui-widget-badge");
      expect(badge?.textContent).toBe("2");
      expect(container.querySelector(".codex-ui-widget-pulse")).toBeTruthy();
      expect(
        container.querySelector(".codex-ui-widget-status-dot"),
      ).toBeTruthy();
    });

    await act(async () => {
      gate.resolve();
      await Promise.resolve();
    });
  });

  it("switches between popover and drawer modes", async () => {
    const user = userEvent.setup();
    const onModeChange = vi.fn();
    const { container } = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexFloatingWidget defaultOpen onModeChange={onModeChange} />
      </CodexThreadProvider>,
    );

    const root = container.querySelector(".codex-ui-widget");
    expect(root?.getAttribute("data-mode")).toBe("popover");

    await user.click(
      screen.getByRole("button", { name: "Expand to side drawer" }),
    );
    expect(root?.getAttribute("data-mode")).toBe("drawer");
    expect(onModeChange).toHaveBeenCalledWith("drawer");

    await user.click(
      screen.getByRole("button", { name: "Collapse to floating popover" }),
    );
    expect(root?.getAttribute("data-mode")).toBe("popover");
    expect(onModeChange).toHaveBeenCalledWith("popover");
  });

  it("closes on Escape key unless IME is composing", () => {
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexFloatingWidget defaultOpen />
      </CodexThreadProvider>,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();

    // Composing Escape should be ignored
    const composingEvent = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
    });
    Object.defineProperty(composingEvent, "isComposing", { value: true });
    act(() => {
      document.dispatchEvent(composingEvent);
    });
    expect(screen.getByRole("dialog")).toBeTruthy();

    // Normal Escape closes the widget
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it('applies zh-CN labels automatically when locale="zh-CN" and allows local overrides', () => {
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexFloatingWidget
          chatProps={{
            composer: { labels: { composerPlaceholder: "自定义输入提示" } },
          }}
          defaultOpen
          locale="zh-CN"
        />
      </CodexThreadProvider>,
    );

    expect(screen.getByRole("dialog", { name: "Codex 助手" })).toBeTruthy();
    expect(screen.getByText("有什么我可以帮你的？")).toBeTruthy();
    expect(screen.getByPlaceholderText("自定义输入提示")).toBeTruthy();
    expect(screen.getByRole("button", { name: "切换为侧边抽屉" })).toBeTruthy();
  });

  it("auto-detects CodexSessionProvider to show session switcher and works safely without it", async () => {
    const sessions: CodexSession[] = [
      {
        id: "sess-1",
        threadId: "thread-1",
        title: "Customer inquiry",
        preview: "Hello",
        archived: false,
        createdAt: 1,
        updatedAt: 2,
        raw: {},
      },
    ];

    // 1. Without CodexSessionProvider: renders without error and without session trigger
    const first = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexFloatingWidget defaultOpen />
      </CodexThreadProvider>,
    );
    expect(
      first.container.querySelector(".codex-ui-session-switcher"),
    ).toBeNull();
    first.unmount();

    // 2. Inside CodexSessionProvider: renders icon variant CodexSessionSwitcher automatically
    const second = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexSessionProvider
          autoCreate={false}
          autoLoad={false}
          transport={createSessionTransport(sessions)}
        >
          <CodexFloatingWidget defaultOpen locale="zh-CN" />
        </CodexSessionProvider>
      </CodexThreadProvider>,
    );

    const switcherTrigger = second.getByRole("button", { name: "会话列表" });
    expect(switcherTrigger.className).toContain("is-icon");
  });

  it("supports custom renderLauncher with state info", async () => {
    const user = userEvent.setup();
    render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexFloatingWidget
          renderLauncher={({ open, pendingCount, running, toggle }) => (
            <button onClick={toggle} type="button">
              {`custom:${open}:${running}:${pendingCount}`}
            </button>
          )}
        />
      </CodexThreadProvider>,
    );

    const trigger = screen.getByRole("button", {
      name: "custom:false:false:0",
    });
    await user.click(trigger);
    expect(
      screen.getByRole("button", { name: "custom:true:false:0" }),
    ).toBeTruthy();
  });
});

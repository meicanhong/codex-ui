// @vitest-environment happy-dom

import {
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
  replayCodexEvents,
} from "../../src/core/index.js";
import {
  CodexChat,
  CodexComposer,
  CodexFloatingWidget,
  CodexSessionProvider,
  CodexThreadProvider,
  CodexThreadView,
  zhCNCodexLabels,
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

function event(
  sequence: number,
  method: string,
  params: CodexAppServerEnvelope["params"],
): CodexAppServerEnvelope {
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
  overrides: Partial<CodexTransport> = {},
): CodexTransport {
  return {
    capabilities: {
      interrupt: true,
      loadThread: true,
      approvals: true,
      serverRequests: true,
      imageInput: true,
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

describe("Codex UI redesign", () => {
  it("hides token usage by default and renders it when showTokenUsage is true", () => {
    const state = replayCodexEvents(
      [
        event(1, "turn/started", {
          threadId: "thread-1",
          turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 1 },
        }),
        event(2, "thread/tokenUsage/updated", {
          threadId: "thread-1",
          turnId: "turn-1",
          tokenUsage: {
            total: {
              totalTokens: 1234,
              inputTokens: 1000,
              cachedInputTokens: 0,
              outputTokens: 234,
              reasoningOutputTokens: 0,
            },
            last: {
              totalTokens: 1234,
              inputTokens: 1000,
              cachedInputTokens: 0,
              outputTokens: 234,
              reasoningOutputTokens: 0,
            },
            modelContextWindow: 128000,
          },
        }),
        event(3, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            durationMs: 2000,
            items: [
              {
                type: "agentMessage",
                id: "ans-1",
                text: "Done.",
                phase: "final_answer",
                memoryCitation: null,
              },
            ],
          },
        }),
      ],
      createCodexThreadState(),
    );

    const { rerender } = render(<CodexThreadView state={state} />);
    expect(screen.queryByText(/1,234 tokens/)).toBeNull();

    rerender(<CodexThreadView showTokenUsage state={state} />);
    expect(screen.getByText(/1,234 tokens/)).toBeTruthy();
  });

  it("renders reply footer with duration, step count, and working copy button", async () => {
    const state = replayCodexEvents(
      [
        event(1, "turn/started", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "inProgress",
            items: [],
            startedAt: 100,
          },
        }),
        event(2, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "mcpToolCall",
            id: "tool-1",
            server: "StarRocks",
            tool: "query",
            status: "completed",
            arguments: {},
            appContext: null,
            pluginId: null,
            result: null,
            error: null,
            durationMs: 120,
          },
        }),
        event(3, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "userMessage",
            id: "user-1",
            clientId: null,
            content: [{ type: "text", text: "Hello", text_elements: [] }],
            startedAtMs: new Date(2026, 11, 22, 14, 17).getTime(),
            completedAtMs: new Date(2026, 11, 22, 14, 17).getTime(),
          },
        }),
        event(4, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            startedAt: new Date(2026, 11, 22, 14, 17).getTime(),
            completedAt: new Date(2026, 11, 22, 14, 17).getTime() + 3000,
            durationMs: 3000,
            items: [
              {
                type: "agentMessage",
                id: "ans-1",
                text: "Final answer text",
                phase: "final_answer",
                memoryCitation: null,
              },
            ],
          },
        }),
      ],
      createCodexThreadState(),
    );

    const user = userEvent.setup();
    const writeText = vi
      .spyOn(globalThis.navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    const { container } = render(<CodexThreadView state={state} />);

    // Timeline step and per-step duration
    expect(container.querySelector(".codex-ui-timeline-step")).toBeTruthy();
    expect(screen.getByText("120ms")).toBeTruthy();

    // User message shows timestamp below bubble
    const userTime = container.querySelector(".codex-ui-user-timestamp");
    expect(userTime?.textContent).toBe("2026-12-22 14:17");

    // Reply footer shows timestamp and duration
    const footer = container.querySelector(".codex-ui-turn-footer");
    expect(footer?.textContent).toContain("2026-12-22 14:17");
    expect(footer?.textContent).toContain("3s");

    // Copy button copies final reply text and toggles copied state
    const copyBtn = screen.getByRole("button", { name: "Copy reply" });
    await user.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith("Final answer text");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("promotes generated images to final answer and opens/closes lightbox with Escape", async () => {
    const state = replayCodexEvents(
      [
        event(1, "turn/started", {
          threadId: "thread-1",
          turn: { id: "turn-1", status: "inProgress", items: [], startedAt: 1 },
        }),
        event(2, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "imageGeneration",
            id: "img-1",
            status: "completed",
            revisedPrompt: "Minimal chart",
            result: "https://example.test/chart.png",
          },
        }),
        event(3, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            durationMs: 1500,
            items: [
              {
                type: "agentMessage",
                id: "ans-1",
                text: "Here is your chart.",
                phase: "final_answer",
                memoryCitation: null,
              },
            ],
          },
        }),
      ],
      createCodexThreadState(),
    );

    const user = userEvent.setup();
    const { container } = render(<CodexThreadView state={state} />);

    const finalAnswer = container.querySelector(".codex-ui-final-answer");
    const trigger = finalAnswer?.querySelector(
      ".codex-ui-image-trigger",
    ) as HTMLButtonElement | null;
    expect(trigger).toBeTruthy();

    await user.click(trigger as HTMLButtonElement);
    const lightbox = screen.getByRole("dialog", { name: "Minimal chart" });
    expect(lightbox).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Minimal chart" })).toBeNull();
  });

  it("supports drag and drop image upload in CodexComposer", async () => {
    const { container } = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexComposer />
      </CodexThreadProvider>,
    );

    const form = container.querySelector("form") as HTMLFormElement;
    const file = new File(["fake-png"], "diagram.png", { type: "image/png" });
    const dataTransfer = {
      files: [file],
      types: ["Files"],
      dropEffect: "copy",
    };

    fireEvent.dragEnter(form, { dataTransfer });
    expect(screen.getByText("Drop images to attach")).toBeTruthy();

    fireEvent.drop(form, { dataTransfer });
    await waitFor(() => {
      expect(screen.getByAltText("diagram.png")).toBeTruthy();
    });
  });

  it("renders quick new-session button in CodexFloatingWidget header and sets data-theme", async () => {
    const user = userEvent.setup();
    const session: CodexSession = {
      id: "sess-1",
      threadId: "thread-1",
      title: "Session 1",
      preview: "",
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      raw: {},
    };
    const createSession = vi.fn().mockResolvedValue({
      ...session,
      id: "sess-2",
      threadId: "thread-2",
      title: "Session 2",
    });
    const sessionTransport: CodexSessionTransport = {
      listSessions: vi.fn().mockResolvedValue({ sessions: [session] }),
      createSession,
      renameSession: vi.fn().mockResolvedValue(session),
      archiveSession: vi.fn().mockResolvedValue(undefined),
      unarchiveSession: vi.fn().mockResolvedValue(session),
      deleteSession: vi.fn().mockResolvedValue(undefined),
    };

    const { container } = render(
      <CodexThreadProvider
        autoRefreshStatus={false}
        transport={createTransport()}
      >
        <CodexSessionProvider
          autoCreate={false}
          autoLoad={false}
          transport={sessionTransport}
        >
          <CodexFloatingWidget defaultOpen locale="zh-CN" theme="dark" />
        </CodexSessionProvider>
      </CodexThreadProvider>,
    );

    const root = container.querySelector(".codex-ui-widget");
    expect(root?.getAttribute("data-theme")).toBe("dark");

    const newSessionBtn = screen.getByRole("button", { name: "新建会话" });
    await user.click(newSessionBtn);
    await waitFor(() => {
      expect(createSession).toHaveBeenCalledTimes(1);
    });
  });

  it("renders Chinese tool action labels when zhCNCodexLabels is supplied", () => {
    const state = replayCodexEvents(
      [
        event(1, "turn/started", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "inProgress",
            items: [],
            startedAt: 100,
          },
        }),
        event(2, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "commandExecution",
            id: "cmd-1",
            command: "git status",
            cwd: "/workspace",
            processId: null,
            source: "agent",
            status: "completed",
            commandActions: [],
            aggregatedOutput: "clean",
            exitCode: 0,
            durationMs: 42,
          },
        }),
        event(3, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            startedAt: 100,
            completedAt: 1200,
            durationMs: 1100,
            items: [
              {
                type: "agentMessage",
                id: "ans-1",
                text: "已完成检查。",
                phase: "final_answer",
                memoryCitation: null,
              },
            ],
          },
        }),
      ],
      createCodexThreadState(),
    );

    render(<CodexThreadView labels={zhCNCodexLabels.ui} state={state} />);
    expect(screen.getByText("已执行命令")).toBeTruthy();
    expect(screen.queryByText("Ran a command")).toBeNull();
  });

  it("renders two-tier CodexComposer layout with input above dock toolbar", async () => {
    const transport = createTransport({
      capabilities: {
        interrupt: true,
        loadThread: true,
        approvals: true,
        serverRequests: true,
        imageInput: true,
        skills: true,
      },
      listSkills: vi.fn().mockResolvedValue([
        {
          name: "starrocks",
          description: "Analyze StarRocks query profiles",
          path: "/skills/starrocks/SKILL.md",
          enabled: true,
        },
      ]),
    });

    const { container } = render(
      <CodexThreadProvider transport={transport}>
        <CodexComposer />
      </CodexThreadProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Select skills" }),
      ).toBeTruthy();
    });

    const input = container.querySelector("textarea.codex-ui-composer-input");
    const dock = container.querySelector(".codex-ui-composer-dock");
    const dockLeft = dock?.querySelector(".codex-ui-composer-dock-left");
    const dockRight = dock?.querySelector(".codex-ui-composer-dock-right");

    expect(input).toBeTruthy();
    expect(dock).toBeTruthy();
    expect(dockLeft?.querySelector(".codex-ui-attach-image")).toBeTruthy();
    expect(dockLeft?.querySelector(".codex-ui-attach-skill")).toBeTruthy();
    expect(dockRight?.querySelector(".codex-ui-send")).toBeTruthy();
  });

  it("renders retry alongside copy on completed turns and resends original message, image, and skills", async () => {
    const startTurn = vi.fn(async function* () {
      yield event(10, "turn/completed", {
        threadId: "thread-1",
        turn: {
          id: "turn-2",
          status: "completed",
          items: [],
        },
      });
    });
    const transport = createTransport({ startTurn });
    const initialState = replayCodexEvents(
      [
        event(1, "turn/started", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "inProgress",
            items: [],
            startedAt: 1_735_000_000_000,
          },
        }),
        event(2, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "userMessage",
            id: "user-1",
            clientId: null,
            content: [
              {
                type: "text",
                text: "Analyze conversion drop",
                text_elements: [],
              },
              { type: "image", url: "https://example.test/funnel.png" },
              {
                type: "skill",
                name: "starrocks",
                path: "/skills/starrocks/SKILL.md",
              },
            ],
          },
        }),
        event(3, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            startedAt: 1_735_000_000_000,
            completedAt: 1_735_000_003_000,
            durationMs: 3000,
            items: [
              {
                type: "agentMessage",
                id: "ans-1",
                text: "Mobile checkout drop-off increased by 4.2%.",
                phase: "final_answer",
                memoryCitation: null,
              },
            ],
          },
        }),
      ],
      createCodexThreadState(),
    );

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

    const retryButton = screen.getByRole("button", { name: "Retry" });
    expect(screen.getByRole("button", { name: "Copy reply" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy message" })).toBeTruthy();

    await user.click(retryButton);
    await waitFor(() => {
      expect(startTurn).toHaveBeenCalledTimes(1);
    });
    expect(startTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Analyze conversion drop",
        images: [{ url: "https://example.test/funnel.png", detail: "auto" }],
        skills: [{ name: "starrocks", path: "/skills/starrocks/SKILL.md" }],
      }),
      expect.anything(),
    );
  });

  it("renders retry button on failed turns without a final answer and copies user messages", async () => {
    const state = replayCodexEvents(
      [
        event(1, "turn/started", {
          threadId: "thread-1",
          turn: {
            id: "turn-failed",
            status: "inProgress",
            items: [],
            startedAt: 1_735_000_000_000,
          },
        }),
        event(2, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-failed",
          item: {
            type: "userMessage",
            id: "user-failed",
            clientId: null,
            content: [
              {
                type: "text",
                text: "Retry this failed query",
                text_elements: [],
              },
            ],
          },
        }),
        event(3, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-failed",
            status: "failed",
            startedAt: 1_735_000_000_000,
            completedAt: 1_735_000_002_000,
            durationMs: 2000,
            error: { message: "Upstream timeout" },
            items: [],
          },
        }),
      ],
      createCodexThreadState(),
    );

    const onRetryTurn = vi.fn();
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(
      <CodexThreadView
        labels={zhCNCodexLabels.ui}
        onRetryTurn={onRetryTurn}
        state={state}
      />,
    );

    const copyUserBtn = screen.getByRole("button", { name: "复制消息" });
    await user.click(copyUserBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("Retry this failed query");
    });
    expect(screen.getByRole("button", { name: "已复制" })).toBeTruthy();

    const retryBtn = screen.getByRole("button", { name: "重试" });
    await user.click(retryBtn);
    expect(onRetryTurn).toHaveBeenCalledTimes(1);
    expect(onRetryTurn.mock.calls[0]?.[0]?.id).toBe("turn-failed");
  });
});

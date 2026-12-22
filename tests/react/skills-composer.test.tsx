// @vitest-environment happy-dom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CodexSkillOption } from "../../src/core/index.js";
import { CodexComposer, CodexThreadProvider } from "../../src/react/index.js";
import type { CodexTransport } from "../../src/transport/index.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_SKILLS: CodexSkillOption[] = [
  {
    name: "asr-debug",
    displayName: "ASR Debugger",
    shortDescription: "Inspect voice recognition transcripts",
    description: "Deep dive into ASR latency and diarization",
    path: "/skills/asr-debug/SKILL.md",
    enabled: true,
  },
  {
    name: "starrocks",
    displayName: "StarRocks Tuning",
    shortDescription: "Optimize SQL and materialized views",
    description: "Analyze StarRocks query profiles",
    path: "/skills/starrocks/SKILL.md",
    enabled: true,
  },
  {
    name: "git-audit",
    description: "Inspect repository commits and branches",
    path: "/skills/git-audit/SKILL.md",
    enabled: true,
  },
];

function createSkillsTransport(overrides: Partial<CodexTransport> = {}) {
  const startTurn = vi.fn<CodexTransport["startTurn"]>(async function* () {
    yield {
      kind: "notification",
      method: "turn/started",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "inProgress", items: [] },
      },
      sequence: 1,
      receivedAt: 1,
      raw: {},
    };
    yield {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", status: "completed", items: [] },
      },
      sequence: 2,
      receivedAt: 2,
      raw: {},
    };
  });

  const transport: CodexTransport = {
    capabilities: {
      interrupt: false,
      loadThread: false,
      approvals: false,
      serverRequests: false,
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
    listSkills: vi.fn().mockResolvedValue(SAMPLE_SKILLS),
    startTurn,
    interruptTurn: vi.fn(),
    loadThread: vi.fn().mockResolvedValue([]),
    respondToApproval: vi.fn().mockResolvedValue(undefined),
    respondToServerRequest: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };

  return { transport, startTurn };
}

describe("CodexComposer skills picker", () => {
  it("opens on / trigger, filters case-insensitively, selects via ArrowDown + Enter, clears trigger, and submits skills", async () => {
    const user = userEvent.setup();
    const { transport, startTurn } = createSkillsTransport();

    render(
      <CodexThreadProvider
        createConversationId={() => "conv-1"}
        transport={transport}
      >
        <CodexComposer />
      </CodexThreadProvider>,
    );

    const skillsButton = await screen.findByRole("button", {
      name: "Select skills",
    });
    expect(skillsButton).toBeTruthy();

    const textarea = screen.getByRole("textbox", { name: "Message Codex" });
    await user.type(textarea, "/");

    const menu = screen.getByRole("listbox", { name: "Skills" });
    expect(menu).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(3);

    await user.keyboard("{ArrowDown}{Enter}");

    // Trigger "/" should be cleared and the second skill (starrocks) attached as a pill.
    expect((textarea as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByRole("listbox", { name: "Skills" })).toBeNull();
    expect(screen.getByText("$starrocks")).toBeTruthy();

    // Typing a partial filter after text matches by name/displayName/description.
    await user.type(textarea, "check /ASR");
    expect(screen.getByRole("listbox", { name: "Skills" })).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByText("ASR Debugger")).toBeTruthy();

    await user.keyboard("{Enter}");
    expect((textarea as HTMLTextAreaElement).value).toBe("check ");
    expect(screen.getByText("$asr-debug")).toBeTruthy();

    await user.type(textarea, "logs{Enter}");

    await waitFor(() => {
      expect(startTurn).toHaveBeenCalledTimes(1);
    });
    expect(startTurn.mock.calls[0]?.[0]).toMatchObject({
      conversationId: "conv-1",
      message: "check logs",
      skills: [
        { name: "starrocks", path: "/skills/starrocks/SKILL.md" },
        { name: "asr-debug", path: "/skills/asr-debug/SKILL.md" },
      ],
    });
  });

  it("opens and closes via the toolbar button and Escape without bubbling to outer listeners", async () => {
    const user = userEvent.setup();
    const { transport } = createSkillsTransport();
    const outerKeyDown = vi.fn();
    window.addEventListener("keydown", outerKeyDown);

    try {
      render(
        <CodexThreadProvider
          createConversationId={() => "conv-2"}
          transport={transport}
        >
          <CodexComposer />
        </CodexThreadProvider>,
      );

      const skillsButton = await screen.findByRole("button", {
        name: "Select skills",
      });
      await user.click(skillsButton);

      expect(screen.getByRole("listbox", { name: "Skills" })).toBeTruthy();

      await user.keyboard("{Escape}");
      expect(screen.queryByRole("listbox", { name: "Skills" })).toBeNull();
      expect(outerKeyDown).not.toHaveBeenCalled();

      // Clicking the button again opens the menu and clicking an option attaches the skill.
      await user.click(skillsButton);
      await user.click(screen.getByRole("option", { name: /git-audit/i }));
      expect(screen.getByText("$git-audit")).toBeTruthy();

      // Removing the skill pill works.
      await user.click(
        screen.getByRole("button", { name: "Remove $git-audit" }),
      );
      expect(screen.queryByText("$git-audit")).toBeNull();
    } finally {
      window.removeEventListener("keydown", outerKeyDown);
    }
  });
});

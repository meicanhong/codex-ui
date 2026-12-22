import { describe, expect, it } from "vitest";
import { normalizeCodexThreadItem } from "../../src/core/index.js";
import { officialThreadItems } from "../fixtures/thread-items.js";

describe("normalizeCodexThreadItem", () => {
  it("accepts one official-shaped fixture for every ThreadItem branch", () => {
    const normalized = officialThreadItems.map((item) =>
      normalizeCodexThreadItem(item),
    );

    expect(normalized).toHaveLength(18);
    expect(normalized.every((item) => item && item.type !== "unknown")).toBe(
      true,
    );
    expect(normalized.map((item) => item?.type)).toEqual(
      officialThreadItems.map((item) => item.type),
    );
  });

  it("accepts every WebSearchAction variant", () => {
    const actions = [
      { type: "search", query: "Codex", queries: ["Codex", "App Server"] },
      { type: "openPage", url: "https://example.test" },
      {
        type: "findInPage",
        url: "https://example.test",
        pattern: "Codex",
      },
      { type: "other" },
    ] as const;

    for (const [index, action] of actions.entries()) {
      expect(
        normalizeCodexThreadItem({
          type: "webSearch",
          id: `web-${index}`,
          query: "Codex",
          action,
        }),
      ).toMatchObject({ type: "webSearch", action });
    }
  });

  it("allows undefined entries inside collabAgentToolCall.agentsStates", () => {
    const item = normalizeCodexThreadItem({
      type: "collabAgentToolCall",
      id: "collab-undefined",
      tool: "spawnAgent",
      status: "completed",
      senderThreadId: "thread-parent",
      receiverThreadIds: ["thread-child"],
      prompt: null,
      model: null,
      reasoningEffort: null,
      agentsStates: {
        "thread-child": { status: "completed", message: "done" },
        "thread-empty": undefined as unknown as null,
      },
    });

    expect(item).toMatchObject({
      type: "collabAgentToolCall",
      id: "collab-undefined",
      agentsStates: {
        "thread-child": { status: "completed", message: "done" },
      },
    });
  });

  it("normalizes 0.179.0 item variants, fields, and lifecycle timestamps", () => {
    const agentMessage = normalizeCodexThreadItem({
      type: "agentMessage",
      id: "agent-q",
      text: "Please pick one",
      phase: "final_answer",
      memoryCitation: null,
      startedAtMs: 1_000,
      completedAtMs: 1_500,
      questions: [
        { title: "Environment?", options: ["staging", "production"] },
        { title: "Notes?", options: null },
      ],
    });
    expect(agentMessage).toEqual({
      type: "agentMessage",
      id: "agent-q",
      text: "Please pick one",
      phase: "final_answer",
      memoryCitation: null,
      startedAtMs: 1_000,
      completedAtMs: 1_500,
      questions: [
        { title: "Environment?", options: ["staging", "production"] },
        { title: "Notes?", options: null },
      ],
    });

    const mcpToolCall = normalizeCodexThreadItem({
      type: "mcpToolCall",
      id: "mcp-ui",
      server: "analytics",
      tool: "query",
      status: "completed",
      arguments: { sql: "SELECT 1" },
      appContext: null,
      mcpAppUi: { resourceUri: "ui://chart", title: "Chart" },
      pluginId: null,
      readOnlyHint: true,
      result: null,
      error: null,
      durationMs: 42,
      startedAtMs: 2_000,
      completedAtMs: 2_042,
    });
    expect(mcpToolCall).toMatchObject({
      type: "mcpToolCall",
      mcpAppUi: { resourceUri: "ui://chart", title: "Chart" },
      readOnlyHint: true,
      startedAtMs: 2_000,
      completedAtMs: 2_042,
    });

    const subAgent = normalizeCodexThreadItem({
      type: "subAgentActivity",
      id: "subagent-0179",
      kind: "completed",
      agentThreadId: "thread-child",
      agentPath: "/root/worker",
      model: "gpt-5.4",
      reasoningEffort: "medium",
    });
    expect(subAgent).toEqual({
      type: "subAgentActivity",
      id: "subagent-0179",
      kind: "completed",
      agentThreadId: "thread-child",
      agentPath: "/root/worker",
      model: "gpt-5.4",
      reasoningEffort: "medium",
    });

    const sleepItem = normalizeCodexThreadItem({
      type: "sleep",
      id: "sleep-0179",
      durationMs: 5_000,
      startedAtMs: 3_000,
    });
    expect(sleepItem).toEqual({
      type: "sleep",
      id: "sleep-0179",
      durationMs: 5_000,
      startedAtMs: 3_000,
    });

    const fnOutputText = normalizeCodexThreadItem({
      type: "functionCallOutput",
      id: "fn-1",
      name: "lookup",
      namespace: "crm",
      output: "ok",
    });
    expect(fnOutputText).toEqual({
      type: "functionCallOutput",
      id: "fn-1",
      name: "lookup",
      namespace: "crm",
      output: "ok",
    });

    const fnOutputItems = normalizeCodexThreadItem({
      type: "functionCallOutput",
      id: "fn-2",
      name: "render",
      output: [
        { type: "input_text", text: "summary" },
        {
          type: "input_image",
          detail: "high",
          image_url: "https://example.test/a.png",
        },
      ],
    });
    expect(fnOutputItems).toEqual({
      type: "functionCallOutput",
      id: "fn-2",
      name: "render",
      output: [
        { type: "input_text", text: "summary" },
        {
          type: "input_image",
          detail: "high",
          image_url: "https://example.test/a.png",
        },
      ],
    });
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  type CodexAppServerEnvelope,
  createCodexThreadState,
  replayCodexEvents,
} from "../../src/core/index.js";
import { CodexThreadView } from "../../src/react/index.js";
import { officialThreadItems } from "../fixtures/thread-items.js";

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

describe("CodexThreadView", () => {
  it("keeps transport errors visible before the first turn starts", () => {
    const state = replayCodexEvents(
      [
        {
          kind: "transportError",
          threadId: "thread-1",
          turnId: null,
          code: "codex_turn_unavailable",
          message: "Codex is temporarily unavailable",
          occurredAt: 100,
        },
      ],
      createCodexThreadState(),
    );

    const html = renderToStaticMarkup(<CodexThreadView state={state} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Codex is temporarily unavailable");
  });

  it("renders user text, summarized reasoning, tools, and final newlines", () => {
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
            type: "userMessage",
            id: "user-1",
            clientId: null,
            content: [
              { type: "text", text: "第一行\n第二行", text_elements: [] },
              { type: "image", url: "https://example.test/input.png" },
            ],
          },
        }),
        event(3, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "hookPrompt",
            id: "hook-1",
            fragments: [{ text: "Hook 内容", hookRunId: "hook-run-1" }],
          },
        }),
        event(4, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "reasoning",
            id: "reasoning-1",
            summary: ["Checking the schema"],
            content: ["raw-private-reasoning"],
          },
        }),
        event(5, "item/completed", {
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
        event(6, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "webSearch",
            id: "web-1",
            query: "Codex App Server",
            action: { type: "openPage", url: "https://example.test/docs" },
          },
        }),
        event(7, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "imageGeneration",
            id: "image-1",
            status: "completed",
            revisedPrompt: "blue square",
            result: "https://example.test/generated.png",
          },
        }),
        event(8, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            startedAt: 100,
            completedAt: 2100,
            durationMs: 2000,
            items: [
              {
                type: "agentMessage",
                id: "answer-1",
                text: "答案第一行\n答案第二行",
                phase: "final_answer",
                memoryCitation: {
                  entries: [
                    {
                      path: "memory.md",
                      lineStart: 7,
                      lineEnd: 9,
                      note: "历史依据",
                    },
                  ],
                  threadIds: ["thread-source"],
                },
              },
            ],
          },
        }),
      ],
      createCodexThreadState(),
    );

    const html = renderToStaticMarkup(<CodexThreadView state={state} />);
    expect(html).toContain("第一行\n第二行");
    expect(html).not.toContain("Checking the schema");
    expect(html).not.toContain("Hook 内容");
    expect(html).toContain("Used StarRocks");
    expect(html).toContain("codex-ui-tool-heading is-inline");
    expect(html).toContain(
      '<code class="codex-ui-tool-inline-detail">query</code>',
    );
    expect(html).toContain("codex-ui-tool-wrench");
    expect(html).toContain("Codex App Server");
    expect(html).not.toContain("codex-ui-tool-details");
    expect(html).toContain("generated.png");
    expect(html).toContain("input.png");
    expect(html).toContain("答案第一行\n答案第二行");
    expect(html).toContain("memory.md");
    expect(html).not.toContain("raw-private-reasoning");
  });

  it("allows host applications to replace tool presentation", () => {
    const state = replayCodexEvents(
      [
        event(1, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "unknown-tool-kind",
            id: "future-1",
            payload: "preserved",
          },
        }),
      ],
      createCodexThreadState(),
    );
    const html = renderToStaticMarkup(
      <CodexThreadView
        getToolPresentation={() => ({ label: "Host-defined tool" })}
        state={state}
      />,
    );
    expect(html).toContain("Host-defined tool");
  });

  it("renders every supported ThreadItem through the default presentation", () => {
    const state = replayCodexEvents(
      officialThreadItems.map((item, index) =>
        event(index + 1, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item,
        }),
      ),
      createCodexThreadState(),
    );

    const html = renderToStaticMarkup(<CodexThreadView state={state} />);
    const visibleContent = [
      "用户消息",
      "input.png",
      "/tmp/local.png",
      "$schema",
      "@customer",
      "Commentary message",
      "Plan item text",
      "Ran a command",
      "Edited files",
      "add.ts",
      "Used analytics",
      "Used lookupCustomer",
      "Coordinated agents",
      "Updated a sub-agent",
      "Searched the web",
      "Viewed an image",
      "Generated an image",
    ];
    for (const content of visibleContent) expect(html).toContain(content);
    expect(html).not.toContain("Reasoning summary");
    expect(html).not.toContain("private reasoning");
    expect(html).not.toContain("Hook prompt text");
    expect(html).not.toContain("Waited 2s");
    expect(html).not.toContain("Entered review mode");
    expect(html).not.toContain("Exited review mode");
    expect(html).not.toContain("Compacted context");
    expect(html).not.toContain("codex-ui-tool-details");
  });

  it("keeps intermediate phase-null narration interleaved with tool calls in process timeline", () => {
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
            type: "agentMessage",
            id: "msg-1",
            text: "我先读取客户筛选技能的使用说明。",
            phase: null,
            memoryCitation: null,
          },
        }),
        event(3, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "mcpToolCall",
            id: "tool-1",
            server: "starrocks",
            tool: "starrocks_sql",
            status: "completed",
            arguments: {},
            appContext: null,
            pluginId: null,
            result: null,
            error: null,
            durationMs: 375,
          },
        }),
        event(4, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "agentMessage",
            id: "msg-2",
            text: "SOP 候选数据已经找到，我继续核验企微归属。",
            phase: null,
            memoryCitation: null,
          },
        }),
        event(5, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "mcpToolCall",
            id: "tool-2",
            server: "starrocks",
            tool: "customer_lookup",
            status: "completed",
            arguments: {},
            appContext: null,
            pluginId: null,
            result: null,
            error: null,
            durationMs: 372,
          },
        }),
        event(6, "item/completed", {
          threadId: "thread-1",
          turnId: "turn-1",
          item: {
            type: "agentMessage",
            id: "msg-final",
            text: "今天建议优先跟进这 4 位客户。",
            phase: null,
            memoryCitation: null,
          },
        }),
        event(7, "turn/completed", {
          threadId: "thread-1",
          turn: {
            id: "turn-1",
            status: "completed",
            startedAt: 100,
            completedAt: 2100,
            durationMs: 2000,
            items: [],
          },
        }),
      ],
      createCodexThreadState(),
    );

    const html = renderToStaticMarkup(<CodexThreadView state={state} />);
    const finalStart = html.indexOf('<div class="codex-ui-final-answer">');
    expect(finalStart).toBeGreaterThan(-1);
    const processHtml = html.slice(0, finalStart);
    const finalHtml = html.slice(finalStart);

    // Earlier phase-null narrations stay inside process, interleaved chronologically with tools
    const idxMsg1 = processHtml.indexOf("我先读取客户筛选技能的使用说明。");
    const idxTool1 = processHtml.indexOf("starrocks_sql");
    const idxMsg2 = processHtml.indexOf(
      "SOP 候选数据已经找到，我继续核验企微归属。",
    );
    const idxTool2 = processHtml.indexOf("customer_lookup");
    expect(idxMsg1).toBeGreaterThan(-1);
    expect(idxTool1).toBeGreaterThan(idxMsg1);
    expect(idxMsg2).toBeGreaterThan(idxTool1);
    expect(idxTool2).toBeGreaterThan(idxMsg2);

    // Only the final answer appears in .codex-ui-final-answer
    expect(finalHtml).toContain("今天建议优先跟进这 4 位客户。");
    expect(finalHtml).not.toContain("我先读取客户筛选技能的使用说明。");
    expect(finalHtml).not.toContain("SOP 候选数据已经找到");
  });

  it("keeps trailing phase-null narration inside process while a tool-using turn is inProgress", () => {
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
            server: "starrocks",
            tool: "starrocks_sql",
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
            type: "agentMessage",
            id: "msg-progress",
            text: "接下来我核对最近的全渠道成交和企微互动。",
            phase: null,
            memoryCitation: null,
          },
        }),
      ],
      createCodexThreadState(),
    );

    const html = renderToStaticMarkup(<CodexThreadView state={state} />);
    const finalStart = html.indexOf('<div class="codex-ui-final-answer">');
    const processHtml = html.slice(0, finalStart);
    const finalHtml = html.slice(finalStart);

    expect(processHtml).toContain("接下来我核对最近的全渠道成交和企微互动。");
    expect(finalHtml).not.toContain("接下来我核对最近的全渠道成交和企微互动。");
    // Scheme A: collapsed by default even while inProgress, and live summary pill shows latest commentary
    expect(processHtml).not.toContain('<details class="codex-ui-process" open');
    const summaryMatch = processHtml.match(/<summary>([\s\S]*?)<\/summary>/);
    expect(summaryMatch?.[1]).toContain(
      "接下来我核对最近的全渠道成交和企微互动 · ",
    );
  });
});

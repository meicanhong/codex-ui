import { describe, expect, it, vi } from "vitest";
import {
  CodexTransportError,
  CodexTransportUnsupportedError,
  createFetchSseCodexTransport,
} from "../../src/transport/index.js";

const encoder = new TextEncoder();

function sseResponse(events: unknown[], includeCompleted = true) {
  const values = [
    ...events,
    ...(includeCompleted
      ? [
          {
            kind: "notification",
            method: "turn/completed",
            params: {
              threadId: "thread-1",
              turn: { id: "turn-1", items: [], status: "completed" },
            },
            sequence: 99,
            receivedAt: 200,
            raw: {},
          },
        ]
      : []),
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const value of values) {
        const frame = `event: app_server_event\ndata: ${JSON.stringify(value)}\n\n`;
        const midpoint = Math.floor(frame.length / 2);
        controller.enqueue(encoder.encode(frame.slice(0, midpoint)));
        controller.enqueue(encoder.encode(frame.slice(midpoint)));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function rawSseResponse(value: string) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(value));
        controller.close();
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    },
  );
}

async function collectTurn(
  stream: ReturnType<
    ReturnType<typeof createFetchSseCodexTransport>["startTurn"]
  >,
) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

function failedResponse() {
  return Response.json({ error: "upstream failed" }, { status: 500 });
}

describe("createFetchSseCodexTransport", () => {
  it("normalizes status and sends protocol v2 by default", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            runtime_ready: true,
            turns_enabled: true,
            tools_enabled: false,
          }),
        ),
      )
      .mockResolvedValueOnce(
        sseResponse([
          {
            kind: "notification",
            method: "turn/started",
            params: {
              threadId: "thread-1",
              turn: { id: "turn-1", items: [], status: "inProgress" },
            },
            sequence: 1,
            receivedAt: 100,
            raw: {},
          },
        ]),
      );
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      imageInput: true,
      fetch: fetchMock,
    });

    await expect(transport.getStatus()).resolves.toMatchObject({
      state: "ready",
      runtimeReady: true,
      turnsEnabled: true,
      toolsEnabled: false,
    });
    const events = [];
    for await (const event of transport.startTurn({
      conversationId: "thread-1",
      threadId: "native-thread-1",
      message: "hello",
      images: [{ url: "data:image/png;base64,iVBORw0KGgo=", detail: "high" }],
    })) {
      events.push(event);
    }

    expect(events.map((event) => event.method)).toEqual([
      "turn/started",
      "turn/completed",
    ]);
    const request = fetchMock.mock.calls[1]?.[1];
    expect(JSON.parse(String(request?.body))).toEqual({
      conversation_id: "thread-1",
      message: "hello",
      images: [{ url: "data:image/png;base64,iVBORw0KGgo=", detail: "high" }],
      protocol_version: 2,
    });
  });

  it("rejects incomplete streams with a stable error code", async () => {
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      fetch: vi.fn<typeof fetch>().mockResolvedValue(sseResponse([], false)),
    });

    const consume = async () => {
      for await (const _event of transport.startTurn({
        conversationId: "thread-1",
        threadId: null,
        message: "hello",
      })) {
        // Consume the stream to trigger terminal validation.
      }
    };
    await expect(consume()).rejects.toMatchObject<CodexTransportError>({
      code: "codex_stream_incomplete",
    });
  });

  it("accepts the proxy completed control event after App Server completion", async () => {
    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "completed" },
      },
      sequence: 1,
      receivedAt: 200,
      raw: {},
    };
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          rawSseResponse(
            `event: app_server_event\ndata: ${JSON.stringify(completed)}\n\n` +
              'event: completed\ndata: {"status":"completed"}\n\n',
          ),
        ),
    });

    const events = [];
    for await (const event of transport.startTurn({
      conversationId: "thread-1",
      threadId: null,
      message: "hello",
    })) {
      events.push(event);
    }
    expect(events).toHaveLength(1);
    expect(events[0]?.method).toBe("turn/completed");
  });

  it("turns proxy error frames into stable transport errors", async () => {
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          rawSseResponse(
            'event: error\ndata: {"code":"codex_server_request_rejected"}\n\n',
          ),
        ),
    });

    const consume = async () => {
      for await (const _event of transport.startTurn({
        conversationId: "thread-1",
        threadId: null,
        message: "hello",
      })) {
        // Consume the stream to surface the terminal proxy error.
      }
    };
    await expect(consume()).rejects.toMatchObject<CodexTransportError>({
      code: "codex_server_request_rejected",
    });
  });

  it("makes optional capabilities explicit", async () => {
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      fetch: vi.fn<typeof fetch>(),
    });
    expect(transport.capabilities).toEqual({
      interrupt: false,
      loadThread: false,
      approvals: false,
      serverRequests: false,
      backgroundTurns: false,
      imageInput: false,
    });
    await expect(
      transport.interruptTurn({ threadId: "thread-1", turnId: "turn-1" }),
    ).rejects.toBeInstanceOf(CodexTransportUnsupportedError);
  });

  it("creates, discovers, subscribes, and interrupts a background turn", async () => {
    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "native-turn-1", items: [], status: "completed" },
      },
      sequence: 2,
      receivedAt: 200,
      raw: {},
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { turn_id: "background-turn-1", status: "queued", last_sequence: 0 },
          { status: 202 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({
          turn: {
            turn_id: "background-turn-1",
            status: "running",
            last_sequence: 1,
          },
        }),
      )
      .mockResolvedValueOnce(
        rawSseResponse(
          `id: 2\nevent: app_server_event\ndata: ${JSON.stringify(completed)}\n\n` +
            'id: 3\nevent: completed\ndata: {"status":"completed"}\n\n',
        ),
      )
      .mockResolvedValueOnce(Response.json({ status: "interrupted" }));
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: (conversationId) => `/turns/${conversationId}/active`,
        eventsUrl: (turnId, conversationId, afterSequence) =>
          `/turns/${conversationId}/${turnId}/events?after=${afterSequence}`,
        interruptUrl: (turnId, conversationId) =>
          `/turns/${conversationId}/${turnId}`,
      },
      fetch: fetchMock,
    });

    const started = await transport.startBackgroundTurn?.({
      conversationId: "conversation-1",
      threadId: null,
      message: "后台执行",
    });
    const active = await transport.findActiveBackgroundTurn?.({
      conversationId: "conversation-1",
    });
    const events = [];
    if (transport.subscribeBackgroundTurn) {
      for await (const event of transport.subscribeBackgroundTurn({
        conversationId: "conversation-1",
        turnId: "background-turn-1",
        afterSequence: 1,
      })) {
        events.push(event);
      }
    }
    await transport.interruptBackgroundTurn?.({
      conversationId: "conversation-1",
      turnId: "background-turn-1",
    });

    expect(transport.capabilities.backgroundTurns).toBe(true);
    expect(started).toMatchObject({
      turnId: "background-turn-1",
      status: "queued",
    });
    expect(active).toMatchObject({
      turnId: "background-turn-1",
      status: "running",
    });
    expect(events.map((event) => event.method)).toEqual(["turn/completed"]);
    expect(
      fetchMock.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"]),
    ).toEqual([
      ["/turns", "POST"],
      ["/turns/conversation-1/active", "GET"],
      ["/turns/conversation-1/background-turn-1/events?after=1", "GET"],
      ["/turns/conversation-1/background-turn-1", "DELETE"],
    ]);
  });

  it("loads thread events and interrupts a turn through configured endpoints", async () => {
    const loaded = {
      kind: "notification",
      method: "turn/started",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "inProgress" },
      },
      sequence: 1,
      receivedAt: 1,
      raw: {},
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ events: [loaded] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      loadThreadUrl: (threadId) => `/threads/${threadId}`,
      interruptTurnUrl: (threadId, turnId) =>
        `/threads/${threadId}/turns/${turnId}/interrupt`,
      fetch: fetchMock,
    });

    await expect(
      transport.loadThread({ threadId: "thread-1" }),
    ).resolves.toMatchObject([{ method: "turn/started", sequence: 1 }]);
    await expect(
      transport.interruptTurn({ threadId: "thread-1", turnId: "turn-1" }),
    ).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/threads/thread-1",
      "/threads/thread-1/turns/turn-1/interrupt",
    ]);
  });

  it("returns stable endpoint-specific errors for every HTTP operation", async () => {
    const cases = [
      {
        code: "codex_status_unavailable",
        run: (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
          transport.getStatus(),
      },
      {
        code: "codex_turn_unavailable",
        run: (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
          collectTurn(
            transport.startTurn({
              conversationId: "conversation-1",
              threadId: null,
              message: "hello",
            }),
          ),
      },
      {
        code: "codex_thread_load_failed",
        run: (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
          transport.loadThread({ threadId: "thread-1" }),
      },
      {
        code: "codex_interrupt_failed",
        run: (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
          transport.interruptTurn({ threadId: "thread-1", turnId: "turn-1" }),
      },
      {
        code: "codex_approval_failed",
        run: (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
          transport.respondToApproval({
            requestId: "approval-1",
            method: "item/commandExecution/requestApproval",
            decision: "decline",
          }),
      },
      {
        code: "codex_server_request_failed",
        run: (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
          transport.respondToServerRequest({
            requestId: "request-1",
            method: "item/tool/requestUserInput",
            result: { answers: {} },
          }),
      },
    ];

    for (const testCase of cases) {
      const transport = createFetchSseCodexTransport({
        statusUrl: "/status",
        startTurnUrl: "/turns",
        loadThreadUrl: "/load",
        interruptTurnUrl: "/interrupt",
        approvalUrl: "/approval",
        serverRequestUrl: "/server-request",
        fetch: vi.fn<typeof fetch>().mockResolvedValue(failedResponse()),
      });
      await expect(testCase.run(transport)).rejects.toMatchObject({
        code: testCase.code,
      });
    }
  });

  it("times out every HTTP operation without imposing a total turn limit", async () => {
    const cases = [
      (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
        transport.getStatus(),
      (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
        collectTurn(
          transport.startTurn({
            conversationId: "conversation-1",
            threadId: null,
            message: "hello",
          }),
        ),
      (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
        transport.loadThread({ threadId: "thread-1" }),
      (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
        transport.interruptTurn({ threadId: "thread-1", turnId: "turn-1" }),
      (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
        transport.respondToApproval({
          requestId: "approval-1",
          method: "item/commandExecution/requestApproval",
          decision: "accept",
        }),
      (transport: ReturnType<typeof createFetchSseCodexTransport>) =>
        transport.respondToServerRequest({
          requestId: "request-1",
          method: "item/tool/requestUserInput",
          result: { answers: {} },
        }),
    ];

    for (const run of cases) {
      const transport = createFetchSseCodexTransport({
        statusUrl: "/status",
        startTurnUrl: "/turns",
        loadThreadUrl: "/load",
        interruptTurnUrl: "/interrupt",
        approvalUrl: "/approval",
        serverRequestUrl: "/server-request",
        requestTimeoutMs: 5,
        turnStartTimeoutMs: 5,
        fetch: vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
      });
      await expect(run(transport)).rejects.toMatchObject<CodexTransportError>({
        code: "codex_request_timeout",
      });
    }
  });

  it("fails an established SSE stream after the configured idle timeout", async () => {
    const idleResponse = new Response(
      new ReadableStream<Uint8Array>({
        start() {
          // Intentionally leave the stream open without producing a chunk.
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      streamIdleTimeoutMs: 5,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(idleResponse),
    });

    await expect(
      collectTurn(
        transport.startTurn({
          conversationId: "conversation-1",
          threadId: null,
          message: "hello",
        }),
      ),
    ).rejects.toMatchObject<CodexTransportError>({
      code: "codex_stream_idle_timeout",
    });
  });

  it("clears the turn-start deadline after SSE headers are established", async () => {
    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "completed" },
      },
      sequence: 1,
      receivedAt: 1,
      raw: {},
    };
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          globalThis.setTimeout(() => {
            controller.enqueue(
              encoder.encode(
                `event: app_server_event\ndata: ${JSON.stringify(completed)}\n\n`,
              ),
            );
            controller.close();
          }, 20);
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      turnStartTimeoutMs: 5,
      streamIdleTimeoutMs: 100,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(response),
    });

    await expect(
      collectTurn(
        transport.startTurn({
          conversationId: "conversation-1",
          threadId: null,
          message: "hello",
        }),
      ),
    ).resolves.toMatchObject([{ method: "turn/completed" }]);
  });

  it("preserves caller AbortError instead of reporting a transport timeout", async () => {
    const controller = new AbortController();
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      turnStartTimeoutMs: 1_000,
      fetch: vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
    });
    const result = collectTurn(
      transport.startTurn(
        {
          conversationId: "conversation-1",
          threadId: null,
          message: "hello",
        },
        { signal: controller.signal },
      ),
    );

    controller.abort();

    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    await expect(result).rejects.not.toBeInstanceOf(CodexTransportError);
  });

  it("serializes generic server-request responses through an opt-in endpoint", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 204 }));
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      serverRequestUrl: "/server-request",
      fetch: fetchMock,
    });

    await transport.respondToServerRequest({
      requestId: "request-1",
      method: "item/tool/requestUserInput",
      result: { answers: { region: "华东" } },
    });

    expect(transport.capabilities.serverRequests).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "/server-request",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          request_id: "request-1",
          method: "item/tool/requestUserInput",
          result: { answers: { region: "华东" } },
        }),
      }),
    );
  });

  it("maps legacy approval decisions to the official ReviewDecision wire values", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 204 }));
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      approvalUrl: "/approval",
      fetch: fetchMock,
    });

    await transport.respondToApproval({
      requestId: 1,
      method: "execCommandApproval",
      decision: "accept",
    });
    await transport.respondToApproval({
      requestId: 2,
      method: "execCommandApproval",
      decision: "decline",
    });
    await transport.respondToApproval({
      requestId: 3,
      method: "applyPatchApproval",
      decision: "cancel",
    });
    await transport.respondToApproval({
      requestId: 4,
      method: "execCommandApproval",
      decision: {
        acceptWithExecpolicyAmendment: {
          execpolicy_amendment: ["git", "status"],
        },
      },
    });
    await transport.respondToApproval({
      requestId: 5,
      method: "applyPatchApproval",
      decision: "acceptForSession",
    });
    await transport.respondToApproval({
      requestId: 6,
      method: "execCommandApproval",
      decision: {
        applyNetworkPolicyAmendment: {
          network_policy_amendment: {
            host: "api.example.com",
            action: "allow",
          },
        },
      },
    });

    expect(
      fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body))),
    ).toEqual([
      { request_id: 1, method: "execCommandApproval", decision: "approved" },
      { request_id: 2, method: "execCommandApproval", decision: "denied" },
      { request_id: 3, method: "applyPatchApproval", decision: "abort" },
      {
        request_id: 4,
        method: "execCommandApproval",
        decision: {
          approved_execpolicy_amendment: {
            proposed_execpolicy_amendment: ["git", "status"],
          },
        },
      },
      {
        request_id: 5,
        method: "applyPatchApproval",
        decision: "approved_for_session",
      },
      {
        request_id: 6,
        method: "execCommandApproval",
        decision: {
          network_policy_amendment: {
            network_policy_amendment: {
              host: "api.example.com",
              action: "allow",
            },
          },
        },
      },
    ]);
  });

  it("keeps a structured unavailable status from HTTP 503", async () => {
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      fetch: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json(
          {
            state: "unavailable",
            runtime_ready: false,
            turns_enabled: false,
            tools_enabled: false,
            error_code: "codex_runtime_starting",
          },
          { status: 503 },
        ),
      ),
    });

    await expect(transport.getStatus()).resolves.toMatchObject({
      state: "unavailable",
      runtimeReady: false,
      errorCode: "codex_runtime_starting",
    });
  });

  it("enforces connect timeout on subscribeBackgroundTurn and clears it once connected", async () => {
    const hangingTransport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: "/active",
        eventsUrl: "/events",
        interruptUrl: "/interrupt",
      },
      turnStartTimeoutMs: 10,
      backgroundReconnectAttempts: 0,
      backgroundReconnectDelayMs: 0,
      fetch: vi.fn<typeof fetch>(() => new Promise<Response>(() => {})),
    });

    const hangingSubscribe = hangingTransport.subscribeBackgroundTurn;
    expect(hangingSubscribe).toBeDefined();
    if (!hangingSubscribe) return;
    await expect(
      collectTurn(
        hangingSubscribe({
          conversationId: "conv-1",
          turnId: "turn-1",
        }),
      ),
    ).rejects.toMatchObject<CodexTransportError>({
      code: "codex_turn_subscription_unavailable",
    });

    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "completed" },
      },
      sequence: 1,
      receivedAt: 1,
      raw: {},
    };
    const slowStreamResponse = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          globalThis.setTimeout(() => {
            controller.enqueue(
              encoder.encode(
                `event: app_server_event\nid: 1\ndata: ${JSON.stringify(completed)}\n\nevent: completed\nid: 2\ndata: {}\n\n`,
              ),
            );
            controller.close();
          }, 25);
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
    const streamingTransport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: "/active",
        eventsUrl: "/events",
        interruptUrl: "/interrupt",
      },
      turnStartTimeoutMs: 5,
      streamIdleTimeoutMs: 100,
      backgroundReconnectAttempts: 0,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(slowStreamResponse),
    });

    const streamingSubscribe = streamingTransport.subscribeBackgroundTurn;
    expect(streamingSubscribe).toBeDefined();
    if (!streamingSubscribe) return;
    await expect(
      collectTurn(
        streamingSubscribe({
          conversationId: "conv-1",
          turnId: "turn-1",
        }),
      ),
    ).resolves.toMatchObject([{ method: "turn/completed" }]);
  });

  it("supports optional 0.179.0 steerTurn, listModels, and listSkills capabilities", async () => {
    const unconfigured = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      fetch: vi.fn<typeof fetch>(),
    });
    expect(unconfigured.capabilities.steer).toBeUndefined();
    expect(unconfigured.capabilities.models).toBeUndefined();
    expect(unconfigured.capabilities.skills).toBeUndefined();
    await expect(
      unconfigured.steerTurn?.({
        threadId: "thread-1",
        expectedTurnId: "turn-1",
        input: [{ type: "text", text: "focus on tests", text_elements: [] }],
      }),
    ).rejects.toMatchObject({ code: "codex_transport_capability_unsupported" });
    await expect(unconfigured.listModels?.()).rejects.toMatchObject({
      code: "codex_transport_capability_unsupported",
    });
    await expect(unconfigured.listSkills?.()).rejects.toMatchObject({
      code: "codex_transport_capability_unsupported",
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        Response.json({
          models: [
            {
              id: "gpt-5.4",
              model: "gpt-5.4",
              displayName: "GPT-5.4",
              description: "Flagship",
              isDefault: true,
              defaultReasoningEffort: "high",
              inputModalities: ["text", "image"],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          skills: [
            {
              name: "starrocks",
              description: "StarRocks tuning",
              path: "/skills/starrocks/SKILL.md",
              scope: "user",
              enabled: true,
              pluginId: null,
            },
          ],
        }),
      );

    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      steerTurnUrl: (threadId, turnId) =>
        `/threads/${threadId}/turns/${turnId}/steer`,
      modelsUrl: "/models",
      skillsUrl: "/skills",
      fetch: fetchMock,
    });
    expect(transport.capabilities.steer).toBe(true);
    expect(transport.capabilities.models).toBe(true);
    expect(transport.capabilities.skills).toBe(true);

    await transport.steerTurn?.({
      threadId: "thread-1",
      expectedTurnId: "turn-1",
      input: [{ type: "text", text: "add tests", text_elements: [] }],
      clientUserMessageId: "msg-1",
    });
    const models = await transport.listModels?.();
    const skills = await transport.listSkills?.();

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/threads/thread-1/turns/turn-1/steer",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          thread_id: "thread-1",
          expected_turn_id: "turn-1",
          input: [{ type: "text", text: "add tests", text_elements: [] }],
          client_user_message_id: "msg-1",
        }),
      }),
    );
    expect(models).toMatchObject([
      {
        id: "gpt-5.4",
        model: "gpt-5.4",
        displayName: "GPT-5.4",
        isDefault: true,
        defaultReasoningEffort: "high",
        inputModalities: ["text", "image"],
      },
    ]);
    expect(skills).toMatchObject([
      {
        name: "starrocks",
        description: "StarRocks tuning",
        path: "/skills/starrocks/SKILL.md",
        scope: "user",
        enabled: true,
      },
    ]);
  });

  it("flattens 0.179.0 grouped skills/list responses, skips disabled items, deduplicates by path, and serializes skills on startTurn", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              cwd: "/workspace/a",
              skills: [
                {
                  name: "asr-debug",
                  description: "Debug ASR transcripts",
                  path: "/skills/asr-debug/SKILL.md",
                  scope: "repo",
                  enabled: true,
                  pluginId: null,
                  interface: {
                    displayName: "ASR Debugger",
                    shortDescription: "Inspect ASR pipeline",
                    defaultPrompt: "Inspect the latest ASR session",
                  },
                },
                {
                  name: "disabled-skill",
                  description: "Should be skipped",
                  path: "/skills/disabled/SKILL.md",
                  scope: "repo",
                  enabled: false,
                },
              ],
            },
            {
              cwd: "/workspace/b",
              skills: [
                {
                  name: "asr-debug",
                  description: "Duplicate path should be deduplicated",
                  path: "/skills/asr-debug/SKILL.md",
                  enabled: true,
                },
                {
                  name: "git-audit",
                  description: "Audit git history",
                  path: "/skills/git-audit/SKILL.md",
                  scope: "user",
                  enabled: true,
                  interface: {
                    display_name: "Git Audit",
                    short_description: "Check recent commits",
                  },
                },
              ],
            },
          ],
        }),
      )
      .mockResolvedValueOnce(sseResponse([]));

    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      skillsUrl: "/skills",
      fetch: fetchMock,
    });

    const skills = await transport.listSkills?.();
    expect(skills).toHaveLength(2);
    expect(skills?.[0]).toMatchObject({
      name: "asr-debug",
      path: "/skills/asr-debug/SKILL.md",
      displayName: "ASR Debugger",
      shortDescription: "Inspect ASR pipeline",
      defaultPrompt: "Inspect the latest ASR session",
      scope: "repo",
      enabled: true,
    });
    expect(skills?.[1]).toMatchObject({
      name: "git-audit",
      path: "/skills/git-audit/SKILL.md",
      displayName: "Git Audit",
      shortDescription: "Check recent commits",
      scope: "user",
      enabled: true,
    });

    await collectTurn(
      transport.startTurn({
        conversationId: "conv-skills",
        threadId: null,
        message: "check logs",
        skills: [{ name: "asr-debug", path: "/skills/asr-debug/SKILL.md" }],
      }),
    );

    const turnInit = fetchMock.mock.calls[1]?.[1];
    expect(JSON.parse(String(turnInit?.body))).toEqual({
      conversation_id: "conv-skills",
      message: "check logs",
      skills: [{ name: "asr-debug", path: "/skills/asr-debug/SKILL.md" }],
      protocol_version: 2,
    });
  });

  it("reconnects background SSE with Last-Event-ID, resumes afterSequence, and skips duplicate frames", async () => {
    const started = {
      kind: "notification",
      method: "turn/started",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "inProgress" },
      },
      sequence: 2,
      receivedAt: 100,
      raw: {},
    };
    const delta = {
      kind: "notification",
      method: "item/agentMessage/delta",
      params: {
        threadId: "thread-1",
        turnId: "turn-1",
        itemId: "m1",
        delta: "hi",
      },
      sequence: 3,
      receivedAt: 110,
      raw: {},
    };
    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "completed" },
      },
      sequence: 4,
      receivedAt: 120,
      raw: {},
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        rawSseResponse(
          `id: 2\nevent: app_server_event\ndata: ${JSON.stringify(started)}\n\n`,
        ),
      )
      .mockResolvedValueOnce(
        rawSseResponse(
          // Duplicate frame 2 replayed on reconnect should be skipped
          `id: 2\nevent: app_server_event\ndata: ${JSON.stringify(started)}\n\n` +
            `id: 3\nevent: app_server_event\ndata: ${JSON.stringify(delta)}\n\n` +
            `id: 4\nevent: app_server_event\ndata: ${JSON.stringify(completed)}\n\n` +
            'id: 5\nevent: completed\ndata: {"status":"completed"}\n\n',
        ),
      );

    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: "/active",
        eventsUrl: (turnId, conversationId, afterSequence) =>
          `/turns/${conversationId}/${turnId}/events?after=${afterSequence}`,
        interruptUrl: "/interrupt",
      },
      backgroundReconnectDelayMs: 0,
      backgroundReconnectAttempts: 3,
      fetch: fetchMock,
    });

    const subscribe = transport.subscribeBackgroundTurn;
    expect(subscribe).toBeDefined();
    if (!subscribe) return;

    const events = await collectTurn(
      subscribe({
        conversationId: "conv-1",
        turnId: "turn-1",
        afterSequence: 1,
      }),
    );

    expect(events.map((event) => [event.method, event.sequence])).toEqual([
      ["turn/started", 2],
      ["item/agentMessage/delta", 3],
      ["turn/completed", 4],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/turns/conv-1/turn-1/events?after=1",
    );
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Last-Event-ID"),
    ).toBe("1");
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/turns/conv-1/turn-1/events?after=2",
    );
    expect(
      new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("Last-Event-ID"),
    ).toBe("2");
  });

  it("does not reset afterSequence cursor on empty SSE id fields", async () => {
    const first = {
      kind: "notification",
      method: "turn/started",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "inProgress" },
      },
      sequence: 5,
      receivedAt: 100,
      raw: {},
    };
    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "completed" },
      },
      sequence: 6,
      receivedAt: 120,
      raw: {},
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        rawSseResponse(
          `id:   \nevent: app_server_event\ndata: ${JSON.stringify(first)}\n\n`,
        ),
      )
      .mockResolvedValueOnce(
        rawSseResponse(
          `id:\nevent: app_server_event\ndata: ${JSON.stringify(completed)}\n\n`,
        ),
      );

    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: "/active",
        eventsUrl: (_turnId, _conversationId, afterSequence) =>
          `/events?after=${afterSequence}`,
        interruptUrl: "/interrupt",
      },
      backgroundReconnectDelayMs: 0,
      backgroundReconnectAttempts: 2,
      fetch: fetchMock,
    });

    const subscribe = transport.subscribeBackgroundTurn;
    expect(subscribe).toBeDefined();
    if (!subscribe) return;

    const events = await collectTurn(
      subscribe({
        conversationId: "conv-1",
        turnId: "turn-1",
        afterSequence: 4,
      }),
    );

    expect(events.map((event) => event.sequence)).toEqual([5, 6]);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/events?after=5");
    expect(
      new Headers(fetchMock.mock.calls[1]?.[1]?.headers).get("Last-Event-ID"),
    ).toBe("5");
  });

  it("stops reconnecting when server only replays duplicate frames with no cursor progress", async () => {
    const duplicate = {
      kind: "notification",
      method: "turn/started",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "inProgress" },
      },
      sequence: 2,
      receivedAt: 100,
      raw: {},
    };
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        rawSseResponse(
          `id: 2\nevent: app_server_event\ndata: ${JSON.stringify(duplicate)}\n\n`,
        ),
      ),
    );

    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: "/active",
        eventsUrl: "/events",
        interruptUrl: "/interrupt",
      },
      backgroundReconnectDelayMs: 0,
      backgroundReconnectAttempts: 2,
      fetch: fetchMock,
    });

    const subscribe = transport.subscribeBackgroundTurn;
    expect(subscribe).toBeDefined();
    if (!subscribe) return;

    await expect(
      collectTurn(
        subscribe({
          conversationId: "conv-1",
          turnId: "turn-1",
          afterSequence: 2,
        }),
      ),
    ).rejects.toMatchObject<CodexTransportError>({
      code: "codex_turn_subscription_unavailable",
    });
    // Initial connection + 2 retries = 3 total fetches, no infinite loop.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry permanent 401 or 404 errors during background subscription and preserves HTTP status", async () => {
    for (const status of [401, 404]) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response("not authorized or missing", {
          status,
          statusText: status === 401 ? "Unauthorized" : "Not Found",
        }),
      );
      const transport = createFetchSseCodexTransport({
        statusUrl: "/status",
        startTurnUrl: "/turns",
        backgroundTurns: {
          activeTurnUrl: "/active",
          eventsUrl: "/events",
          interruptUrl: "/interrupt",
        },
        backgroundReconnectDelayMs: 0,
        backgroundReconnectAttempts: 5,
        fetch: fetchMock,
      });

      const subscribe = transport.subscribeBackgroundTurn;
      expect(subscribe).toBeDefined();
      if (!subscribe) return;

      await expect(
        collectTurn(
          subscribe({
            conversationId: "conv-1",
            turnId: "turn-1",
          }),
        ),
      ).rejects.toMatchObject({
        code: "codex_turn_subscription_unavailable",
        details: expect.objectContaining({
          status,
          body: "not authorized or missing",
        }),
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("treats turn/completed as terminal in subscribeBackgroundTurn without reconnecting", async () => {
    const completed = {
      kind: "notification",
      method: "turn/completed",
      params: {
        threadId: "thread-1",
        turn: { id: "turn-1", items: [], status: "completed" },
      },
      sequence: 1,
      receivedAt: 200,
      raw: {},
    };
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        rawSseResponse(
          `id: 1\nevent: app_server_event\ndata: ${JSON.stringify(completed)}\n\n`,
        ),
      );
    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      backgroundTurns: {
        activeTurnUrl: "/active",
        eventsUrl: "/events",
        interruptUrl: "/interrupt",
      },
      backgroundReconnectDelayMs: 0,
      backgroundReconnectAttempts: 3,
      fetch: fetchMock,
    });

    const subscribe = transport.subscribeBackgroundTurn;
    expect(subscribe).toBeDefined();
    if (!subscribe) return;

    const events = await collectTurn(
      subscribe({
        conversationId: "conv-1",
        turnId: "turn-1",
      }),
    );

    expect(events.map((event) => event.method)).toEqual(["turn/completed"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("applies later enabled: false override for the same skill path", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        data: [
          {
            cwd: "/workspace/a",
            skills: [
              {
                name: "flaky-skill",
                description: "Enabled initially",
                path: "/skills/flaky/SKILL.md",
                enabled: true,
              },
              {
                name: "kept-skill",
                description: "Still enabled",
                path: "/skills/kept/SKILL.md",
                enabled: true,
              },
            ],
          },
          {
            cwd: "/workspace/b",
            skills: [
              {
                name: "flaky-skill",
                description: "Disabled by override",
                path: "/skills/flaky/SKILL.md",
                enabled: false,
              },
            ],
          },
        ],
      }),
    );

    const transport = createFetchSseCodexTransport({
      statusUrl: "/status",
      startTurnUrl: "/turns",
      skillsUrl: "/skills",
      fetch: fetchMock,
    });

    const skills = await transport.listSkills?.();
    expect(skills?.map((skill) => skill.name)).toEqual(["kept-skill"]);
  });
});

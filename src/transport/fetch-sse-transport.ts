import type {
  CodexApprovalDecision,
  CodexJsonObject,
  CodexJsonValue,
  CodexModelOption,
  CodexSkillOption,
} from "../core/index.js";
import { asObject } from "../core/json.js";
import {
  createRequestDeadline,
  jsonHeaders,
  normalizeTimeout,
  type RequestHeaders,
  readAbortReason,
  readJsonObject,
  readJsonResponse,
  resolveHeaders,
  responseError,
  runRequestWithTimeout,
} from "./http-client.js";
import {
  defaultSerializeApprovalDecision,
  defaultSerializeStartTurn,
  defaultSerializeSteerTurn,
  isReconnectableBackgroundError,
  parseBackgroundTurnReference,
  parseDefaultModels,
  parseDefaultSkills,
  parseDefaultStatus,
  parseTurnFrame,
  readFrameSequence,
  waitForReconnect,
} from "./protocol-wire.js";
import { parseAppServerEnvelope } from "./sse-parser.js";
import { readSseFrames } from "./sse-stream.js";
import {
  type CodexRuntimeStatus,
  type CodexStartTurnRequest,
  type CodexSteerTurnRequest,
  type CodexTransport,
  CodexTransportError,
  CodexTransportUnsupportedError,
} from "./types.js";

type CodexBackgroundTurnEndpoints = {
  activeTurnUrl: string | ((conversationId: string) => string);
  eventsUrl:
    | string
    | ((
        turnId: string,
        conversationId: string,
        afterSequence: number,
      ) => string);
  interruptUrl: string | ((turnId: string, conversationId: string) => string);
};

export type CodexFetchSseTransportOptions = {
  statusUrl: string;
  startTurnUrl: string;
  /** Split turn creation from replayable SSE subscriptions. */
  backgroundTurns?: CodexBackgroundTurnEndpoints;
  /** Declare that the host endpoint accepts image inputs. Disabled by default. */
  imageInput?: boolean;
  interruptTurnUrl?: string | ((threadId: string, turnId: string) => string);
  steerTurnUrl?:
    | string
    | ((threadId: string, expectedTurnId: string) => string);
  modelsUrl?: string;
  skillsUrl?: string;
  loadThreadUrl?:
    | string
    | ((threadId: string, conversationId?: string) => string);
  approvalUrl?: string;
  serverRequestUrl?: string;
  headers?: RequestHeaders;
  fetch?: typeof globalThis.fetch;
  serializeStartTurn?: (request: CodexStartTurnRequest) => CodexJsonObject;
  serializeSteerTurn?: (request: CodexSteerTurnRequest) => CodexJsonObject;
  serializeInterrupt?: (threadId: string, turnId: string) => CodexJsonObject;
  serializeApproval?: (
    requestId: string | number,
    method: string,
    decision: CodexApprovalDecision,
  ) => CodexJsonObject;
  serializeServerRequestResponse?: (
    requestId: string | number,
    method: string,
    result: CodexJsonValue,
  ) => CodexJsonObject;
  parseStatus?: (value: CodexJsonObject) => CodexRuntimeStatus;
  parseModels?: (value: CodexJsonObject) => CodexModelOption[];
  parseSkills?: (value: CodexJsonObject) => CodexSkillOption[];
  /** Timeout for status/load/interrupt/approval/request HTTP operations. Defaults to 30s; 0 disables it. */
  requestTimeoutMs?: number;
  /** Timeout for receiving the initial start-turn SSE response. Defaults to 60s; 0 disables it. */
  turnStartTimeoutMs?: number;
  /** Maximum silence between SSE chunks. Defaults to 5 minutes; 0 disables it. */
  streamIdleTimeoutMs?: number;
  /** Delay between reconnect attempts for a background SSE subscription. */
  backgroundReconnectDelayMs?: number;
  /** Maximum consecutive reconnect attempts. Defaults to 5. */
  backgroundReconnectAttempts?: number;
};

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_TURN_START_TIMEOUT_MS = 60_000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000;
const DEFAULT_BACKGROUND_RECONNECT_DELAY_MS = 500;
const DEFAULT_BACKGROUND_RECONNECT_ATTEMPTS = 5;

export function createFetchSseCodexTransport(
  options: CodexFetchSseTransportOptions,
): CodexTransport {
  const request = options.fetch ?? globalThis.fetch;
  if (!request) {
    throw new CodexTransportError(
      "codex_transport_fetch_unavailable",
      "This environment does not provide fetch",
    );
  }
  const requestTimeoutMs = normalizeTimeout(
    options.requestTimeoutMs,
    DEFAULT_REQUEST_TIMEOUT_MS,
    "requestTimeoutMs",
  );
  const turnStartTimeoutMs = normalizeTimeout(
    options.turnStartTimeoutMs,
    options.requestTimeoutMs ?? DEFAULT_TURN_START_TIMEOUT_MS,
    "turnStartTimeoutMs",
  );
  const streamIdleTimeoutMs = normalizeTimeout(
    options.streamIdleTimeoutMs,
    DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    "streamIdleTimeoutMs",
  );
  const backgroundReconnectDelayMs = normalizeTimeout(
    options.backgroundReconnectDelayMs,
    DEFAULT_BACKGROUND_RECONNECT_DELAY_MS,
    "backgroundReconnectDelayMs",
  );
  const backgroundReconnectAttempts = normalizeAttemptCount(
    options.backgroundReconnectAttempts,
    DEFAULT_BACKGROUND_RECONNECT_ATTEMPTS,
  );

  return {
    capabilities: {
      interrupt: Boolean(options.interruptTurnUrl),
      loadThread: Boolean(options.loadThreadUrl),
      approvals: Boolean(options.approvalUrl),
      serverRequests: Boolean(options.serverRequestUrl),
      backgroundTurns: Boolean(options.backgroundTurns),
      imageInput: options.imageInput === true,
      ...(options.steerTurnUrl ? { steer: true } : {}),
      ...(options.modelsUrl ? { models: true } : {}),
      ...(options.skillsUrl ? { skills: true } : {}),
    },
    async getStatus(requestOptions) {
      return runRequestWithTimeout(
        "status",
        requestTimeoutMs,
        requestOptions?.signal,
        async (signal) => {
          const response = await request(options.statusUrl, {
            headers: await resolveHeaders(options.headers),
            signal,
          });
          const value =
            response.ok || response.status === 503
              ? await readJsonObject(response, "codex_status_unavailable")
              : await readJsonResponse(response, "codex_status_unavailable");
          return (options.parseStatus ?? parseDefaultStatus)(value);
        },
      );
    },
    async startBackgroundTurn(turnRequest, requestOptions) {
      if (!options.backgroundTurns) {
        throw new CodexTransportUnsupportedError("backgroundTurns");
      }
      return runRequestWithTimeout(
        "startBackgroundTurn",
        turnStartTimeoutMs,
        requestOptions?.signal,
        async (signal) => {
          const response = await request(options.startTurnUrl, {
            method: "POST",
            headers: await jsonHeaders(options.headers),
            body: JSON.stringify(
              options.serializeStartTurn?.(turnRequest) ??
                defaultSerializeStartTurn(turnRequest),
            ),
            signal,
          });
          const value = await readJsonResponse(
            response,
            "codex_turn_unavailable",
          );
          return parseBackgroundTurnReference(value);
        },
      );
    },
    async findActiveBackgroundTurn({ conversationId }) {
      if (!options.backgroundTurns) {
        throw new CodexTransportUnsupportedError("backgroundTurns");
      }
      const url = resolveBackgroundActiveUrl(
        options.backgroundTurns.activeTurnUrl,
        conversationId,
      );
      return runRequestWithTimeout(
        "findActiveBackgroundTurn",
        requestTimeoutMs,
        undefined,
        async (signal) => {
          const response = await request(url, {
            headers: await resolveHeaders(options.headers),
            signal,
          });
          const value = await readJsonResponse(
            response,
            "codex_turn_subscription_unavailable",
          );
          const turn = asObject(value.turn);
          return turn ? parseBackgroundTurnReference(turn) : null;
        },
      );
    },
    async *subscribeBackgroundTurn(turnRequest, requestOptions) {
      if (!options.backgroundTurns) {
        throw new CodexTransportUnsupportedError("backgroundTurns");
      }
      let afterSequence = turnRequest.afterSequence ?? 0;
      let lastYieldedSequence = afterSequence > 0 ? afterSequence : -1;
      let attempts = 0;
      let totalAttempts = 0;
      const maxTotalAttempts =
        backgroundReconnectAttempts === 0
          ? 0
          : Math.max(backgroundReconnectAttempts * 3, 20);
      let lastError: unknown;
      let serverRetryMs: number | null = null;
      while (true) {
        const previousAfterSequence = afterSequence;
        try {
          const url = resolveBackgroundEventsUrl(
            options.backgroundTurns.eventsUrl,
            turnRequest.turnId,
            turnRequest.conversationId,
            afterSequence,
          );
          const deadline = createRequestDeadline(
            "subscribeBackgroundTurn",
            turnStartTimeoutMs,
            requestOptions?.signal,
          );
          try {
            const response = await deadline.race(
              (async () => {
                const headers = new Headers(
                  await resolveHeaders(options.headers),
                );
                if (afterSequence > 0) {
                  headers.set("Last-Event-ID", String(afterSequence));
                }
                const value = await request(url, {
                  headers,
                  signal: deadline.signal,
                });
                if (!value.ok || !value.body) {
                  throw await responseError(
                    value,
                    "codex_turn_subscription_unavailable",
                  );
                }
                return value;
              })(),
            );
            deadline.clearTimer();
            const body = response.body;
            if (!body) {
              throw new CodexTransportError(
                "codex_turn_subscription_unavailable",
                "Codex background turn response did not include an SSE body",
              );
            }
            for await (const frame of readSseFrames(
              body,
              deadline,
              streamIdleTimeoutMs,
            )) {
              if (frame.retry !== null) {
                serverRetryMs = frame.retry;
              }
              const frameSeq = readFrameSequence(frame.id, afterSequence);
              if (frame.event === "completed") {
                afterSequence = frameSeq;
                return;
              }
              const envelope = parseTurnFrame(frame);
              if (!envelope) {
                afterSequence = frameSeq;
                continue;
              }
              const envelopeSeq =
                Number.isSafeInteger(envelope.sequence) &&
                envelope.sequence >= 0
                  ? envelope.sequence
                  : null;
              afterSequence =
                frameSeq > afterSequence
                  ? frameSeq
                  : envelopeSeq !== null
                    ? Math.max(afterSequence, envelopeSeq)
                    : afterSequence;
              if (envelope.sequence <= lastYieldedSequence) {
                if (envelope.method === "turn/completed") return;
                continue;
              }
              lastYieldedSequence = envelope.sequence;
              yield envelope;
              if (envelope.method === "turn/completed") return;
            }
          } finally {
            deadline.dispose();
          }
        } catch (value) {
          if (requestOptions?.signal?.aborted) {
            throw readAbortReason(requestOptions.signal);
          }
          if (!isReconnectableBackgroundError(value)) throw value;
          lastError = value;
        }
        const progressed = afterSequence > previousAfterSequence;
        attempts = progressed ? 0 : attempts + 1;
        totalAttempts += 1;
        if (
          attempts > backgroundReconnectAttempts ||
          totalAttempts > maxTotalAttempts
        ) {
          throw new CodexTransportError(
            "codex_turn_subscription_unavailable",
            "Codex background turn subscription could not be restored",
            {
              attempts,
              totalAttempts,
              turnId: turnRequest.turnId,
              ...(lastError !== undefined ? { lastError } : {}),
            },
          );
        }
        const delayMs = computeReconnectDelayMs(
          backgroundReconnectDelayMs,
          attempts,
          serverRetryMs,
        );
        await waitForReconnect(delayMs, requestOptions?.signal);
      }
    },
    async interruptBackgroundTurn({ conversationId, turnId }) {
      if (!options.backgroundTurns) {
        throw new CodexTransportUnsupportedError("backgroundTurns");
      }
      const url = resolveBackgroundInterruptUrl(
        options.backgroundTurns.interruptUrl,
        turnId,
        conversationId,
      );
      await runRequestWithTimeout(
        "interruptBackgroundTurn",
        requestTimeoutMs,
        undefined,
        async (signal) => {
          const response = await request(url, {
            method: "DELETE",
            headers: await resolveHeaders(options.headers),
            signal,
          });
          if (!response.ok) {
            throw await responseError(response, "codex_interrupt_failed");
          }
        },
      );
    },
    async *startTurn(turnRequest, requestOptions) {
      const deadline = createRequestDeadline(
        "startTurn",
        turnStartTimeoutMs,
        requestOptions?.signal,
      );
      let completed = false;
      try {
        const response = await deadline.race(
          (async () => {
            const value = await request(options.startTurnUrl, {
              method: "POST",
              headers: await jsonHeaders(options.headers),
              body: JSON.stringify(
                options.serializeStartTurn?.(turnRequest) ??
                  defaultSerializeStartTurn(turnRequest),
              ),
              signal: deadline.signal,
            });
            if (!value.ok || !value.body) {
              throw await responseError(value, "codex_turn_unavailable");
            }
            return value;
          })(),
        );
        deadline.clearTimer();
        const body = response.body;
        if (!body) {
          throw new CodexTransportError(
            "codex_turn_unavailable",
            "Codex turn response did not include an SSE body",
          );
        }
        for await (const frame of readSseFrames(
          body,
          deadline,
          streamIdleTimeoutMs,
        )) {
          const envelope = parseTurnFrame(frame);
          if (!envelope) continue;
          if (envelope.method === "turn/completed") completed = true;
          yield envelope;
        }
      } finally {
        deadline.dispose();
      }

      if (!completed) {
        throw new CodexTransportError(
          "codex_stream_incomplete",
          "Codex stream ended without turn/completed",
        );
      }
    },
    async interruptTurn({ threadId, turnId }) {
      if (!options.interruptTurnUrl) {
        throw new CodexTransportUnsupportedError("interrupt");
      }
      const url = resolvePairUrl(options.interruptTurnUrl, threadId, turnId);
      await runRequestWithTimeout(
        "interruptTurn",
        requestTimeoutMs,
        undefined,
        async (signal) => {
          const response = await request(url, {
            method: "POST",
            headers: await jsonHeaders(options.headers),
            body: JSON.stringify(
              options.serializeInterrupt?.(threadId, turnId) ?? {
                thread_id: threadId,
                turn_id: turnId,
              },
            ),
            signal,
          });
          if (!response.ok) {
            throw await responseError(response, "codex_interrupt_failed");
          }
        },
      );
    },
    async steerTurn(steerRequest, requestOptions) {
      if (!options.steerTurnUrl) {
        throw new CodexTransportUnsupportedError("steer");
      }
      const url = resolvePairUrl(
        options.steerTurnUrl,
        steerRequest.threadId,
        steerRequest.expectedTurnId,
      );
      await runRequestWithTimeout(
        "steerTurn",
        requestTimeoutMs,
        requestOptions?.signal,
        async (signal) => {
          const response = await request(url, {
            method: "POST",
            headers: await jsonHeaders(options.headers),
            body: JSON.stringify(
              options.serializeSteerTurn?.(steerRequest) ??
                defaultSerializeSteerTurn(steerRequest),
            ),
            signal,
          });
          if (!response.ok) {
            throw await responseError(response, "codex_steer_turn_failed");
          }
        },
      );
    },
    async listModels(requestOptions) {
      if (!options.modelsUrl) {
        throw new CodexTransportUnsupportedError("models");
      }
      return runRequestWithTimeout(
        "listModels",
        requestTimeoutMs,
        requestOptions?.signal,
        async (signal) => {
          const response = await request(options.modelsUrl as string, {
            headers: await resolveHeaders(options.headers),
            signal,
          });
          const value = await readJsonResponse(
            response,
            "codex_models_unavailable",
          );
          return (options.parseModels ?? parseDefaultModels)(value);
        },
      );
    },
    async listSkills(requestOptions) {
      if (!options.skillsUrl) {
        throw new CodexTransportUnsupportedError("skills");
      }
      return runRequestWithTimeout(
        "listSkills",
        requestTimeoutMs,
        requestOptions?.signal,
        async (signal) => {
          const response = await request(options.skillsUrl as string, {
            headers: await resolveHeaders(options.headers),
            signal,
          });
          const value = await readJsonResponse(
            response,
            "codex_skills_unavailable",
          );
          return (options.parseSkills ?? parseDefaultSkills)(value);
        },
      );
    },
    async loadThread({ threadId, conversationId }) {
      if (!options.loadThreadUrl) {
        throw new CodexTransportUnsupportedError("loadThread");
      }
      const url =
        typeof options.loadThreadUrl === "function"
          ? options.loadThreadUrl(threadId, conversationId)
          : options.loadThreadUrl;
      return runRequestWithTimeout(
        "loadThread",
        requestTimeoutMs,
        undefined,
        async (signal) => {
          const response = await request(url, {
            headers: await resolveHeaders(options.headers),
            signal,
          });
          const value = await readJsonResponse(
            response,
            "codex_thread_load_failed",
          );
          const events = value.events;
          if (!Array.isArray(events)) {
            throw new CodexTransportError(
              "codex_thread_invalid_response",
              "Thread response is missing events",
            );
          }
          return events.map(parseAppServerEnvelope);
        },
      );
    },
    async respondToApproval({ requestId, method, decision }) {
      if (!options.approvalUrl) {
        throw new CodexTransportUnsupportedError("approvals");
      }
      await runRequestWithTimeout(
        "respondToApproval",
        requestTimeoutMs,
        undefined,
        async (signal) => {
          const response = await request(options.approvalUrl as string, {
            method: "POST",
            headers: await jsonHeaders(options.headers),
            body: JSON.stringify(
              options.serializeApproval?.(requestId, method, decision) ?? {
                request_id: requestId,
                method,
                decision: defaultSerializeApprovalDecision(method, decision),
              },
            ),
            signal,
          });
          if (!response.ok) {
            throw await responseError(response, "codex_approval_failed");
          }
        },
      );
    },
    async respondToServerRequest({ requestId, method, result }) {
      if (!options.serverRequestUrl) {
        throw new CodexTransportUnsupportedError("serverRequests");
      }
      await runRequestWithTimeout(
        "respondToServerRequest",
        requestTimeoutMs,
        undefined,
        async (signal) => {
          const response = await request(options.serverRequestUrl as string, {
            method: "POST",
            headers: await jsonHeaders(options.headers),
            body: JSON.stringify(
              options.serializeServerRequestResponse?.(
                requestId,
                method,
                result,
              ) ?? {
                request_id: requestId,
                method,
                result,
              },
            ),
            signal,
          });
          if (!response.ok) {
            throw await responseError(response, "codex_server_request_failed");
          }
        },
      );
    },
  };
}

const MAX_BACKGROUND_RECONNECT_DELAY_MS = 30_000;

function computeReconnectDelayMs(
  baseDelayMs: number,
  attempts: number,
  serverRetryMs: number | null,
) {
  if (baseDelayMs === 0) return 0;
  const seed =
    serverRetryMs !== null ? Math.max(baseDelayMs, serverRetryMs) : baseDelayMs;
  const exponent = Math.max(0, attempts - 1);
  const capped = Math.min(
    seed * 2 ** exponent,
    MAX_BACKGROUND_RECONNECT_DELAY_MS,
  );
  const jitter = Math.floor(capped * 0.2 * Math.random());
  return capped + jitter;
}

function normalizeAttemptCount(value: number | undefined, fallback: number) {
  const attempts = value ?? fallback;
  if (!Number.isInteger(attempts) || attempts < 0) {
    throw new CodexTransportError(
      "codex_transport_invalid_reconnect_attempts",
      "backgroundReconnectAttempts must be a non-negative integer",
      { value: attempts },
    );
  }
  return attempts;
}

function resolveBackgroundActiveUrl(
  value: CodexBackgroundTurnEndpoints["activeTurnUrl"],
  conversationId: string,
) {
  return typeof value === "function" ? value(conversationId) : value;
}

function resolveBackgroundEventsUrl(
  value: CodexBackgroundTurnEndpoints["eventsUrl"],
  turnId: string,
  conversationId: string,
  afterSequence: number,
) {
  return typeof value === "function"
    ? value(turnId, conversationId, afterSequence)
    : value;
}

function resolveBackgroundInterruptUrl(
  value: CodexBackgroundTurnEndpoints["interruptUrl"],
  turnId: string,
  conversationId: string,
) {
  return typeof value === "function" ? value(turnId, conversationId) : value;
}

function resolvePairUrl(
  value: string | ((first: string, second: string) => string),
  first: string,
  second: string,
) {
  return typeof value === "function" ? value(first, second) : value;
}

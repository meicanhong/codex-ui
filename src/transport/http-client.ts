import type { CodexJsonObject } from "../core/index.js";
import { asObject } from "../core/json.js";
import { CodexTransportError } from "./types.js";

export type RequestHeaders =
  | HeadersInit
  | (() => HeadersInit | Promise<HeadersInit>);

export type RequestDeadline = {
  signal: AbortSignal;
  race: <T>(promise: Promise<T>) => Promise<T>;
  clearTimer: () => void;
  fail: (error: Error) => void;
  dispose: () => void;
};

export async function resolveHeaders(headers: RequestHeaders | undefined) {
  return typeof headers === "function" ? headers() : headers;
}

export async function jsonHeaders(headers: RequestHeaders | undefined) {
  const result = new Headers(await resolveHeaders(headers));
  if (!result.has("Content-Type")) {
    result.set("Content-Type", "application/json");
  }
  return result;
}

export async function runRequestWithTimeout<T>(
  operation: string,
  timeoutMs: number,
  externalSignal: AbortSignal | undefined,
  request: (signal: AbortSignal) => Promise<T>,
) {
  const deadline = createRequestDeadline(operation, timeoutMs, externalSignal);
  try {
    return await deadline.race(request(deadline.signal));
  } finally {
    deadline.dispose();
  }
}

export function createRequestDeadline(
  operation: string,
  timeoutMs: number,
  externalSignal: AbortSignal | undefined,
): RequestDeadline {
  const controller = new AbortController();
  let rejectInterruption: (error: Error) => void = () => {};
  let interrupted = false;
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  const interruption = new Promise<never>((_resolve, reject) => {
    rejectInterruption = reject;
  });
  interruption.catch(() => {});

  const fail = (error: Error) => {
    if (interrupted) return;
    interrupted = true;
    controller.abort(error);
    rejectInterruption(error);
  };
  const onExternalAbort = () => fail(readAbortReason(externalSignal));

  if (externalSignal?.aborted) onExternalAbort();
  else {
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  }
  if (timeoutMs > 0) {
    timer = globalThis.setTimeout(
      () =>
        fail(
          new CodexTransportError(
            "codex_request_timeout",
            `Codex ${operation} request timed out after ${timeoutMs}ms`,
            { operation, timeoutMs },
          ),
        ),
      timeoutMs,
    );
  }

  const clearTimer = () => {
    if (timer !== undefined) globalThis.clearTimeout(timer);
    timer = undefined;
  };
  return {
    signal: controller.signal,
    race: <T>(promise: Promise<T>) => Promise.race([promise, interruption]),
    clearTimer,
    fail,
    dispose: () => {
      clearTimer();
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

export function readAbortReason(signal: AbortSignal | undefined) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}

export function normalizeTimeout(
  value: number | undefined,
  fallback: number,
  option: string,
  onInvalid?: (message: string, timeout: number) => Error,
) {
  const timeout = value ?? fallback;
  if (!Number.isFinite(timeout) || timeout < 0) {
    const message = `${option} must be a finite non-negative number`;
    throw (
      onInvalid?.(message, timeout) ??
      new CodexTransportError("codex_transport_invalid_timeout", message, {
        option,
        value: timeout,
      })
    );
  }
  return timeout;
}

export async function readJsonResponse(
  response: Response,
  code: string,
): Promise<CodexJsonObject> {
  if (!response.ok) throw await responseError(response, code);
  return readJsonObject(response, code);
}

export async function readJsonObject(
  response: Response,
  code: string,
): Promise<CodexJsonObject> {
  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    throw new CodexTransportError(
      code,
      "Codex endpoint returned invalid JSON",
      error,
    );
  }
  const object = asObject(value);
  if (!object) {
    throw new CodexTransportError(
      code,
      "Codex endpoint returned a non-object response",
    );
  }
  return object;
}

export async function responseError(response: Response, code: string) {
  let details: unknown;
  try {
    details = await response.json();
  } catch {
    details = { status: response.status, statusText: response.statusText };
  }
  return new CodexTransportError(
    code,
    `Codex request failed (${response.status})`,
    details,
  );
}

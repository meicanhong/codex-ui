import { type RequestDeadline, readAbortReason } from "./http-client.js";
import { CodexSseDecoder, type CodexSseFrame } from "./sse-parser.js";
import { CodexTransportError } from "./types.js";

const READER_CANCEL_TIMEOUT_MS = 250;

export async function* readSseFrames(
  body: ReadableStream<Uint8Array>,
  deadline: RequestDeadline,
  idleTimeoutMs: number,
): AsyncGenerator<CodexSseFrame> {
  const decoder = new CodexSseDecoder();
  const reader = body.getReader();
  let reachedStreamEnd = false;
  try {
    while (true) {
      const chunk = await readStreamChunk(reader, deadline, idleTimeoutMs);
      if (chunk.done) {
        reachedStreamEnd = true;
        break;
      }
      for (const frame of decoder.push(chunk.value)) {
        if (deadline.signal.aborted) throw readAbortReason(deadline.signal);
        yield frame;
      }
    }
    for (const frame of decoder.finish({ flushIncomplete: false })) {
      if (deadline.signal.aborted) throw readAbortReason(deadline.signal);
      yield frame;
    }
  } finally {
    if (!reachedStreamEnd) {
      await cancelReaderSafely(reader);
    }
    try {
      reader.releaseLock();
    } catch {
      // Ignore release errors so the original stream failure is not masked.
    }
  }
}

async function cancelReaderSafely(
  reader: ReadableStreamDefaultReader<Uint8Array>,
) {
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  try {
    const cancelPromise = reader.cancel().catch(() => {});
    await Promise.race([
      cancelPromise,
      new Promise<void>((resolve) => {
        timer = globalThis.setTimeout(resolve, READER_CANCEL_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // The underlying fetch stream may already be aborted.
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

async function readStreamChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  deadline: RequestDeadline,
  idleTimeoutMs: number,
) {
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  if (idleTimeoutMs > 0) {
    timer = globalThis.setTimeout(
      () =>
        deadline.fail(
          new CodexTransportError(
            "codex_stream_idle_timeout",
            `Codex stream was idle for ${idleTimeoutMs}ms`,
            { idleTimeoutMs },
          ),
        ),
      idleTimeoutMs,
    );
  }
  try {
    return await deadline.race(reader.read());
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

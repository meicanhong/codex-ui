import type { RequestDeadline } from "./http-client.js";
import { CodexSseDecoder, type CodexSseFrame } from "./sse-parser.js";
import { CodexTransportError } from "./types.js";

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
        yield frame;
      }
    }
    for (const frame of decoder.finish()) {
      yield frame;
    }
  } finally {
    if (!reachedStreamEnd) {
      try {
        await reader.cancel();
      } catch {
        // The underlying fetch stream may already be aborted.
      }
    }
    reader.releaseLock();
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

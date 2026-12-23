import type { CodexAppServerEnvelope, CodexJsonValue } from "../core/index.js";
import { asObject } from "../core/json.js";
import { CodexTransportError } from "./types.js";

export type CodexSseFrame = {
  event: string;
  data: string;
  id: string | null;
  retry: number | null;
};

export type CodexSseDecoderOptions = {
  maxBufferBytes?: number;
};

export type CodexSseFinishOptions = {
  flushIncomplete?: boolean;
};

const DEFAULT_MAX_BUFFER_BYTES = 4 * 1024 * 1024;

export class CodexSseDecoder {
  private readonly decoder = new TextDecoder();
  private readonly maxBufferBytes: number;
  private buffer = "";
  private pendingCarriageReturn = false;

  constructor(options?: CodexSseDecoderOptions) {
    const limit = options?.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    if (!Number.isFinite(limit) || limit <= 0) {
      throw new CodexTransportError(
        "codex_sse_invalid_buffer_limit",
        "maxBufferBytes must be a positive finite number",
        { maxBufferBytes: limit },
      );
    }
    this.maxBufferBytes = limit;
  }

  push(chunk: Uint8Array): CodexSseFrame[] {
    const decoded = this.normalizeChunk(
      this.decoder.decode(chunk, { stream: true }),
      false,
    );
    if (decoded) {
      this.buffer += decoded;
    }
    return this.consume(false);
  }

  finish(options?: CodexSseFinishOptions): CodexSseFrame[] {
    const decoded = this.normalizeChunk(this.decoder.decode(), true);
    if (decoded) {
      this.buffer += decoded;
    }
    return this.consume(options?.flushIncomplete ?? true);
  }

  private normalizeChunk(chunk: string, flush: boolean): string {
    let text = chunk;
    if (this.pendingCarriageReturn) {
      if (text === "" && !flush) return "";
      this.pendingCarriageReturn = false;
      if (!text.startsWith("\n")) {
        text = `\n${text}`;
      }
    }
    if (!flush && text.endsWith("\r")) {
      this.pendingCarriageReturn = true;
      text = text.slice(0, -1);
    }
    return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  }

  private consume(flush: boolean): CodexSseFrame[] {
    const blocks = this.buffer.split("\n\n");
    const trailingBlock = blocks.pop() ?? "";
    this.buffer = flush ? "" : trailingBlock;
    if (flush && trailingBlock) blocks.push(trailingBlock);
    if (!flush && this.buffer.length > this.maxBufferBytes) {
      this.buffer = "";
      this.pendingCarriageReturn = false;
      throw new CodexTransportError(
        "codex_sse_frame_too_large",
        `Codex SSE frame exceeded maximum buffer size of ${this.maxBufferBytes} bytes`,
        { maxBufferBytes: this.maxBufferBytes },
      );
    }
    for (const block of blocks) {
      if (block.length > this.maxBufferBytes) {
        this.buffer = "";
        this.pendingCarriageReturn = false;
        throw new CodexTransportError(
          "codex_sse_frame_too_large",
          `Codex SSE frame exceeded maximum buffer size of ${this.maxBufferBytes} bytes`,
          { maxBufferBytes: this.maxBufferBytes },
        );
      }
    }
    return blocks.flatMap(parseSseBlock);
  }
}

export function parseAppServerEnvelope(
  value: CodexJsonValue,
): CodexAppServerEnvelope {
  const envelope = asObject(value);
  const kind = envelope?.kind;
  const method = envelope?.method;
  const params = asObject(envelope?.params);
  const streamId = envelope?.streamId ?? envelope?.stream_id;
  const sequence = envelope?.sequence;
  const receivedAt = envelope?.receivedAt ?? envelope?.received_at;
  if (
    !envelope ||
    (kind !== "notification" && kind !== "serverRequest") ||
    typeof method !== "string" ||
    !params ||
    (streamId !== undefined && typeof streamId !== "string") ||
    typeof sequence !== "number" ||
    typeof receivedAt !== "number"
  ) {
    throw new CodexTransportError(
      "codex_sse_invalid_envelope",
      "Codex SSE frame does not match the App Server envelope contract",
      envelope,
    );
  }
  const raw = asObject(envelope.raw) ?? envelope;

  if (kind === "serverRequest") {
    const requestId = envelope.requestId ?? envelope.request_id;
    if (typeof requestId !== "string" && typeof requestId !== "number") {
      throw new CodexTransportError(
        "codex_sse_invalid_envelope",
        "Codex server request is missing requestId",
        envelope,
      );
    }
    return {
      kind,
      requestId,
      method,
      params,
      raw,
      sequence,
      receivedAt,
      ...(typeof streamId === "string" ? { streamId } : {}),
    };
  }
  return {
    kind,
    method,
    params,
    raw,
    sequence,
    receivedAt,
    ...(typeof streamId === "string" ? { streamId } : {}),
  };
}

export function parseAppServerEnvelopeFrame(
  frame: CodexSseFrame,
): CodexAppServerEnvelope {
  if (frame.event !== "app_server_event") {
    throw new CodexTransportError(
      "codex_sse_unexpected_event",
      `Unexpected SSE event: ${frame.event}`,
      { event: frame.event },
    );
  }

  let value: CodexJsonValue;
  try {
    value = JSON.parse(frame.data) as CodexJsonValue;
  } catch (error) {
    throw new CodexTransportError(
      "codex_sse_invalid_json",
      "Codex SSE frame contains invalid JSON",
      error,
    );
  }

  return parseAppServerEnvelope(value);
}

function parseSseBlock(block: string): CodexSseFrame[] {
  if (!block.trim()) return [];
  let event = "message";
  let id: string | null = null;
  let retry: number | null = null;
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    const rawValue = separator === -1 ? "" : line.slice(separator + 1);
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;
    if (field === "event") event = value || "message";
    else if (field === "data") data.push(value);
    else if (field === "id") id = value;
    else if (field === "retry" && /^\d+$/.test(value)) retry = Number(value);
  }
  return data.length > 0 ? [{ event, data: data.join("\n"), id, retry }] : [];
}

import {
  type CodexApprovalDecision,
  type CodexAppServerEnvelope,
  type CodexEvent,
  type CodexThreadState,
  selectTurns,
} from "../../core/index.js";

export type TurnRunnerRefs = {
  abortRef: { current: AbortController | null };
  activeTurnIdRef: { current: string | null };
  backgroundTurnIdRef: { current: string | null };
  startingBackgroundTurnRef?: { current: boolean };
  mountedRef: { current: boolean };
};

export type RunTurnStreamOptions = {
  controller: AbortController;
  fallbackThreadId: string | null;
  getState: () => CodexThreadState;
  refs: TurnRunnerRefs;
  dispatch: (event: CodexEvent) => void;
  reportError: (value: unknown) => Error;
  setRunning: (value: boolean) => void;
  setActiveTurnId: (value: string | null) => void;
  startStream: () => Promise<AsyncIterable<CodexAppServerEnvelope>>;
};

export async function runTurnStream({
  controller,
  dispatch,
  fallbackThreadId,
  getState,
  refs,
  reportError,
  setActiveTurnId,
  setRunning,
  startStream,
}: RunTurnStreamOptions): Promise<boolean> {
  try {
    const events = await startStream();
    for await (const event of events) {
      if (
        controller.signal.aborted ||
        refs.abortRef.current !== controller ||
        !refs.mountedRef.current
      ) {
        break;
      }
      if (event.method === "turn/started") {
        const turn = event.params.turn;
        if (turn && typeof turn === "object" && !Array.isArray(turn)) {
          const id = turn.id;
          if (typeof id === "string") {
            refs.activeTurnIdRef.current = id;
            setActiveTurnId(id);
          }
        }
      }
      dispatch(event);
    }
    return true;
  } catch (value) {
    if (
      controller.signal.aborted ||
      isAbortError(value) ||
      refs.abortRef.current !== controller ||
      !refs.mountedRef.current
    ) {
      return true;
    }
    const nextError = reportError(value);
    dispatch({
      kind: "transportError",
      threadId: getState().threadId ?? fallbackThreadId,
      turnId: refs.activeTurnIdRef.current,
      code: readErrorCode(nextError),
      message: nextError.message,
      occurredAt: Date.now(),
    });
    return false;
  } finally {
    if (refs.abortRef.current === controller) {
      refs.abortRef.current = null;
      refs.backgroundTurnIdRef.current = null;
      if (refs.startingBackgroundTurnRef) {
        refs.startingBackgroundTurnRef.current = false;
      }
      refs.activeTurnIdRef.current = null;
      if (refs.mountedRef.current) {
        setRunning(false);
        setActiveTurnId(null);
      }
    }
  }
}

export function findRunningTurnId(state: CodexThreadState) {
  return (
    [...selectTurns(state)]
      .reverse()
      .find((turn) => turn.status === "inProgress")?.id ?? null
  );
}

export function createDefaultId() {
  const runtimeCrypto = globalThis.crypto;
  if (typeof runtimeCrypto?.randomUUID === "function") {
    return runtimeCrypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (typeof runtimeCrypto?.getRandomValues === "function") {
    runtimeCrypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0"));
  return [
    hex.slice(0, 4).join(""),
    hex.slice(4, 6).join(""),
    hex.slice(6, 8).join(""),
    hex.slice(8, 10).join(""),
    hex.slice(10, 16).join(""),
  ].join("-");
}

export function isAbortError(value: unknown) {
  return value instanceof Error && value.name === "AbortError";
}

export function toError(value: unknown) {
  return value instanceof Error ? value : new Error(String(value));
}

export function readErrorCode(error: Error) {
  return "code" in error && typeof error.code === "string"
    ? error.code
    : "codex_transport_error";
}

export function approvalDecisionEquals(
  left: CodexApprovalDecision,
  right: CodexApprovalDecision,
) {
  if (typeof left === "string" || typeof right === "string") {
    return left === right;
  }
  if ("acceptWithExecpolicyAmendment" in left) {
    if (!("acceptWithExecpolicyAmendment" in right)) return false;
    const leftAmendment =
      left.acceptWithExecpolicyAmendment.execpolicy_amendment;
    const rightAmendment =
      right.acceptWithExecpolicyAmendment.execpolicy_amendment;
    return (
      leftAmendment.length === rightAmendment.length &&
      leftAmendment.every((entry, index) => entry === rightAmendment[index])
    );
  }
  if (!("applyNetworkPolicyAmendment" in right)) return false;
  const leftAmendment =
    left.applyNetworkPolicyAmendment.network_policy_amendment;
  const rightAmendment =
    right.applyNetworkPolicyAmendment.network_policy_amendment;
  return (
    leftAmendment.host === rightAmendment.host &&
    leftAmendment.action === rightAmendment.action
  );
}

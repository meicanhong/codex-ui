import type {
  CodexApprovalDecision,
  CodexAppServerEnvelope,
  CodexJsonObject,
  CodexJsonValue,
  CodexModelOption,
  CodexSkillOption,
} from "../core/index.js";
import {
  asObject,
  isStringArray,
  readObjectBoolean,
  readObjectNumber,
  readObjectString,
} from "../core/json.js";
import { isLegacyApprovalRequest } from "../core/protocol-parsers.js";
import { readAbortReason } from "./http-client.js";
import {
  type CodexSseFrame,
  parseAppServerEnvelopeFrame,
} from "./sse-parser.js";
import {
  type CodexBackgroundTurnReference,
  type CodexRuntimeStatus,
  type CodexStartTurnRequest,
  type CodexSteerTurnRequest,
  CodexTransportError,
} from "./types.js";

export function parseTurnFrame(
  frame: CodexSseFrame,
): CodexAppServerEnvelope | null {
  if (frame.event === "app_server_event") {
    return parseAppServerEnvelopeFrame(frame);
  }
  if (frame.event === "completed") return null;
  if (frame.event === "error") {
    let details: unknown = frame.data;
    let code = "codex_turn_failed";
    try {
      details = JSON.parse(frame.data) as unknown;
      const value = asObject(details);
      if (typeof value?.code === "string") code = value.code;
    } catch {
      // Preserve the raw upstream payload as transport error details.
    }
    throw new CodexTransportError(code, `Codex turn failed: ${code}`, details);
  }
  throw new CodexTransportError(
    "codex_sse_unexpected_event",
    `Unexpected SSE event: ${frame.event}`,
    { event: frame.event },
  );
}

export function defaultSerializeStartTurn(
  request: CodexStartTurnRequest,
): CodexJsonObject {
  return {
    conversation_id: request.conversationId,
    message: request.message,
    ...(request.images?.length
      ? {
          images: request.images.map((image) => ({
            url: image.url,
            ...(image.detail ? { detail: image.detail } : {}),
          })),
        }
      : {}),
    ...(request.skills?.length
      ? {
          skills: request.skills.map((skill) => ({
            name: skill.name,
            path: skill.path,
          })),
        }
      : {}),
    protocol_version: 2,
    ...(request.clientTurnId ? { client_turn_id: request.clientTurnId } : {}),
  };
}

export function defaultSerializeSteerTurn(
  request: CodexSteerTurnRequest,
): CodexJsonObject {
  return {
    thread_id: request.threadId,
    expected_turn_id: request.expectedTurnId,
    input: request.input as unknown as CodexJsonValue[],
    ...(request.clientUserMessageId !== undefined
      ? { client_user_message_id: request.clientUserMessageId }
      : {}),
  };
}

export function defaultSerializeApprovalDecision(
  method: string,
  decision: CodexApprovalDecision,
): CodexJsonValue {
  if (!isLegacyApprovalRequest(method)) {
    return decision;
  }
  if (decision === "accept") return "approved";
  if (decision === "acceptForSession") return "approved_for_session";
  if (decision === "decline") return "denied";
  if (decision === "cancel") return "abort";
  if ("acceptWithExecpolicyAmendment" in decision) {
    return {
      approved_execpolicy_amendment: {
        proposed_execpolicy_amendment:
          decision.acceptWithExecpolicyAmendment.execpolicy_amendment,
      },
    };
  }
  return {
    network_policy_amendment: {
      network_policy_amendment:
        decision.applyNetworkPolicyAmendment.network_policy_amendment,
    },
  };
}

export function parseDefaultStatus(value: CodexJsonObject): CodexRuntimeStatus {
  const runtimeReady =
    readObjectBoolean(value, "runtimeReady", "runtime_ready") ?? false;
  const turnsEnabled =
    readObjectBoolean(value, "turnsEnabled", "turns_enabled") ?? false;
  const toolsEnabled =
    readObjectBoolean(value, "toolsEnabled", "tools_enabled") ?? false;
  const rawState = readObjectString(value, "state");
  const state = isRuntimeState(rawState)
    ? rawState
    : runtimeReady && turnsEnabled
      ? "ready"
      : "unavailable";
  return {
    state,
    runtimeReady,
    turnsEnabled,
    toolsEnabled,
    errorCode: readObjectString(value, "errorCode", "error_code"),
    raw: value,
  };
}

export function parseBackgroundTurnReference(
  value: CodexJsonObject,
): CodexBackgroundTurnReference {
  const turnId = readObjectString(value, "turnId", "turn_id");
  const status = readObjectString(value, "status");
  const lastSequence =
    readObjectNumber(value, "lastSequence", "last_sequence") ?? 0;
  if (!turnId || !isBackgroundTurnStatus(status)) {
    throw new CodexTransportError(
      "codex_turn_response_invalid",
      "Codex background turn response is missing its identity or status",
      value,
    );
  }
  return { turnId, status, lastSequence };
}

export function parseDefaultModels(value: CodexJsonObject): CodexModelOption[] {
  const rawModels = value.models ?? value.data;
  if (!Array.isArray(rawModels)) {
    throw new CodexTransportError(
      "codex_models_invalid_response",
      "Codex models response is missing models",
      value,
    );
  }
  const models: CodexModelOption[] = [];
  for (const entry of rawModels) {
    const model = asObject(entry);
    const id = model ? readObjectString(model, "id", "model") : null;
    const modelName = model ? readObjectString(model, "model", "id") : null;
    if (!model || !id || !modelName) continue;
    const displayName =
      readObjectString(model, "displayName", "display_name") ?? modelName;
    const description = readObjectString(model, "description") ?? "";
    const hidden = readObjectBoolean(model, "hidden");
    const isDefault = readObjectBoolean(model, "isDefault", "is_default");
    const defaultReasoningEffort = readObjectString(
      model,
      "defaultReasoningEffort",
      "default_reasoning_effort",
    );
    const rawEfforts =
      model.supportedReasoningEfforts ?? model.supported_reasoning_efforts;
    const supportedReasoningEfforts = Array.isArray(rawEfforts)
      ? rawEfforts.flatMap((effortEntry) => {
          const effort = asObject(effortEntry);
          const reasoningEffort = effort
            ? readObjectString(effort, "reasoningEffort", "reasoning_effort")
            : null;
          if (!effort || !reasoningEffort) return [];
          return [
            {
              reasoningEffort,
              description: readObjectString(effort, "description") ?? "",
            },
          ];
        })
      : undefined;
    const rawModalities = model.inputModalities ?? model.input_modalities;
    const inputModalities = isStringArray(rawModalities)
      ? rawModalities
      : undefined;
    models.push({
      id,
      model: modelName,
      displayName,
      description,
      ...(hidden !== null ? { hidden } : {}),
      ...(isDefault !== null ? { isDefault } : {}),
      ...(defaultReasoningEffort !== null ? { defaultReasoningEffort } : {}),
      ...(supportedReasoningEfforts ? { supportedReasoningEfforts } : {}),
      ...(inputModalities ? { inputModalities } : {}),
      raw: model,
    });
  }
  return models;
}

export function parseDefaultSkills(value: CodexJsonObject): CodexSkillOption[] {
  const rawSkills = value.skills ?? value.data;
  if (!Array.isArray(rawSkills)) {
    throw new CodexTransportError(
      "codex_skills_invalid_response",
      "Codex skills response is missing skills",
      value,
    );
  }
  const flattened: CodexJsonObject[] = [];
  for (const entry of rawSkills) {
    const entryObj = asObject(entry);
    if (!entryObj) continue;
    if (Array.isArray(entryObj.skills)) {
      for (const nested of entryObj.skills) {
        const nestedObj = asObject(nested);
        if (nestedObj) flattened.push(nestedObj);
      }
      continue;
    }
    flattened.push(entryObj);
  }

  const seenPaths = new Set<string>();
  const skills: CodexSkillOption[] = [];
  for (const skill of flattened) {
    const name = readObjectString(skill, "name");
    const path = readObjectString(skill, "path");
    if (!name || !path) continue;
    const enabled = readObjectBoolean(skill, "enabled");
    if (enabled === false) continue;
    if (seenPaths.has(path)) continue;
    seenPaths.add(path);

    const skillInterface = asObject(skill.interface);
    const displayName =
      (skillInterface
        ? readObjectString(skillInterface, "displayName", "display_name")
        : null) ?? readObjectString(skill, "displayName", "display_name");
    const shortDescription =
      (skillInterface
        ? readObjectString(
            skillInterface,
            "shortDescription",
            "short_description",
          )
        : null) ??
      readObjectString(skill, "shortDescription", "short_description");
    const defaultPrompt =
      (skillInterface
        ? readObjectString(skillInterface, "defaultPrompt", "default_prompt")
        : null) ?? readObjectString(skill, "defaultPrompt", "default_prompt");
    const description = readObjectString(skill, "description") ?? "";
    const scope = readObjectString(skill, "scope");
    const pluginId = readObjectString(skill, "pluginId", "plugin_id");
    skills.push({
      name,
      description,
      path,
      ...(displayName !== null ? { displayName } : {}),
      ...(scope !== null ? { scope } : {}),
      ...(enabled !== null ? { enabled } : {}),
      ...(shortDescription !== null ? { shortDescription } : {}),
      ...(defaultPrompt !== null ? { defaultPrompt } : {}),
      ...(pluginId !== null ? { pluginId } : {}),
      raw: skill,
    });
  }
  return skills;
}

export function readFrameSequence(id: string | null, fallback: number) {
  if (id === null) return fallback;
  const value = Number(id);
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function isReconnectableBackgroundError(value: unknown) {
  if (!(value instanceof CodexTransportError)) return true;
  return (
    value.code === "codex_turn_subscription_unavailable" ||
    value.code === "codex_stream_idle_timeout" ||
    value.code === "codex_request_timeout"
  );
}

export async function waitForReconnect(delayMs: number, signal?: AbortSignal) {
  if (signal?.aborted) throw readAbortReason(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = globalThis.setTimeout(done, delayMs);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(readAbortReason(signal));
    };
    function done() {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isBackgroundTurnStatus(
  value: string | null,
): value is CodexBackgroundTurnReference["status"] {
  return (
    value === "queued" ||
    value === "running" ||
    value === "completed" ||
    value === "failed" ||
    value === "interrupted"
  );
}

function isRuntimeState(
  value: string | null,
): value is CodexRuntimeStatus["state"] {
  return (
    value === "disabled" ||
    value === "starting" ||
    value === "ready" ||
    value === "unavailable"
  );
}

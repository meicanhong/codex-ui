import type {
  CodexApprovalDecision,
  CodexAppServerEnvelope,
  CodexJsonObject,
  CodexJsonValue,
  CodexModelOption,
  CodexSkillOption,
  CodexUserInput,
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
  const clientUserMessageId =
    typeof request.clientUserMessageId === "string" &&
    request.clientUserMessageId.trim() !== ""
      ? request.clientUserMessageId
      : undefined;
  return {
    thread_id: request.threadId,
    expected_turn_id: request.expectedTurnId,
    input: request.input.map(serializeUserInput),
    ...(clientUserMessageId !== undefined
      ? { client_user_message_id: clientUserMessageId }
      : {}),
  };
}

function serializeUserInput(input: CodexUserInput): CodexJsonObject {
  switch (input.type) {
    case "text":
      return {
        type: "text",
        text: input.text,
        text_elements: input.text_elements.map((element) => ({
          byteRange: {
            start: element.byteRange.start,
            end: element.byteRange.end,
          },
          placeholder: element.placeholder,
        })),
      };
    case "image":
      return {
        type: "image",
        url: input.url,
        ...(input.detail !== undefined ? { detail: input.detail } : {}),
      };
    case "localImage":
      return {
        type: "localImage",
        path: input.path,
        ...(input.detail !== undefined ? { detail: input.detail } : {}),
      };
    case "skill":
      return {
        type: "skill",
        name: input.name,
        path: input.path,
      };
    case "mention":
      return {
        type: "mention",
        name: input.name,
        path: input.path,
      };
  }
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
    const id = model ? readNonEmptyString(model, "id", "model") : null;
    const modelName = model ? readNonEmptyString(model, "model", "id") : null;
    if (!model || !id || !modelName) continue;
    const displayName =
      readNonEmptyString(model, "displayName", "display_name") ?? modelName;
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
    const hasOwnIdentity =
      readNonEmptyString(entryObj, "name") !== null ||
      readNonEmptyString(entryObj, "path") !== null;
    if (!hasOwnIdentity && Array.isArray(entryObj.skills)) {
      for (const nested of entryObj.skills) {
        const nestedObj = asObject(nested);
        if (nestedObj) flattened.push(nestedObj);
      }
      continue;
    }
    flattened.push(entryObj);
  }

  const byPath = new Map<string, CodexSkillOption>();
  for (const skill of flattened) {
    const name = readNonEmptyString(skill, "name");
    const path = readNonEmptyString(skill, "path");
    if (!name || !path) continue;
    const enabled = readObjectBoolean(skill, "enabled");

    const skillInterface = asObject(skill.interface);
    const displayName =
      (skillInterface
        ? readNonEmptyString(skillInterface, "displayName", "display_name")
        : null) ?? readNonEmptyString(skill, "displayName", "display_name");
    const shortDescription =
      (skillInterface
        ? readNonEmptyString(
            skillInterface,
            "shortDescription",
            "short_description",
          )
        : null) ??
      readNonEmptyString(skill, "shortDescription", "short_description");
    const defaultPrompt =
      (skillInterface
        ? readNonEmptyString(skillInterface, "defaultPrompt", "default_prompt")
        : null) ?? readNonEmptyString(skill, "defaultPrompt", "default_prompt");
    const description = readObjectString(skill, "description") ?? "";
    const scope = readNonEmptyString(skill, "scope");
    const pluginId = readNonEmptyString(skill, "pluginId", "plugin_id");
    const existing = byPath.get(path);
    const merged: CodexSkillOption = existing
      ? {
          ...existing,
          name: existing.name || name,
          description: existing.description || description,
          ...(existing.displayName !== undefined
            ? { displayName: existing.displayName }
            : displayName !== null
              ? { displayName }
              : {}),
          ...(existing.scope !== undefined
            ? { scope: existing.scope }
            : scope !== null
              ? { scope }
              : {}),
          ...(enabled !== null
            ? { enabled }
            : existing.enabled !== undefined
              ? { enabled: existing.enabled }
              : {}),
          ...(existing.shortDescription !== undefined
            ? { shortDescription: existing.shortDescription }
            : shortDescription !== null
              ? { shortDescription }
              : {}),
          ...(existing.defaultPrompt !== undefined
            ? { defaultPrompt: existing.defaultPrompt }
            : defaultPrompt !== null
              ? { defaultPrompt }
              : {}),
          ...(existing.pluginId !== undefined
            ? { pluginId: existing.pluginId }
            : pluginId !== null
              ? { pluginId }
              : {}),
          raw: skill,
        }
      : {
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
        };
    byPath.set(path, merged);
  }
  return Array.from(byPath.values()).filter((skill) => skill.enabled !== false);
}

export function readFrameSequence(id: string | null, fallback: number) {
  if (id === null) return fallback;
  const trimmed = id.trim();
  if (trimmed === "") return fallback;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= 0
    ? Math.max(fallback, value)
    : fallback;
}

export function isReconnectableBackgroundError(value: unknown) {
  if (!(value instanceof CodexTransportError)) return true;
  if (
    value.code === "codex_stream_idle_timeout" ||
    value.code === "codex_request_timeout"
  ) {
    return true;
  }
  if (value.code === "codex_turn_subscription_unavailable") {
    const details = asObject(value.details);
    const status = details ? readObjectNumber(details, "status") : null;
    if (status === null) return true;
    return status === 408 || status === 429 || status >= 500;
  }
  return false;
}

export async function waitForReconnect(delayMs: number, signal?: AbortSignal) {
  if (signal?.aborted) throw readAbortReason(signal);
  if (delayMs <= 0) return;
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

function readNonEmptyString(
  object: CodexJsonObject,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = readObjectString(object, key);
    if (value !== null && value.trim() !== "") return value.trim();
  }
  return null;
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

import type { CodexJsonObject, CodexJsonValue } from "./protocol.js";

export function asObject(value: unknown): CodexJsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as CodexJsonObject)
    : null;
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

export function readString(value: CodexJsonValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

export function readNumber(value: CodexJsonValue | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function readNumberOrNull(
  value: CodexJsonValue | undefined,
): number | null {
  return value === null || value === undefined ? null : readNumber(value);
}

export function readBoolean(value: CodexJsonValue | undefined): boolean | null {
  return typeof value === "boolean" ? value : null;
}

export function readObjectField(
  object: CodexJsonObject,
  key: string,
): CodexJsonObject | null {
  return asObject(object[key]);
}

export function readObjectString(
  object: CodexJsonObject,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const candidate = object[key];
    if (typeof candidate === "string") return candidate;
  }
  return null;
}

export function readObjectNumber(
  object: CodexJsonObject,
  ...keys: string[]
): number | null {
  for (const key of keys) {
    const candidate = object[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function readObjectBoolean(
  object: CodexJsonObject,
  ...keys: string[]
): boolean | null {
  for (const key of keys) {
    const candidate = object[key];
    if (typeof candidate === "boolean") return candidate;
  }
  return null;
}

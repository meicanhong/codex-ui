import type { CodexItemState } from "../core/index.js";
import type { CodexImageInput, CodexSkillInput } from "../transport/index.js";
import { isRenderableImageSource } from "./presentation.js";

export type CodexRetryPayload = {
  message: string;
  images: CodexImageInput[];
  skills: CodexSkillInput[];
};

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (globalThis.navigator?.clipboard?.writeText) {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document !== "undefined") {
    let helper: HTMLTextAreaElement | null = null;
    try {
      helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.opacity = "0";
      document.body.appendChild(helper);
      helper.select();
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      helper?.remove();
    }
  }
  return false;
}

export function extractUserCopyText(
  item: Extract<CodexItemState["item"], { type: "userMessage" }>,
): string {
  return item.content
    .map((part) => {
      switch (part.type) {
        case "text":
          return part.text.trim();
        case "skill":
          return `$${part.name}`;
        case "mention":
          return `@${part.name}`;
        default:
          return "";
      }
    })
    .filter(Boolean)
    .join("\n");
}

export function extractRetryPayload(
  users: readonly CodexItemState[],
): CodexRetryPayload | null {
  const texts: string[] = [];
  const images: CodexImageInput[] = [];
  const skills: CodexSkillInput[] = [];
  const seenSkillPaths = new Set<string>();

  for (const entry of users) {
    if (entry.item.type !== "userMessage") continue;
    for (const part of entry.item.content) {
      if (part.type === "text") {
        const trimmed = part.text.trim();
        if (trimmed) texts.push(trimmed);
      } else if (part.type === "image" && isRenderableImageSource(part.url)) {
        images.push({ url: part.url, detail: part.detail ?? "auto" });
      } else if (part.type === "skill" && !seenSkillPaths.has(part.path)) {
        seenSkillPaths.add(part.path);
        skills.push({ name: part.name, path: part.path });
      }
    }
  }

  const message = texts.join("\n");
  if (!message && images.length === 0 && skills.length === 0) {
    return null;
  }
  return { message, images, skills };
}

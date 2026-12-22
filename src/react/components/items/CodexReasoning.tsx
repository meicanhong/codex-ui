import type { ReactNode } from "react";
import type { CodexItemState } from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import type { CodexMarkdownTone } from "../../presentation.js";
import { ReasoningIcon } from "../icons/Icons.js";

export type CodexReasoningProps = {
  itemState: CodexItemState;
  renderMarkdown?: (text: string, tone: CodexMarkdownTone) => ReactNode;
};

export function CodexReasoning({
  itemState,
  renderMarkdown: renderMarkdownOverride,
}: CodexReasoningProps) {
  const config = useCodexUiConfig({
    renderMarkdown: renderMarkdownOverride,
  });
  const item = itemState.item;
  if (item.type !== "reasoning") return null;
  return (
    <div className="codex-ui-reasoning">
      {item.summary.filter(Boolean).map((summary, index) => (
        <div className="codex-ui-process-row" key={`${item.id}:${index}`}>
          <ReasoningIcon />
          {config.renderMarkdown(summary, "reasoning")}
        </div>
      ))}
    </div>
  );
}

import type { ReactNode } from "react";
import type { CodexItemState } from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import {
  type CodexToolPresentation,
  type CodexUiLabels,
  joinClassNames,
} from "../../presentation.js";
import { Spinner, ToolIcon } from "../icons/Icons.js";
import { getItemDetails, getItemError, ToolDetails } from "./ToolDetails.js";

export type CodexToolCallProps = {
  itemState: CodexItemState;
  labels?: Partial<CodexUiLabels>;
  renderImage?: (source: string, alt: string) => ReactNode;
  getToolPresentation?: (item: CodexItemState) => CodexToolPresentation | null;
};

export function CodexToolCall({
  getToolPresentation: getToolPresentationOverride,
  itemState,
  labels: labelOverrides,
  renderImage: renderImageOverride,
}: CodexToolCallProps) {
  const config = useCodexUiConfig({
    getToolPresentation: getToolPresentationOverride,
    labels: labelOverrides,
    renderImage: renderImageOverride,
  });
  const presentation = config.getToolPresentation(itemState);
  if (!presentation) return null;
  const item = itemState.item;
  const itemError = getItemError(itemState);
  const itemDetails = getItemDetails(itemState);
  const isMcpToolCall = item.type === "mcpToolCall";
  return (
    <div className="codex-ui-process-row codex-ui-tool-row">
      {itemState.lifecycle === "started" ? (
        <Spinner />
      ) : (
        <ToolIcon isMcpToolCall={isMcpToolCall} />
      )}
      <div>
        <div
          className={joinClassNames(
            "codex-ui-tool-heading",
            isMcpToolCall ? "is-inline" : undefined,
          )}
        >
          <span>{presentation.label}</span>
          {presentation.detail ? (
            isMcpToolCall ? (
              <code className="codex-ui-tool-inline-detail">
                {presentation.detail}
              </code>
            ) : (
              <small>{presentation.detail}</small>
            )
          ) : null}
        </div>
        {itemState.progress.map((progress, index) => (
          <small key={`${itemState.id}:progress:${index}`}>{progress}</small>
        ))}
        {itemError ? (
          <div className="codex-ui-tool-error">{itemError}</div>
        ) : null}
        {itemDetails ? (
          <ToolDetails label={config.labels.details} text={itemDetails} />
        ) : null}
        {item.type === "imageGeneration" &&
        isRenderableImageSource(item.result) ? (
          <div className="codex-ui-generated-image">
            {config.renderImage(
              item.result,
              item.revisedPrompt ??
                config.labels.generatedImageAlt ??
                "Generated image",
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function isRenderableImageSource(value: string) {
  return (
    value.startsWith("data:image/") ||
    value.startsWith("blob:") ||
    value.startsWith("https://") ||
    value.startsWith("http://")
  );
}

import type { ReactNode } from "react";
import type { CodexItemState } from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import {
  type CodexToolPresentation,
  type CodexUiLabels,
  defaultToolPresentation,
  formatStepDuration,
  isRenderableImageSource,
  joinClassNames,
} from "../../presentation.js";
import { Spinner, ToolIcon } from "../icons/Icons.js";
import { getItemError } from "./ToolDetails.js";

export type CodexToolCallProps = {
  itemState: CodexItemState;
  labels?: Partial<CodexUiLabels>;
  renderImage?: (source: string, alt: string) => ReactNode;
  getToolPresentation?: (item: CodexItemState) => CodexToolPresentation | null;
  hideGeneratedImage?: boolean;
  hideIcon?: boolean;
};

export function CodexToolCall({
  getToolPresentation: getToolPresentationOverride,
  hideGeneratedImage = false,
  hideIcon = false,
  itemState,
  labels: labelOverrides,
  renderImage: renderImageOverride,
}: CodexToolCallProps) {
  const config = useCodexUiConfig({
    getToolPresentation: getToolPresentationOverride,
    labels: labelOverrides,
    renderImage: renderImageOverride,
  });
  const presentation =
    config.getToolPresentation === defaultToolPresentation
      ? defaultToolPresentation(itemState, config.labels)
      : config.getToolPresentation(itemState);
  if (!presentation) return null;
  const item = itemState.item;
  const itemError = getItemError(itemState);
  const isMcpToolCall = item.type === "mcpToolCall";
  const stepDurationMs = getItemDurationMs(itemState);
  const stepDuration =
    stepDurationMs !== null ? formatStepDuration(stepDurationMs) : "";

  return (
    <div
      className="codex-ui-process-row codex-ui-tool-row"
      data-failed={itemError ? "true" : undefined}
      data-lifecycle={itemState.lifecycle}
    >
      {hideIcon ? null : itemState.lifecycle === "started" ? (
        <Spinner />
      ) : (
        <ToolIcon isMcpToolCall={isMcpToolCall} />
      )}
      <div className="codex-ui-tool-body">
        <div className="codex-ui-tool-header">
          <div
            className={joinClassNames(
              "codex-ui-tool-heading",
              isMcpToolCall ? "is-inline" : undefined,
            )}
          >
            <span className="codex-ui-tool-label">{presentation.label}</span>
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
          {stepDuration ? (
            <span className="codex-ui-step-duration">{stepDuration}</span>
          ) : null}
        </div>
        {itemState.progress.map((progress, index) => (
          <small key={`${itemState.id}:progress:${index}`}>{progress}</small>
        ))}
        {itemError ? (
          <div className="codex-ui-tool-error">{itemError}</div>
        ) : null}
        {!hideGeneratedImage &&
        item.type === "imageGeneration" &&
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

function getItemDurationMs(itemState: CodexItemState): number | null {
  const item = itemState.item;
  if (
    "durationMs" in item &&
    typeof item.durationMs === "number" &&
    Number.isFinite(item.durationMs)
  ) {
    return item.durationMs;
  }
  if (
    itemState.completedAtMs !== null &&
    itemState.startedAtMs !== null &&
    itemState.completedAtMs >= itemState.startedAtMs
  ) {
    return itemState.completedAtMs - itemState.startedAtMs;
  }
  return null;
}

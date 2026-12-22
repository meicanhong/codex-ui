import {
  type CodexErrorRenderContext,
  useCodexUiConfig,
} from "../../context/ui-config-context.js";
import { joinClassNames } from "../../presentation.js";

export type CodexErrorProps = {
  message: string;
  className?: string;
};

export function CodexError({ className, message }: CodexErrorProps) {
  return (
    <div className={joinClassNames("codex-ui-error", className)} role="alert">
      {message}
    </div>
  );
}

export function CodexRenderedError({
  context,
  renderError: renderErrorOverride,
}: {
  context: CodexErrorRenderContext;
  renderError?: (
    context: CodexErrorRenderContext,
  ) => React.ReactNode | undefined;
}) {
  const { renderError } = useCodexUiConfig({
    renderError: renderErrorOverride,
  });
  const custom = renderError?.(context);
  return custom === undefined ? (
    <CodexError message={context.error.message} />
  ) : (
    custom
  );
}

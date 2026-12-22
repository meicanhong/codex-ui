"use client";

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type {
  CodexJsonValue,
  CodexServerRequestState,
} from "../../../core/index.js";
import {
  type CodexThreadController,
  useCodexThread,
} from "../../context/thread-context.js";
import { joinClassNames } from "../../presentation.js";
import { CodexApprovals } from "../approval/CodexApprovals.js";
import {
  CodexComposer,
  type CodexComposerProps,
} from "../composer/CodexComposer.js";
import {
  CodexThreadView,
  type CodexThreadViewProps,
} from "../thread/CodexThreadView.js";

export type CodexChatProps = {
  className?: string;
  composer?: Omit<CodexComposerProps, "className">;
  renderHeader?: (controller: CodexThreadController) => ReactNode | undefined;
  renderServerRequest?: (
    request: CodexServerRequestState,
    respond: (result: CodexJsonValue) => Promise<boolean>,
  ) => ReactNode | undefined;
  thread?: Omit<CodexThreadViewProps, "state" | "className">;
};

export function CodexChat({
  className,
  composer,
  renderHeader,
  renderServerRequest,
  thread,
}: CodexChatProps) {
  const controller = useCodexThread();
  const { running, state } = controller;
  const header = renderHeader?.(controller);
  const scrollRegion = useRef<HTMLDivElement>(null);
  const followOutput = useRef(true);
  const observedScrollHeight = useRef(0);

  const approvalLabels = useMemo(() => {
    if (!thread?.labels && !composer?.labels) return undefined;
    return { ...thread?.labels, ...composer?.labels };
  }, [composer?.labels, thread?.labels]);

  useEffect(() => {
    if (running) followOutput.current = true;
  }, [running]);

  useEffect(() => {
    const region = scrollRegion.current;
    const content = region?.firstElementChild;
    if (!region || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followOutput.current) region.scrollTop = region.scrollHeight;
      observedScrollHeight.current = region.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const region = scrollRegion.current;
    if (!region) return;
    if (followOutput.current && (running || state.turnOrder.length > 0)) {
      region.scrollTop = region.scrollHeight;
    }
    observedScrollHeight.current = region.scrollHeight;
  }, [running, state]);

  return (
    <section className={joinClassNames("codex-ui-chat", className)}>
      {header === undefined || header === null ? null : (
        <div className="codex-ui-header-slot">{header}</div>
      )}
      <div
        aria-busy={running}
        aria-live="polite"
        aria-relevant="additions text"
        className="codex-ui-scroll-region"
        onScroll={(event) => {
          const region = event.currentTarget;
          if (
            followOutput.current &&
            region.scrollHeight > observedScrollHeight.current
          ) {
            return;
          }
          followOutput.current =
            region.scrollHeight - region.scrollTop - region.clientHeight < 48;
          observedScrollHeight.current = region.scrollHeight;
        }}
        ref={scrollRegion}
        role="log"
      >
        <CodexThreadView {...thread} state={state} />
      </div>
      <div className="codex-ui-chat-footer">
        <CodexApprovals
          labels={approvalLabels}
          renderServerRequest={renderServerRequest}
        />
        <CodexComposer {...composer} />
      </div>
    </section>
  );
}

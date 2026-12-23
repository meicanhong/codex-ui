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

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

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
  const programmaticScroll = useRef(false);
  const userInteracting = useRef(false);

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
      if (followOutput.current) {
        programmaticScroll.current = true;
        region.scrollTop = region.scrollHeight;
      }
    });
    observer.observe(content);
    observer.observe(region);
    return () => observer.disconnect();
  }, []);

  useIsomorphicLayoutEffect(() => {
    const region = scrollRegion.current;
    if (!region) return;
    if (followOutput.current && (running || state.turnOrder.length > 0)) {
      programmaticScroll.current = true;
      region.scrollTop = region.scrollHeight;
    }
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
        onPointerDown={() => {
          userInteracting.current = true;
        }}
        onScroll={(event) => {
          const region = event.currentTarget;
          if (programmaticScroll.current && !userInteracting.current) {
            programmaticScroll.current = false;
            return;
          }
          userInteracting.current = false;
          programmaticScroll.current = false;
          followOutput.current =
            region.scrollHeight - region.scrollTop - region.clientHeight < 48;
        }}
        onTouchStart={() => {
          userInteracting.current = true;
        }}
        onWheel={(event) => {
          if (event.deltaY < 0) {
            followOutput.current = false;
            programmaticScroll.current = false;
          }
          userInteracting.current = true;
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

"use client";

import { useEffect, useState } from "react";
import type { CodexTurnState } from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import {
  type CodexUiLabels,
  formatDuration,
  getTurnDuration,
} from "../../presentation.js";
import { ChevronIcon, Spinner } from "../icons/Icons.js";

export type CodexRunStatusProps = {
  turn: CodexTurnState;
  now?: number;
  labels?: Partial<CodexUiLabels>;
};

export function CodexRunStatus({
  labels: labelOverrides,
  now,
  turn,
}: CodexRunStatusProps) {
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (now !== undefined || turn.status !== "inProgress") return;
    setTick(Date.now());
    const timer = globalThis.setInterval(() => setTick(Date.now()), 1000);
    return () => globalThis.clearInterval(timer);
  }, [now, turn.status]);

  const effectiveNow = now !== undefined ? now : tick;
  const duration = formatDuration(getTurnDuration(turn, effectiveNow));
  const statusLabel =
    turn.status === "inProgress"
      ? labels.working(duration)
      : turn.status === "completed"
        ? labels.completed(duration)
        : turn.status === "interrupted"
          ? labels.interrupted(duration)
          : labels.failed(duration);
  return (
    <span className="codex-ui-run-status">
      <span className="codex-ui-run-status-label">{statusLabel}</span>
      {turn.status === "inProgress" ? <Spinner /> : <ChevronIcon />}
    </span>
  );
}

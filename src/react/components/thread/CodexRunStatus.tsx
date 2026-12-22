"use client";

import { useEffect, useState } from "react";
import type { CodexTurnState } from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import {
  type CodexUiLabels,
  formatDuration,
  getTurnDuration,
} from "../../presentation.js";
import { ChevronIcon } from "../icons/Icons.js";

export type CodexRunStatusProps = {
  turn: CodexTurnState;
  now?: number;
  labels?: Partial<CodexUiLabels>;
  stepCount?: number;
  activeLabel?: string | null;
};

export function CodexRunStatus({
  activeLabel,
  labels: labelOverrides,
  now,
  stepCount,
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
  const isRunning = turn.status === "inProgress";

  const statusLabel = isRunning
    ? activeLabel
      ? `${activeLabel} · ${duration}`
      : labels.working(duration)
    : turn.status === "completed"
      ? stepCount && stepCount > 0 && labels.completedSteps
        ? labels.completedSteps(stepCount, duration)
        : labels.completed(duration)
      : turn.status === "interrupted"
        ? labels.interrupted(duration)
        : labels.failed(duration);

  return (
    <span className="codex-ui-run-status" data-status={turn.status}>
      {isRunning ? (
        <span aria-hidden="true" className="codex-ui-run-pulse" />
      ) : (
        <span
          aria-hidden="true"
          className="codex-ui-run-dot"
          data-status={turn.status}
        />
      )}
      <span className="codex-ui-run-status-label">{statusLabel}</span>
      <ChevronIcon />
    </span>
  );
}

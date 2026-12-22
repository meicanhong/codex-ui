"use client";

import type { ReactNode } from "react";
import type {
  CodexAsyncUserInputQuestion,
  CodexItemState,
  CodexTurnState,
} from "../../../core/index.js";
import { useOptionalCodexThreadActions } from "../../context/thread-context.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import type { CodexMarkdownTone, CodexUiLabels } from "../../presentation.js";

export type CodexAgentMessageProps = {
  itemState: CodexItemState;
  turn: CodexTurnState;
  tone?: "commentary" | "answer";
  labels?: Partial<CodexUiLabels>;
  renderMarkdown?: (text: string, tone: CodexMarkdownTone) => ReactNode;
  renderItem?: (
    item: CodexItemState,
    turn: CodexTurnState,
  ) => ReactNode | undefined;
  onSelectQuestion?: (answer: string) => void;
};

export function CodexAgentMessage({
  itemState,
  labels: labelOverrides,
  onSelectQuestion,
  renderItem: renderItemOverride,
  renderMarkdown: renderMarkdownOverride,
  tone = "answer",
  turn,
}: CodexAgentMessageProps) {
  const config = useCodexUiConfig({
    labels: labelOverrides,
    renderItem: renderItemOverride,
    renderMarkdown: renderMarkdownOverride,
  });
  const threadActions = useOptionalCodexThreadActions();
  if (itemState.item.type !== "agentMessage") return null;
  const custom = config.renderItem?.(itemState, turn);
  const item = itemState.item;
  const hasQuestions = Boolean(item.questions && item.questions.length > 0);
  if (custom === undefined && !item.text && !hasQuestions) return null;

  const handleSelectQuestion = (answer: string) => {
    if (onSelectQuestion) {
      onSelectQuestion(answer);
      return;
    }
    if (
      threadActions &&
      !threadActions.running &&
      !threadActions.threadLoading
    ) {
      void threadActions.sendMessage(answer).catch(() => {});
    }
  };

  const questionsDisabled =
    !onSelectQuestion &&
    (!threadActions || threadActions.running || threadActions.threadLoading);

  return (
    <div
      className={
        tone === "commentary"
          ? "codex-ui-agent-message codex-ui-commentary"
          : "codex-ui-agent-message codex-ui-agent-answer"
      }
    >
      {custom !== undefined
        ? custom
        : item.text
          ? config.renderMarkdown(item.text, tone)
          : null}
      {custom === undefined ? (
        <MemoryCitations item={item} label={config.labels.citations} />
      ) : null}
      {custom === undefined && hasQuestions && item.questions ? (
        <AgentQuestions
          disabled={questionsDisabled}
          label={config.labels.followUpQuestions ?? "Follow-up options"}
          onSelect={handleSelectQuestion}
          questions={item.questions}
        />
      ) : null}
    </div>
  );
}

function AgentQuestions({
  disabled,
  label,
  onSelect,
  questions,
}: {
  disabled: boolean;
  label: string;
  onSelect: (answer: string) => void;
  questions: CodexAsyncUserInputQuestion[];
}) {
  return (
    <section aria-label={label} className="codex-ui-agent-questions">
      {questions.map((question, qIndex) => (
        <div
          className="codex-ui-agent-question"
          key={`${question.title}:${qIndex}`}
        >
          {question.options && question.options.length > 0 ? (
            <>
              <div className="codex-ui-agent-question-title">
                {question.title}
              </div>
              <div className="codex-ui-agent-question-options">
                {question.options.map((option) => (
                  <button
                    className="codex-ui-question-option"
                    disabled={disabled}
                    key={option}
                    onClick={() => onSelect(option)}
                    type="button"
                  >
                    {option}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <button
              className="codex-ui-question-option"
              disabled={disabled}
              onClick={() => onSelect(question.title)}
              type="button"
            >
              {question.title}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function MemoryCitations({
  item,
  label,
}: {
  item: Extract<CodexItemState["item"], { type: "agentMessage" }>;
  label: string;
}) {
  const citation = item.memoryCitation;
  if (!citation || citation.entries.length === 0) return null;
  return (
    <details className="codex-ui-memory-citations">
      <summary>{label}</summary>
      <ul>
        {citation.entries.map((entry, index) => (
          <li key={`${entry.path}:${entry.lineStart}:${index}`}>
            <code>{entry.path}</code>
            <span>
              {entry.lineStart === entry.lineEnd
                ? `:${entry.lineStart}`
                : `:${entry.lineStart}-${entry.lineEnd}`}
              {entry.note ? ` · ${entry.note}` : ""}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

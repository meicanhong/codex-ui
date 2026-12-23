"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type {
  CodexJsonObject,
  CodexJsonValue,
  CodexServerRequestState,
  CodexUserInputQuestionOption,
} from "../../../core/index.js";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import type { CodexUiLabels } from "../../presentation.js";

type ParsedUserInputQuestion = {
  id: string;
  header: string;
  question: string;
  isOther: boolean;
  isSecret: boolean;
  options: CodexUserInputQuestionOption[] | null;
};

export type CodexUserInputRequestProps = {
  request: CodexServerRequestState;
  enabled?: boolean;
  labels?: Partial<CodexUiLabels>;
  onRespond: (result: CodexJsonValue) => Promise<boolean>;
};

export function CodexUserInputRequest({
  enabled = true,
  labels: labelOverrides,
  onRespond,
  request,
}: CodexUserInputRequestProps) {
  const { labels } = useCodexUiConfig({ labels: labelOverrides });
  const questions = useMemo(
    () => parseUserInputQuestions(request.params),
    [request.params],
  );
  const [selectedOptions, setSelectedOptions] = useState<
    Record<string, string>
  >({});
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const readOwn = (record: Record<string, string>, key: string): string =>
    (Object.hasOwn(record, key) ? record[key] : undefined) ?? "";

  const hasAnswer = questions.every((question) => {
    const chosen = readOwn(selectedOptions, question.id);
    const rawCustom = readOwn(customValues, question.id);
    const custom = question.isSecret ? rawCustom : rawCustom.trim();
    return Boolean(chosen || custom);
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (
      !enabled ||
      submittingRef.current ||
      questions.length === 0 ||
      !hasAnswer
    ) {
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setFailed(false);

    const answers: Record<string, { answers: string[] }> = Object.create(
      null,
    ) as Record<string, { answers: string[] }>;
    for (const question of questions) {
      const rawCustom = readOwn(customValues, question.id);
      const custom = question.isSecret ? rawCustom : rawCustom.trim();
      const chosen = readOwn(selectedOptions, question.id);
      const values = custom ? [custom] : chosen ? [chosen] : [];
      Object.defineProperty(answers, question.id, {
        value: { answers: values },
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }

    try {
      const ok = await onRespond({ answers });
      if (mountedRef.current && !ok) setFailed(true);
    } catch {
      if (mountedRef.current) setFailed(true);
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  };

  if (questions.length === 0) {
    return (
      <section className="codex-ui-approval-card codex-ui-request-pending">
        <strong>{labels.userInputTitle ?? labels.approvalTitle}</strong>
        <p>{labels.serverRequestPending(request.method)}</p>
      </section>
    );
  }

  return (
    <section
      aria-busy={submitting}
      className="codex-ui-approval-card codex-ui-user-input-card"
      data-status="pending"
    >
      <form
        className="codex-ui-user-input-form"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <strong>{labels.userInputTitle ?? "Codex needs your input"}</strong>
        {questions.map((question) => {
          const selected = readOwn(selectedOptions, question.id);
          const customValue = readOwn(customValues, question.id);
          const showCustomInput =
            !question.options ||
            question.options.length === 0 ||
            question.isOther;
          return (
            <div className="codex-ui-user-input-question" key={question.id}>
              {question.header ? (
                <div className="codex-ui-user-input-header">
                  {question.header}
                </div>
              ) : null}
              <p className="codex-ui-user-input-prompt">{question.question}</p>
              {question.options && question.options.length > 0 ? (
                <div className="codex-ui-user-input-options">
                  {question.options.map((option) => {
                    const isSelected =
                      selected === option.label && !customValue.trim();
                    return (
                      <button
                        aria-pressed={isSelected}
                        className={`codex-ui-user-input-option${isSelected ? " is-selected" : ""}`}
                        disabled={!enabled || submitting}
                        key={option.label}
                        onClick={() => {
                          if (failed) setFailed(false);
                          setSelectedOptions((current) => ({
                            ...current,
                            [question.id]: option.label,
                          }));
                          setCustomValues((current) => ({
                            ...current,
                            [question.id]: "",
                          }));
                        }}
                        type="button"
                      >
                        <span className="codex-ui-user-input-option-label">
                          {option.label}
                        </span>
                        {option.description ? (
                          <span className="codex-ui-user-input-option-description">
                            {option.description}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {showCustomInput ? (
                <input
                  aria-label={question.question}
                  className="codex-ui-user-input-field"
                  disabled={!enabled || submitting}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    if (failed) setFailed(false);
                    setCustomValues((current) => ({
                      ...current,
                      [question.id]: nextValue,
                    }));
                    if (
                      question.isSecret
                        ? nextValue.length > 0
                        : nextValue.trim()
                    ) {
                      setSelectedOptions((current) => {
                        const copy = { ...current };
                        delete copy[question.id];
                        return copy;
                      });
                    }
                  }}
                  placeholder={
                    labels.userInputCustomPlaceholder ?? "Type your answer..."
                  }
                  type={question.isSecret ? "password" : "text"}
                  value={customValue}
                />
              ) : null}
            </div>
          );
        })}
        {!enabled ? <p>{labels.approvalUnavailable}</p> : null}
        {failed ? (
          <p className="codex-ui-approval-error" role="alert">
            {labels.userInputFailed ??
              "Your answer could not be sent. Try again."}
          </p>
        ) : null}
        {enabled ? (
          <div className="codex-ui-approval-actions">
            <button
              className="codex-ui-approval-action"
              data-primary="true"
              disabled={submitting || !hasAnswer}
              type="submit"
            >
              {labels.userInputSubmit ?? "Submit"}
            </button>
          </div>
        ) : null}
      </form>
    </section>
  );
}

function parseUserInputQuestions(
  params: CodexJsonObject,
): ParsedUserInputQuestion[] {
  const raw = params.questions;
  if (!Array.isArray(raw)) return [];
  const parsed: ParsedUserInputQuestion[] = [];
  const seenIds = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const questionText =
      typeof entry.question === "string" ? entry.question : "";
    if (!questionText) continue;
    const id =
      typeof entry.id === "string" && entry.id.length > 0
        ? entry.id
        : `question-${index}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const header = typeof entry.header === "string" ? entry.header : "";
    const isOther = entry.isOther === true;
    const isSecret = entry.isSecret === true;
    let options: CodexUserInputQuestionOption[] | null = null;
    if (Array.isArray(entry.options)) {
      const list: CodexUserInputQuestionOption[] = [];
      for (const option of entry.options) {
        if (
          option &&
          typeof option === "object" &&
          !Array.isArray(option) &&
          typeof option.label === "string"
        ) {
          list.push({
            label: option.label,
            description:
              typeof option.description === "string" ? option.description : "",
          });
        }
      }
      options = list.length > 0 ? list : null;
    }
    parsed.push({
      id,
      header,
      question: questionText,
      isOther,
      isSecret,
      options,
    });
  }
  return parsed;
}

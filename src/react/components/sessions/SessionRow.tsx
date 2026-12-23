"use client";

import { type FormEvent, memo, useEffect, useRef, useState } from "react";
import type { CodexSession } from "../../../transport/index.js";
import type { CodexSessionLabels } from "../../presentation.js";
import { SessionIcon } from "../icons/Icons.js";

const sessionTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export type SessionRowProps = {
  session: CodexSession;
  active: boolean;
  actionsOpen: boolean;
  labels: CodexSessionLabels;
  disabled?: boolean;
  renaming?: boolean;
  deletePending: boolean;
  onSelect?: () => void;
  setRenaming?: () => void;
  onRename?: (title: string) => void;
  onArchive?: () => void;
  onRestore?: () => void;
  onDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onToggleActions: () => void;
};

export const SessionRow = memo(function SessionRow(props: SessionRowProps) {
  const [title, setTitle] = useState(props.session.title);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (props.renaming) {
      renameInputRef.current?.focus();
    } else {
      setTitle(props.session.title);
    }
  }, [props.renaming, props.session.title]);

  const submitRename = (event: FormEvent) => {
    event.preventDefault();
    if (props.disabled) return;
    props.onRename?.(title);
  };

  return (
    <div className={`codex-ui-session-row${props.active ? " is-active" : ""}`}>
      {props.renaming ? (
        <form className="codex-ui-session-rename" onSubmit={submitRename}>
          <input
            aria-label={props.labels.rename}
            disabled={props.disabled}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            ref={renameInputRef}
            value={title}
          />
          <button
            className="codex-ui-session-save"
            disabled={props.disabled}
            type="submit"
          >
            {props.labels.save}
          </button>
        </form>
      ) : (
        <div className="codex-ui-session-row-main">
          <button
            aria-current={props.active ? "true" : undefined}
            className="codex-ui-session-main"
            disabled={!props.onSelect || props.disabled}
            onClick={props.onSelect}
            type="button"
          >
            <SessionIcon name="history" />
            <span className="codex-ui-session-copy">
              <span className="codex-ui-session-title">
                {props.session.title}
              </span>
              <span className="codex-ui-session-preview">
                {formatSessionTime(props.session.updatedAt)}
                {props.session.preview ? ` · ${props.session.preview}` : ""}
              </span>
            </span>
          </button>
          <button
            aria-expanded={props.actionsOpen}
            aria-label={`${props.labels.moreActions}: ${props.session.title}`}
            className="codex-ui-session-more"
            disabled={props.disabled}
            onClick={props.onToggleActions}
            type="button"
          >
            <SessionIcon name="more" />
          </button>
        </div>
      )}
      {props.deletePending ? (
        <div className="codex-ui-session-confirm">
          <span>{props.labels.deletePrompt}</span>
          <div className="codex-ui-session-confirm-actions">
            <button
              className="codex-ui-session-action"
              disabled={props.disabled}
              onClick={props.onCancelDelete}
              type="button"
            >
              {props.labels.cancel}
            </button>
            <button
              className="codex-ui-session-action is-danger"
              disabled={props.disabled}
              onClick={props.onConfirmDelete}
              type="button"
            >
              {props.labels.confirmDelete}
            </button>
          </div>
        </div>
      ) : props.actionsOpen ? (
        <div className="codex-ui-session-actions">
          {props.setRenaming ? (
            <button
              className="codex-ui-session-action"
              disabled={props.disabled}
              onClick={props.setRenaming}
              type="button"
            >
              {props.labels.rename}
            </button>
          ) : null}
          {props.onArchive ? (
            <button
              className="codex-ui-session-action"
              disabled={props.disabled}
              onClick={props.onArchive}
              type="button"
            >
              {props.labels.archive}
            </button>
          ) : null}
          {props.onRestore ? (
            <button
              className="codex-ui-session-action"
              disabled={props.disabled}
              onClick={props.onRestore}
              type="button"
            >
              {props.labels.restore}
            </button>
          ) : null}
          <button
            className="codex-ui-session-action is-danger"
            disabled={props.disabled}
            onClick={props.onDelete}
            type="button"
          >
            {props.labels.delete}
          </button>
        </div>
      ) : null}
    </div>
  );
});

function formatSessionTime(timestamp: number) {
  return sessionTimeFormatter.format(new Date(timestamp));
}

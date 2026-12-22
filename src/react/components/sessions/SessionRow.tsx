"use client";

import { type FormEvent, useEffect, useState } from "react";
import type { CodexSession } from "../../../transport/index.js";
import type { CodexSessionLabels } from "../../presentation.js";
import { SessionIcon } from "../icons/Icons.js";

export type SessionRowProps = {
  session: CodexSession;
  active: boolean;
  actionsOpen: boolean;
  labels: CodexSessionLabels;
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

export function SessionRow(props: SessionRowProps) {
  const [title, setTitle] = useState(props.session.title);

  useEffect(() => {
    if (!props.renaming) {
      setTitle(props.session.title);
    }
  }, [props.renaming, props.session.title]);

  const submitRename = (event: FormEvent) => {
    event.preventDefault();
    props.onRename?.(title);
  };

  return (
    <div className={`codex-ui-session-row${props.active ? " is-active" : ""}`}>
      {props.renaming ? (
        <form className="codex-ui-session-rename" onSubmit={submitRename}>
          <input
            aria-label={props.labels.rename}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            value={title}
          />
          <button className="codex-ui-session-save" type="submit">
            {props.labels.save}
          </button>
        </form>
      ) : (
        <div className="codex-ui-session-row-main">
          <button
            className="codex-ui-session-main"
            disabled={!props.onSelect}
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
              onClick={props.onCancelDelete}
              type="button"
            >
              {props.labels.cancel}
            </button>
            <button
              className="codex-ui-session-action is-danger"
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
              onClick={props.setRenaming}
              type="button"
            >
              {props.labels.rename}
            </button>
          ) : null}
          {props.onArchive ? (
            <button
              className="codex-ui-session-action"
              onClick={props.onArchive}
              type="button"
            >
              {props.labels.archive}
            </button>
          ) : null}
          {props.onRestore ? (
            <button
              className="codex-ui-session-action"
              onClick={props.onRestore}
              type="button"
            >
              {props.labels.restore}
            </button>
          ) : null}
          <button
            className="codex-ui-session-action is-danger"
            onClick={props.onDelete}
            type="button"
          >
            {props.labels.delete}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function formatSessionTime(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

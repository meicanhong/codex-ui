"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useCodexSessions } from "../../context/session-context.js";
import { useCodexThreadActions } from "../../context/thread-context.js";
import {
  type CodexSessionLabels,
  defaultCodexSessionLabels,
  joinClassNames,
} from "../../presentation.js";
import { SessionIcon } from "../icons/Icons.js";
import { SessionRow } from "./SessionRow.js";

export type CodexSessionSwitcherProps = {
  className?: string;
  labels?: Partial<CodexSessionLabels>;
  triggerVariant?: "title" | "icon";
};

export function CodexSessionSwitcher({
  className,
  labels: labelOverrides,
  triggerVariant = "title",
}: CodexSessionSwitcherProps) {
  const controller = useCodexSessions();
  const thread = useCodexThreadActions();
  const labels = { ...defaultCodexSessionLabels, ...labelOverrides };
  const [open, setOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const active = controller.sessions.filter((session) => !session.archived);
  const archived = controller.sessions.filter((session) => session.archived);
  const switchBlocked =
    thread.running && thread.capabilities.backgroundTurns !== true;
  const actionsDisabled = controller.mutating || controller.loading;

  const closeDrawer = useCallback(() => {
    setOpen(false);
    setActionsId(null);
    setRenamingId(null);
    setDeleteId(null);
  }, []);

  useEffect(() => {
    if (open) {
      closeButtonRef.current?.focus();
    } else if (wasOpenRef.current) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (renamingId !== null) {
        event.preventDefault();
        event.stopPropagation();
        setRenamingId(null);
        return;
      }
      if (deleteId !== null) {
        event.preventDefault();
        event.stopPropagation();
        setDeleteId(null);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      closeDrawer();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [closeDrawer, deleteId, open, renamingId]);

  return (
    <div className={joinClassNames("codex-ui-session-switcher", className)}>
      <button
        aria-expanded={open}
        aria-label={triggerVariant === "icon" ? labels.sessions : undefined}
        className={`codex-ui-session-trigger is-${triggerVariant}`}
        disabled={controller.loading}
        onClick={() => setOpen((value) => !value)}
        ref={triggerRef}
        type="button"
      >
        {triggerVariant === "icon" ? (
          <SessionIcon name="menu" />
        ) : (
          <>
            <span className="codex-ui-session-trigger-title">
              {controller.activeSession?.title ?? labels.sessions}
            </span>
            <SessionIcon name="chevron" />
          </>
        )}
      </button>
      {open ? (
        <div className="codex-ui-session-layer">
          <aside
            aria-label={labels.sessions}
            className="codex-ui-session-drawer"
          >
            <header className="codex-ui-session-drawer-header">
              <div className="codex-ui-session-drawer-title">
                <strong>{labels.sessions}</strong>
                <span>
                  {labels.recent.replace("{count}", String(active.length))}
                </span>
              </div>
              <button
                aria-label={labels.close}
                className="codex-ui-session-close"
                onClick={closeDrawer}
                ref={closeButtonRef}
                type="button"
              >
                <SessionIcon name="close" />
              </button>
            </header>
            <div className="codex-ui-session-drawer-body">
              <button
                className="codex-ui-session-new"
                disabled={actionsDisabled || switchBlocked}
                onClick={() =>
                  void controller.createSession().then((created) => {
                    if (created) closeDrawer();
                  })
                }
                type="button"
              >
                <SessionIcon name="compose" />
                {labels.newSession}
              </button>
              {switchBlocked ? (
                <p className="codex-ui-session-notice">{labels.busy}</p>
              ) : null}
              {controller.error ? (
                <p className="codex-ui-session-error" role="alert">
                  {controller.error.message}
                </p>
              ) : null}
              <div className="codex-ui-session-list">
                {active.length ? (
                  active.map((session) => (
                    <SessionRow
                      actionsOpen={actionsId === session.id}
                      active={session.id === controller.activeSession?.id}
                      deletePending={deleteId === session.id}
                      disabled={actionsDisabled}
                      key={session.id}
                      labels={labels}
                      onArchive={() => {
                        setActionsId(null);
                        setDeleteId(null);
                        void controller.archiveSession(session.id);
                      }}
                      onCancelDelete={() => setDeleteId(null)}
                      onConfirmDelete={() => {
                        setActionsId(null);
                        setDeleteId(null);
                        void controller.deleteSession(session.id);
                      }}
                      onDelete={() => setDeleteId(session.id)}
                      onRename={(title) => {
                        setRenamingId(null);
                        setActionsId(null);
                        void controller.renameSession(session.id, title);
                      }}
                      onSelect={() => {
                        void controller
                          .switchSession(session.id)
                          .then((switched) => {
                            if (switched) closeDrawer();
                          });
                      }}
                      onToggleActions={() =>
                        setActionsId((current) =>
                          current === session.id ? null : session.id,
                        )
                      }
                      renaming={renamingId === session.id}
                      session={session}
                      setRenaming={() => {
                        setDeleteId(null);
                        setRenamingId(session.id);
                      }}
                    />
                  ))
                ) : (
                  <p className="codex-ui-session-empty">{labels.empty}</p>
                )}
                {archived.length ? (
                  <>
                    <div className="codex-ui-session-section">
                      {labels.archived}
                    </div>
                    {archived.map((session) => (
                      <SessionRow
                        actionsOpen={actionsId === session.id}
                        active={false}
                        deletePending={deleteId === session.id}
                        disabled={actionsDisabled}
                        key={session.id}
                        labels={labels}
                        onCancelDelete={() => setDeleteId(null)}
                        onConfirmDelete={() => {
                          setActionsId(null);
                          setDeleteId(null);
                          void controller.deleteSession(session.id);
                        }}
                        onDelete={() => setDeleteId(session.id)}
                        onRestore={() => {
                          setActionsId(null);
                          setDeleteId(null);
                          void controller.unarchiveSession(session.id);
                        }}
                        onToggleActions={() =>
                          setActionsId((current) =>
                            current === session.id ? null : session.id,
                          )
                        }
                        session={session}
                      />
                    ))}
                  </>
                ) : null}
              </div>
            </div>
          </aside>
          <button
            aria-label={labels.close}
            className="codex-ui-session-backdrop"
            onClick={closeDrawer}
            tabIndex={-1}
            type="button"
          />
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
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
  const active = controller.sessions.filter((session) => !session.archived);
  const archived = controller.sessions.filter((session) => session.archived);
  const switchBlocked =
    thread.running && thread.capabilities.backgroundTurns !== true;

  const closeDrawer = () => {
    setOpen(false);
    setActionsId(null);
    setRenamingId(null);
    setDeleteId(null);
  };

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setActionsId(null);
        setRenamingId(null);
        setDeleteId(null);
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className={joinClassNames("codex-ui-session-switcher", className)}>
      <button
        aria-expanded={open}
        aria-label={triggerVariant === "icon" ? labels.sessions : undefined}
        className={`codex-ui-session-trigger is-${triggerVariant}`}
        disabled={controller.loading}
        onClick={() => setOpen((value) => !value)}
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
                type="button"
              >
                <SessionIcon name="close" />
              </button>
            </header>
            <div className="codex-ui-session-drawer-body">
              <button
                className="codex-ui-session-new"
                disabled={controller.mutating || switchBlocked}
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
                      key={session.id}
                      labels={labels}
                      onArchive={() =>
                        void controller.archiveSession(session.id)
                      }
                      onCancelDelete={() => setDeleteId(null)}
                      onConfirmDelete={() =>
                        void controller.deleteSession(session.id)
                      }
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
                        key={session.id}
                        labels={labels}
                        onCancelDelete={() => setDeleteId(null)}
                        onConfirmDelete={() =>
                          void controller.deleteSession(session.id)
                        }
                        onDelete={() => setDeleteId(session.id)}
                        onRestore={() =>
                          void controller.unarchiveSession(session.id)
                        }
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
            type="button"
          />
        </div>
      ) : null}
    </div>
  );
}

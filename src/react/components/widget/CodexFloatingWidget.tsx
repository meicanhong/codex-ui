"use client";

import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  selectPendingApprovals,
  selectPendingServerRequests,
} from "../../../core/index.js";
import { useOptionalCodexSessions } from "../../context/session-context.js";
import {
  useCodexThreadActions,
  useCodexThreadState,
} from "../../context/thread-context.js";
import {
  CodexUiConfigProvider,
  useCodexUiConfig,
} from "../../context/ui-config-context.js";
import {
  type CodexUiLabels,
  defaultCodexUiLabels,
  joinClassNames,
  zhCNCodexLabels,
} from "../../presentation.js";
import { CodexChat, type CodexChatProps } from "../chat/CodexChat.js";
import { SessionIcon, WidgetIcon } from "../icons/Icons.js";
import {
  CodexSessionSwitcher,
  type CodexSessionSwitcherProps,
} from "../sessions/CodexSessionSwitcher.js";

export type CodexFloatingWidgetMode = "popover" | "drawer";
export type CodexFloatingWidgetPosition = "bottom-right" | "bottom-left";
export type CodexFloatingWidgetLocale = "zh-CN" | "en";
export type CodexFloatingWidgetTheme = "light" | "dark" | "auto";

export type CodexFloatingWidgetLauncherInfo = {
  open: boolean;
  running: boolean;
  pendingCount: number;
  toggle: () => void;
};

export type CodexFloatingWidgetProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  mode?: CodexFloatingWidgetMode;
  defaultMode?: CodexFloatingWidgetMode;
  onModeChange?: (mode: CodexFloatingWidgetMode) => void;
  position?: CodexFloatingWidgetPosition;
  theme?: CodexFloatingWidgetTheme;
  title?: string;
  subtitle?: string;
  locale?: CodexFloatingWidgetLocale;
  showSessionSwitcher?: boolean;
  chatProps?: Omit<CodexChatProps, "renderHeader">;
  sessionSwitcherProps?: Omit<CodexSessionSwitcherProps, "triggerVariant">;
  className?: string;
  renderLauncher?: (info: CodexFloatingWidgetLauncherInfo) => ReactNode;
};

type WidgetCopy = {
  defaultTitle: string;
  openAssistant: string;
  closeAssistant: string;
  newSession: string;
  switchToDrawer: string;
  switchToPopover: string;
  runningLabel: string;
  pendingActions: (count: number) => string;
};

const WIDGET_COPY: Record<CodexFloatingWidgetLocale, WidgetCopy> = {
  en: {
    defaultTitle: "Codex Assistant",
    openAssistant: "Open Codex Assistant",
    closeAssistant: "Close Codex Assistant",
    newSession: "New session",
    switchToDrawer: "Expand to side drawer",
    switchToPopover: "Collapse to floating popover",
    runningLabel: "Running",
    pendingActions: (count) => `${count} pending actions`,
  },
  "zh-CN": {
    defaultTitle: "Codex 助手",
    openAssistant: "打开 Codex 助手",
    closeAssistant: "关闭 Codex 助手",
    newSession: "新建会话",
    switchToDrawer: "切换为侧边抽屉",
    switchToPopover: "切换为悬浮窗",
    runningLabel: "运行中",
    pendingActions: (count) => `${count} 项待处理`,
  },
};

export function CodexFloatingWidget({
  chatProps,
  className,
  defaultMode = "popover",
  defaultOpen = false,
  locale = "en",
  mode: controlledMode,
  onModeChange,
  onOpenChange,
  open: controlledOpen,
  position = "bottom-right",
  renderLauncher,
  sessionSwitcherProps,
  showSessionSwitcher,
  subtitle,
  theme = "light",
  title,
}: CodexFloatingWidgetProps) {
  const { capabilities, running } = useCodexThreadActions();
  const state = useCodexThreadState();
  const sessionController = useOptionalCodexSessions();
  const inheritedConfig = useCodexUiConfig();

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const [uncontrolledMode, setUncontrolledMode] =
    useState<CodexFloatingWidgetMode>(defaultMode);
  const panelRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(defaultOpen);

  const isOpen = controlledOpen ?? uncontrolledOpen;
  const currentMode = controlledMode ?? uncontrolledMode;

  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );

  const setMode = useCallback(
    (next: CodexFloatingWidgetMode) => {
      if (controlledMode === undefined) {
        setUncontrolledMode(next);
      }
      onModeChange?.(next);
    },
    [controlledMode, onModeChange],
  );

  const toggle = useCallback(() => {
    setOpen(!isOpen);
  }, [isOpen, setOpen]);

  const toggleMode = useCallback(() => {
    setMode(currentMode === "popover" ? "drawer" : "popover");
  }, [currentMode, setMode]);

  const pendingCount = useMemo(() => {
    const approvals = selectPendingApprovals(state);
    const approvalIds = new Set(
      approvals.map((entry) => String(entry.requestId)),
    );
    const otherRequests = selectPendingServerRequests(state).filter(
      (entry) => !approvalIds.has(String(entry.requestId)),
    );
    return approvals.length + otherRequests.length;
  }, [state]);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      panelRef.current?.focus();
    } else if (!isOpen && wasOpenRef.current) {
      launcherRef.current?.focus();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        event.defaultPrevented
      ) {
        return;
      }
      if (
        panelRef.current?.querySelector(".codex-ui-session-layer") ||
        document.querySelector(".codex-ui-lightbox")
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, setOpen]);

  const copy = WIDGET_COPY[locale];
  const resolvedTitle = title ?? copy.defaultTitle;
  const shouldShowSessionSwitcher =
    (showSessionSwitcher ?? true) && sessionController !== null;
  const newSessionDisabled =
    !sessionController ||
    sessionController.mutating ||
    (running && capabilities.backgroundTurns !== true);

  const mergedSessionLabels = useMemo(() => {
    const localeLabels =
      locale === "zh-CN" ? zhCNCodexLabels.session : undefined;
    if (!localeLabels && !sessionSwitcherProps?.labels) return undefined;
    return { ...localeLabels, ...sessionSwitcherProps?.labels };
  }, [locale, sessionSwitcherProps?.labels]);

  const localeUiLabels = useMemo<Partial<CodexUiLabels> | undefined>(() => {
    if (locale !== "zh-CN") return undefined;
    const inheritedLabels = inheritedConfig.labels;
    const fallback: Partial<CodexUiLabels> = {};
    for (const [key, value] of Object.entries(zhCNCodexLabels.ui)) {
      const labelKey = key as keyof CodexUiLabels;
      if (labelKey === "toolActions") {
        const inheritedActions = inheritedLabels.toolActions;
        const zhActions = zhCNCodexLabels.ui.toolActions;
        if (zhActions) {
          fallback.toolActions = inheritedActions
            ? { ...zhActions, ...inheritedActions }
            : zhActions;
        }
        continue;
      }
      if (inheritedLabels[labelKey] === defaultCodexUiLabels[labelKey]) {
        (fallback as Record<string, unknown>)[labelKey] = value;
      }
    }
    return fallback;
  }, [inheritedConfig.labels, locale]);

  const newSessionLabel = mergedSessionLabels?.newSession ?? copy.newSession;

  const widgetHeader = (
    <header className="codex-ui-widget-header">
      <div className="codex-ui-widget-header-start">
        {shouldShowSessionSwitcher ? (
          <CodexSessionSwitcher
            {...sessionSwitcherProps}
            labels={mergedSessionLabels}
            triggerVariant="icon"
          />
        ) : null}
        <div className="codex-ui-widget-heading">
          <div className="codex-ui-widget-title-row">
            <strong className="codex-ui-widget-title">{resolvedTitle}</strong>
            {running ? (
              <output
                aria-label={copy.runningLabel}
                className="codex-ui-widget-status-dot"
                title={copy.runningLabel}
              />
            ) : null}
          </div>
          {subtitle ? (
            <span className="codex-ui-widget-subtitle">{subtitle}</span>
          ) : null}
        </div>
      </div>
      <div className="codex-ui-widget-header-actions">
        {shouldShowSessionSwitcher ? (
          <button
            aria-label={newSessionLabel}
            className="codex-ui-widget-icon-btn"
            disabled={newSessionDisabled}
            onClick={() => void sessionController.createSession()}
            title={newSessionLabel}
            type="button"
          >
            <SessionIcon name="compose" />
          </button>
        ) : null}
        <button
          aria-label={
            currentMode === "popover"
              ? copy.switchToDrawer
              : copy.switchToPopover
          }
          className="codex-ui-widget-icon-btn"
          onClick={toggleMode}
          title={
            currentMode === "popover"
              ? copy.switchToDrawer
              : copy.switchToPopover
          }
          type="button"
        >
          <WidgetIcon name={currentMode === "popover" ? "drawer" : "popover"} />
        </button>
        <button
          aria-label={copy.closeAssistant}
          className="codex-ui-widget-icon-btn"
          onClick={() => setOpen(false)}
          title={copy.closeAssistant}
          type="button"
        >
          <WidgetIcon name="close" />
        </button>
      </div>
    </header>
  );

  const chatContent = (
    <CodexChat
      {...chatProps}
      className={joinClassNames("codex-ui-widget-chat", chatProps?.className)}
      renderHeader={() => widgetHeader}
    />
  );

  const launcherBaseLabel = isOpen ? copy.closeAssistant : copy.openAssistant;
  const launcherAriaLabel =
    pendingCount > 0
      ? `${launcherBaseLabel} (${copy.pendingActions(pendingCount)})`
      : launcherBaseLabel;

  const launcherNode = renderLauncher ? (
    renderLauncher({ open: isOpen, running, pendingCount, toggle })
  ) : (
    <button
      aria-expanded={isOpen}
      aria-label={launcherAriaLabel}
      className="codex-ui-widget-launcher"
      data-open={isOpen ? "true" : "false"}
      data-running={running ? "true" : "false"}
      onClick={toggle}
      ref={launcherRef}
      type="button"
    >
      <WidgetIcon name={isOpen ? "close" : "chat"} />
      {running ? (
        <span aria-hidden="true" className="codex-ui-widget-pulse" />
      ) : null}
      {pendingCount > 0 ? (
        <span
          aria-hidden="true"
          className="codex-ui-widget-badge"
          title={copy.pendingActions(pendingCount)}
        >
          {pendingCount > 99 ? "99+" : pendingCount}
        </span>
      ) : null}
    </button>
  );

  return (
    <div
      className={joinClassNames("codex-ui-widget", className)}
      data-mode={currentMode}
      data-open={isOpen ? "true" : "false"}
      data-position={position}
      data-running={running ? "true" : "false"}
      data-theme={theme}
    >
      {isOpen ? (
        <div
          aria-label={resolvedTitle}
          className="codex-ui-widget-panel"
          data-mode={currentMode}
          ref={panelRef}
          role="dialog"
          tabIndex={-1}
        >
          {localeUiLabels ? (
            <CodexUiConfigProvider labels={localeUiLabels}>
              {chatContent}
            </CodexUiConfigProvider>
          ) : (
            chatContent
          )}
        </div>
      ) : null}
      {!(isOpen && currentMode === "drawer") ? launcherNode : null}
    </div>
  );
}

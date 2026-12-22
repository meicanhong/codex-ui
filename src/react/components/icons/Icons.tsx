export function Spinner() {
  return <span aria-hidden="true" className="codex-ui-spinner" />;
}

export function ChevronIcon() {
  return <span aria-hidden="true" className="codex-ui-chevron" />;
}

export function ToolIcon({ isMcpToolCall }: { isMcpToolCall: boolean }) {
  return (
    <span aria-hidden="true" className="codex-ui-tool-icon">
      {isMcpToolCall ? (
        <svg className="codex-ui-tool-wrench" fill="none" viewBox="0 0 24 24">
          <title>MCP tool</title>
          <path
            d="M14.7 6.3a4 4 0 0 0-4.7 5.1l-7.4 7.4a2.1 2.1 0 0 0 3 3l7.4-7.4a4 4 0 0 0 5.1-4.7l-2.4 2.4-3-3 2-2.4Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
          />
        </svg>
      ) : (
        "⌁"
      )}
    </span>
  );
}

export function ReasoningIcon() {
  return (
    <span aria-hidden="true" className="codex-ui-reasoning-icon">
      ✦
    </span>
  );
}

export function ArrowIcon() {
  return <span aria-hidden="true">↑</span>;
}

export function ImageIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-attach-image-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <rect
        height="16"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.8"
        width="18"
        x="3"
        y="4"
      />
      <circle cx="9" cy="10" fill="currentColor" r="1.5" />
      <path
        d="m5.5 17 4.2-4.2 2.8 2.8 2-2 4 3.4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-remove-image-icon"
      fill="none"
      viewBox="0 0 12 12"
    >
      <path
        d="m3 3 6 6M9 3 3 9"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function SessionIcon({
  name,
}: {
  name: "chevron" | "close" | "compose" | "history" | "menu" | "more";
}) {
  const paths = {
    chevron: <path d="m7 10 5 5 5-5" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    compose: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />,
    history: <path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2" />,
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    more: <path d="M5 12h.01M12 12h.01M19 12h.01" />,
  };
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-session-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <g
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      >
        {paths[name]}
      </g>
    </svg>
  );
}

export function WidgetIcon({
  name,
}: {
  name: "chat" | "close" | "drawer" | "popover";
}) {
  const paths = {
    chat: (
      <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H11l-4 3.5V16H7.5A2.5 2.5 0 0 1 5 13.5v-7Z" />
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    drawer: (
      <>
        <rect height="16" rx="2.5" width="18" x="3" y="4" />
        <path d="M14 4v16" />
      </>
    ),
    popover: (
      <>
        <rect height="16" rx="2.5" width="18" x="3" y="4" />
        <rect height="7" rx="1.5" width="7" x="11" y="10" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-widget-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <g
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      >
        {paths[name]}
      </g>
    </svg>
  );
}

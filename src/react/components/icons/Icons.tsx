export function Spinner() {
  return <span aria-hidden="true" className="codex-ui-spinner" />;
}

export function ChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-chevron"
      fill="none"
      viewBox="0 0 16 16"
    >
      <path
        d="m4.5 6 3.5 3.5L11.5 6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function ToolIcon({ isMcpToolCall }: { isMcpToolCall: boolean }) {
  return (
    <span aria-hidden="true" className="codex-ui-tool-icon">
      {isMcpToolCall ? (
        <svg
          aria-hidden="true"
          className="codex-ui-tool-wrench"
          fill="none"
          viewBox="0 0 24 24"
        >
          <path
            d="M14.7 6.3a4 4 0 0 0-4.7 5.1l-7.4 7.4a2.1 2.1 0 0 0 3 3l7.4-7.4a4 4 0 0 0 5.1-4.7l-2.4 2.4-3-3 2-2.4Z"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.75"
          />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          className="codex-ui-tool-svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <path
            d="m5 8 4 4-4 4m6 0h8"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.75"
          />
        </svg>
      )}
    </span>
  );
}

export function ReasoningIcon() {
  return (
    <span aria-hidden="true" className="codex-ui-reasoning-icon">
      <svg
        aria-hidden="true"
        className="codex-ui-reasoning-svg"
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          d="M12 3.5 14.1 9.9 20.5 12l-6.4 2.1L12 20.5l-2.1-6.4L3.5 12l6.4-2.1L12 3.5Z"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.75"
        />
      </svg>
    </span>
  );
}

export function SparkIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-spark-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M12 3 14.3 9.7 21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function CopyIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <rect
        height="13"
        rx="2.5"
        stroke="currentColor"
        strokeWidth="1.75"
        width="13"
        x="8"
        y="8"
      />
      <path
        d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v8A2.5 2.5 0 0 0 5.5 16H8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="m5 12.5 4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function RetryIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M3 12a9 9 0 1 0 3.2-6.9L3 8m0-5v5h5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M12 5v14M5 12h14"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function ExpandIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M15 4h5v5M9 20H4v-5M20 4l-6.5 6.5M4 20l6.5-6.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function SunIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function MoonIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-action-svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function ArrowIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-send-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d="M12 19V5m0 0-5.5 5.5M12 5l5.5 5.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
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
        strokeWidth="1.75"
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
        strokeWidth="1.75"
      />
    </svg>
  );
}

export function SkillIcon() {
  return (
    <svg
      aria-hidden="true"
      className="codex-ui-attach-skill-icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <rect
        height="16"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.75"
        width="18"
        x="3"
        y="4"
      />
      <path
        d="M14.25 8.25 9.75 15.75"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.75"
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
        strokeWidth="1.75"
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
        strokeWidth="1.75"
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
        strokeWidth="1.75"
      >
        {paths[name]}
      </g>
    </svg>
  );
}

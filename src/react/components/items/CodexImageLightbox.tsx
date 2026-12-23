"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCodexUiConfig } from "../../context/ui-config-context.js";
import { ExpandIcon, WidgetIcon } from "../icons/Icons.js";

export type CodexPreviewImageProps = {
  source: string;
  alt: string;
};

export function CodexPreviewImage({ alt, source }: CodexPreviewImageProps) {
  const { labels } = useCodexUiConfig();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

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
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  const openLabel = labels.openPreview ?? "View full image";
  const closeLabel = labels.closePreview ?? "Close image preview";

  const lightbox =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            aria-label={alt || openLabel}
            aria-modal="true"
            className="codex-ui-lightbox"
            onClick={(event) => {
              event.stopPropagation();
              if (event.target === event.currentTarget) setOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setOpen(false);
              }
            }}
            role="dialog"
          >
            <button
              aria-label={closeLabel}
              className="codex-ui-lightbox-close"
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
              }}
              ref={closeButtonRef}
              title={closeLabel}
              type="button"
            >
              <WidgetIcon name="close" />
            </button>
            <img
              alt={alt}
              className="codex-ui-lightbox-image"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
              src={source}
            />
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        aria-label={alt ? `${openLabel}: ${alt}` : openLabel}
        className="codex-ui-image-trigger"
        onClick={() => setOpen(true)}
        ref={triggerRef}
        type="button"
      >
        <img
          alt={alt}
          className="codex-ui-preview-thumb"
          loading="lazy"
          src={source}
        />
        <span aria-hidden="true" className="codex-ui-image-expand-badge">
          <ExpandIcon />
        </span>
      </button>
      {lightbox}
    </>
  );
}

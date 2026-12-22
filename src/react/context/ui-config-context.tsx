"use client";

import {
  createContext,
  type PropsWithChildren,
  type ReactNode,
  useContext,
  useMemo,
} from "react";
import type {
  CodexItemState,
  CodexThreadState,
  CodexTurnError,
  CodexTurnState,
} from "../../core/index.js";
import { CodexPreviewImage } from "../components/items/CodexImageLightbox.js";
import { CodexMarkdown } from "../markdown.js";
import {
  type CodexMarkdownTone,
  type CodexToolPresentation,
  type CodexUiLabels,
  defaultCodexUiLabels,
  defaultToolPresentation,
} from "../presentation.js";

export type CodexEmptyRenderContext = {
  state: CodexThreadState;
  labels: CodexUiLabels;
};

export type CodexErrorRenderContext =
  | {
      scope: "thread";
      error: NonNullable<CodexThreadState["lastError"]>;
      state: CodexThreadState;
    }
  | {
      scope: "turn";
      error: CodexTurnError;
      turn: CodexTurnState;
    };

export type CodexUiConfig = {
  labels: CodexUiLabels;
  renderMarkdown: (text: string, tone: CodexMarkdownTone) => ReactNode;
  renderImage: (source: string, alt: string) => ReactNode;
  renderItem?: (
    item: CodexItemState,
    turn: CodexTurnState,
  ) => ReactNode | undefined;
  renderError?: (context: CodexErrorRenderContext) => ReactNode | undefined;
  getToolPresentation: (item: CodexItemState) => CodexToolPresentation | null;
};

export type CodexUiConfigOverrides = {
  labels?: Partial<CodexUiLabels>;
  renderMarkdown?: (text: string, tone: CodexMarkdownTone) => ReactNode;
  renderImage?: (source: string, alt: string) => ReactNode;
  renderItem?: (
    item: CodexItemState,
    turn: CodexTurnState,
  ) => ReactNode | undefined;
  renderError?: (context: CodexErrorRenderContext) => ReactNode | undefined;
  getToolPresentation?: (item: CodexItemState) => CodexToolPresentation | null;
};

export function defaultMarkdown(text: string, tone: CodexMarkdownTone) {
  return <CodexMarkdown tone={tone}>{text}</CodexMarkdown>;
}

export function defaultImage(source: string, alt: string) {
  return <CodexPreviewImage alt={alt} source={source} />;
}

const defaultUiConfig: CodexUiConfig = {
  labels: defaultCodexUiLabels,
  renderMarkdown: defaultMarkdown,
  renderImage: defaultImage,
  getToolPresentation: defaultToolPresentation,
};

const CodexUiConfigContext = createContext<CodexUiConfig>(defaultUiConfig);

export function CodexUiConfigProvider({
  children,
  getToolPresentation,
  labels,
  renderError,
  renderImage,
  renderItem,
  renderMarkdown,
}: PropsWithChildren<CodexUiConfigOverrides>) {
  const parent = useContext(CodexUiConfigContext);
  const value = useMemo<CodexUiConfig>(
    () => ({
      labels: labels ? { ...parent.labels, ...labels } : parent.labels,
      renderMarkdown: renderMarkdown ?? parent.renderMarkdown,
      renderImage: renderImage ?? parent.renderImage,
      renderItem: renderItem ?? parent.renderItem,
      renderError: renderError ?? parent.renderError,
      getToolPresentation: getToolPresentation ?? parent.getToolPresentation,
    }),
    [
      getToolPresentation,
      labels,
      parent,
      renderError,
      renderImage,
      renderItem,
      renderMarkdown,
    ],
  );
  return (
    <CodexUiConfigContext.Provider value={value}>
      {children}
    </CodexUiConfigContext.Provider>
  );
}

export function useCodexUiConfig(
  overrides?: CodexUiConfigOverrides,
): CodexUiConfig {
  const inherited = useContext(CodexUiConfigContext);
  return useMemo(() => {
    if (!overrides) return inherited;
    return {
      labels: overrides.labels
        ? { ...inherited.labels, ...overrides.labels }
        : inherited.labels,
      renderMarkdown: overrides.renderMarkdown ?? inherited.renderMarkdown,
      renderImage: overrides.renderImage ?? inherited.renderImage,
      renderItem: overrides.renderItem ?? inherited.renderItem,
      renderError: overrides.renderError ?? inherited.renderError,
      getToolPresentation:
        overrides.getToolPresentation ?? inherited.getToolPresentation,
    };
  }, [
    inherited,
    overrides,
    overrides?.getToolPresentation,
    overrides?.labels,
    overrides?.renderError,
    overrides?.renderImage,
    overrides?.renderItem,
    overrides?.renderMarkdown,
  ]);
}

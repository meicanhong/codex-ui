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
import { CodexMarkdown } from "../components/markdown/CodexMarkdown.js";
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

function mergeUiLabels(
  base: CodexUiLabels,
  overrides: Partial<CodexUiLabels>,
): CodexUiLabels {
  const mergedToolActions =
    base.toolActions || overrides.toolActions
      ? { ...base.toolActions, ...overrides.toolActions }
      : undefined;
  return {
    ...base,
    ...overrides,
    ...(mergedToolActions ? { toolActions: mergedToolActions } : {}),
  };
}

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
      labels: labels ? mergeUiLabels(parent.labels, labels) : parent.labels,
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
  const labels = overrides?.labels;
  const renderMarkdown = overrides?.renderMarkdown;
  const renderImage = overrides?.renderImage;
  const renderItem = overrides?.renderItem;
  const renderError = overrides?.renderError;
  const getToolPresentation = overrides?.getToolPresentation;

  return useMemo(() => {
    if (
      labels === undefined &&
      renderMarkdown === undefined &&
      renderImage === undefined &&
      renderItem === undefined &&
      renderError === undefined &&
      getToolPresentation === undefined
    ) {
      return inherited;
    }
    return {
      labels: labels
        ? mergeUiLabels(inherited.labels, labels)
        : inherited.labels,
      renderMarkdown: renderMarkdown ?? inherited.renderMarkdown,
      renderImage: renderImage ?? inherited.renderImage,
      renderItem: renderItem ?? inherited.renderItem,
      renderError: renderError ?? inherited.renderError,
      getToolPresentation: getToolPresentation ?? inherited.getToolPresentation,
    };
  }, [
    getToolPresentation,
    inherited,
    labels,
    renderError,
    renderImage,
    renderItem,
    renderMarkdown,
  ]);
}

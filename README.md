<div align="center">

# @customer-ai/codex-ui

可直接嵌入业务网站、内部后台与企微侧边栏的 Codex AI 助手前端组件库。

![Codex App Server 0.179.0](https://img.shields.io/badge/Codex_App_Server-0.179.0-111827)
![React >= 18.2](https://img.shields.io/badge/React-%3E%3D18.2-007aff)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6)
![Zero Tailwind](https://img.shields.io/badge/CSS-Zero_Tailwind-16a34a)

[界面预览](#界面预览) · [核心功能](#核心功能) · [快速接入](#快速接入) · [进阶能力](#进阶能力) · [参考文档](#参考文档)

<br />

<img src="./docs/images/floating-widget-chat.png" alt="右下角浮窗对话主界面" width="100%" />

</div>

## 这是什么

`@customer-ai/codex-ui` 把 Codex App Server 的多轮对话、工具调用、会话管理与流式渲染封装成开箱即用的 React 组件。团队成员不用离开当前业务页面，点开右下角浮窗或侧边栏，就能直接让 AI 查数据、排问题、生成内容或执行任务。

## 界面预览

点击任意截图可在 GitHub 中查看大图。

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="./docs/images/process-timeline.png" alt="展开的执行过程时间轴" width="100%" />
      <br />
      <strong>执行过程时间轴</strong><br />
      运行中自动展开思考摘要、过程说明与工具调用，完成后自动收起，最终答案留在主视野。
    </td>
    <td width="33%" valign="top">
      <img src="./docs/images/session-drawer.png" alt="多会话管理抽屉" width="100%" />
      <br />
      <strong>多会话管理抽屉</strong><br />
      一键新建、切换、重命名、归档或删除对话，开启后台运行后可在任务执行期间自由切会话。
    </td>
    <td width="33%" valign="top">
      <img src="./docs/images/dark-mode.png" alt="深色模式浮窗" width="100%" />
      <br />
      <strong>深色模式与自适应</strong><br />
      内置浅色、深色与跟随系统主题，窄屏与移动端展开时自动铺满视口并隐藏悬浮球。
    </td>
  </tr>
</table>

## 核心功能

| 能力 | 用户体验与具体表现 |
| --- | --- |
| 浮窗与抽屉双形态 | 支持固定在页面右下角或左下角弹出，可一键切换为右侧抽屉，也支持直接嵌入固定侧边栏。 |
| 透明的执行过程 | 回答期间按真实发生顺序穿插展示过程说明与工具调用，思考摘要默认折叠为 3 行，完成后自动收起。 |
| 多会话与后台并行 | 内置新建、切换、重命名、归档、恢复与二次确认删除，后端支持后台轮次时切换会话后自动断线续连。 |
| 技能快捷指令 | 在输入框键入 `/` 或 `$`，或点击技能按钮，可直接检索并附带团队预设的技能模板。 |
| 图片发送与灯箱预览 | 支持选择、粘贴、拖拽上传 JPEG、PNG、WebP 图片（最多 4 张、单张不超过 5MB），图片支持点击全屏灯箱查看。 |
| 审批与交互提问 | 需要人工确认或补充选择时，输入框上方弹出审批卡片或单选提问卡片，决策记录保留在过程区。 |
| 中途插话与停止 | 任务运行中可随时停止，后端开启 `steer` 能力后可直接追加指令调整方向。 |
| 富文本与元信息 | 流式渲染 Markdown、列表、表格与代码块（窄屏内横向滚动），消息底部显示发送时间、完成耗时与一键复制。 |

## 快速接入

### 安装

React 和 React DOM 由宿主项目提供，最低版本要求 `18.2`。

```bash
pnpm add @customer-ai/codex-ui
```

尚未发布到私有 registry 时，可在当前仓库执行 `pnpm pack`，再将生成的 tarball 安装到宿主项目。

### 方式一：右下角浮窗（推荐）

适用于内部后台、CRM 或任意 Web 应用，自带悬浮启动球、运行脉冲、待处理角标、浮窗与抽屉切换以及内置中文文案。

```tsx
import "@customer-ai/codex-ui/styles.css";
import {
  CodexFloatingWidget,
  CodexSessionProvider,
  CodexThreadProvider,
} from "@customer-ai/codex-ui/react";
import {
  createFetchCodexSessionTransport,
  createFetchSseCodexTransport,
} from "@customer-ai/codex-ui/transport";

const threadTransport = createFetchSseCodexTransport({
  statusUrl: "/api/codex/status",
  startTurnUrl: "/api/codex/turns",
  loadThreadUrl: (_threadId, sessionId) =>
    `/api/codex/sessions/${encodeURIComponent(sessionId ?? "")}`,
});

const sessionTransport = createFetchCodexSessionTransport({
  sessionsUrl: "/api/codex/sessions",
});

export function FloatingAssistant() {
  return (
    <CodexThreadProvider transport={threadTransport}>
      <CodexSessionProvider transport={sessionTransport}>
        <CodexFloatingWidget
          defaultMode="popover"
          locale="zh-CN"
          position="bottom-right"
          theme="auto"
          title="Codex 助手"
        />
      </CodexSessionProvider>
    </CodexThreadProvider>
  );
}
```

### 方式二：嵌入固定侧边栏或独立页面

适用于企微客服侧边栏、独立聊天页等自带容器布局的场景。

```tsx
import "@customer-ai/codex-ui/styles.css";
import { CodexChat, CodexThreadProvider } from "@customer-ai/codex-ui/react";
import { createFetchSseCodexTransport } from "@customer-ai/codex-ui/transport";

const transport = createFetchSseCodexTransport({
  statusUrl: "/api/codex/status",
  startTurnUrl: "/api/codex/turns",
});

export function SidebarAssistant() {
  return (
    <CodexThreadProvider transport={transport}>
      <CodexChat />
    </CodexThreadProvider>
  );
}
```

## 进阶能力

以下能力基于 `codex-cli 0.179.0` App Server 协议，按后端配置自动生效。

- **Skills 命令菜单**：配置 `skillsUrl` 后，`CodexComposer` 自动启用 `/` 和 `$` 技能检索菜单与技能按钮。
- **运行中途插话（`steer`）**：开启 `capabilities.steer` 并配置 `steerTurnUrl` 后，运行期间输入框保持可用，提交后直接向当前轮次追加指令。
- **前端动态工具（`dynamicTools`）**：向 `CodexThreadProvider` 传入 `dynamicTools` 映射表，可在浏览器端响应 `item/tool/call` 请求（如读取当前页面路径或状态）并回传结果。
- **内置提问卡片**：`CodexChat` 与 `CodexApprovals` 默认渲染 `item/tool/requestUserInput` 提问卡片，支持单选与自由输入，也可通过 `renderServerRequest` 覆盖。
- **中文语言包**：导出 `zhCNCodexLabels`（含 `ui` 与 `session`），在 `CodexFloatingWidget` 中传入 `locale="zh-CN"` 即可启用。

## 参考文档

<details>
<summary>架构边界与协议约定（SSE Envelope、超时与多会话 REST）</summary>

### 分层边界

- `core`：App Server 类型、事件归一、reducer、selectors 与事件回放，不依赖 React 或浏览器 API。
- `transport`：可替换的 `CodexTransport`，内置 HTTP + SSE 实现。
- `react`：Provider、headless hook、线程、turn、消息、过程、审批、提问卡片、Markdown、输入框与浮窗组件。
- `styles.css`：无 Tailwind 依赖的独立样式文件，内置浅色、深色与自动主题。

包内不包含认证、客户身份、数据库、具体工具策略或环境配置。未知 method 与未知 item 会保留在 state 中，不会因服务端升级而静默丢失。

### 超时与会话标识

HTTP transport 默认分别限制短请求、建连等待和 SSE 空闲时间，可用 `requestTimeoutMs`、`turnStartTimeoutMs` 与 `streamIdleTimeoutMs` 调整，设为 `0` 可关闭对应限制。这些超时不会限制持续产生事件的整轮执行时间。

Provider 将宿主稳定的 `conversationId` 与 App Server 原生 `threadId` 分开保存，前者用于代理层会话映射，后者写入 `state.threadId`。可用 `initialConversationId` 或 `createConversationId` 指定宿主会话键。

### 多会话 REST 约定

`createFetchCodexSessionTransport` 约定以下接口，认证、租户归属与持久化由宿主负责：

- `GET /sessions`、`POST /sessions`
- `GET /sessions/:id`（供 `loadThreadUrl` 读取历史线程）
- `PATCH /sessions/:id`、`DELETE /sessions/:id`
- `POST /sessions/:id/archive`、`POST /sessions/:id/unarchive`

### 默认 start-turn 请求与 SSE 帧

```json
{
  "conversation_id": "宿主提供的线程标识",
  "message": "用户消息",
  "protocol_version": 2
}
```

服务端返回 `text/event-stream`，每条原生通知或服务端请求使用 `event: app_server_event`，data 为以下 envelope：

```ts
type Envelope = {
  kind: "notification" | "serverRequest";
  method: string;
  params: Record<string, unknown>;
  streamId: string;
  sequence: number;
  receivedAt: number;
  raw: Record<string, unknown>;
  requestId?: string | number;
};
```

每轮必须包含原生 `turn/completed`。代理层额外发送的 `completed` 和 `error` SSE 控制帧也会被正确处理。

</details>

<details>
<summary>宿主插槽定制与 React 公共组件清单</summary>

### 自定义渲染插槽

默认 `CodexMarkdown` 使用 `streamdown` 渲染流式 Markdown，包内 CSS 已覆盖 `data-streamdown` 标记，宿主无需配置 Tailwind。

```tsx
<CodexChat
  renderHeader={(controller) => (
    <MyHeader
      loading={controller.statusLoading}
      status={controller.runtimeStatus}
    />
  )}
  renderServerRequest={(request, respond) => (
    <MyRequestForm
      method={request.method}
      params={request.params}
      onSubmit={(result) => respond(result)}
    />
  )}
  thread={{
    renderMarkdown: (text, tone) => <MyMarkdown tone={tone}>{text}</MyMarkdown>,
    getToolPresentation: (item) => {
      if (item.item.type === "mcpToolCall" && item.item.server === "analytics") {
        return { label: "已查询分析平台", detail: item.item.tool };
      }
      return defaultToolPresentation(item);
    },
    renderEmpty: ({ labels }) => <MyEmpty title={labels.emptyTitle} />,
    renderError: ({ error, scope }) => (
      <MyError message={error.message} scope={scope} />
    ),
  }}
/>
```

插槽返回 `undefined` 时继续使用默认 UI，返回 `null` 时隐藏对应区域。还可通过 `renderItem` 替换任意 `ThreadItem`，或通过 `renderImage` 接入宿主图片组件。

### 前端动态工具示例

```tsx
<CodexThreadProvider
  dynamicTools={{
    get_current_page: async () => ({
      success: true,
      contentItems: [{ type: "inputText", text: window.location.pathname }],
    }),
  }}
  transport={transport}
>
  <CodexChat />
</CodexThreadProvider>
```

### 导出的 React 组件

- `CodexProvider` / `CodexThreadProvider`
- `CodexSessionProvider` / `CodexSessionSwitcher`
- `CodexFloatingWidget` / `CodexChat` / `CodexThread` / `CodexTurn`
- `CodexUserMessage` / `CodexAgentMessage` / `CodexPreviewImage`
- `CodexReasoning` / `CodexToolCall` / `CodexPlan`
- `CodexApproval` / `CodexApprovals` / `CodexUserInputRequest` / `CodexError`
- `CodexComposer` / `CodexRunStatus` / `CodexMarkdown`

</details>

<details>
<summary>Headless Hook 与 Core API</summary>

`useCodexThread()` 暴露以下状态与动作：

- 状态：`state`、`runtimeStatus`、`running`、`threadLoading`、`activeTurnId`、`capabilities`、`models`、`skills`、`error`
- 动作：`sendMessage`、`steerTurn`、`stop`、`loadThread`、`resetThread`、`refreshStatus`、`refreshCatalog`、`respondToApproval`、`respondToServerRequest`

`useCodexSessions()` 暴露多会话列表状态与新建、切换、重命名、归档、恢复、删除方法。

`core` 导出 `reduceCodexEvent`、`replayCodexEvents`、`selectTurns`、`selectTurnItems`、`selectPendingApprovals`、`selectPendingServerRequests` 与完整协议类型，适合非 React 客户端或录制事件回放。

加载历史线程后继续对话时，应同时提供宿主会话键与原生线程 ID：`loadThread({ conversationId, threadId })`。字符串简写 `loadThread(threadId)` 仅适用于两者相同的宿主。

</details>

<details>
<summary>完整 CSS 主题变量表</summary>

支持浅色、深色（`.dark`、`[data-theme="dark"]`、`[data-codex-theme="dark"]`）、强制浅色（`[data-theme="light"]`、`[data-codex-theme="light"]`）和跟随系统（`[data-theme="auto"]`）。可在外层容器、`.codex-ui-widget`、`.codex-ui-chat` 或 `.codex-ui-thread` 上覆写以下变量：

```css
.my-codex {
  --codex-ui-bg: #f5f6f8;
  --codex-ui-surface: #ffffff;
  --codex-ui-elevated: #ffffff;
  --codex-ui-text: #1d1d1f;
  --codex-ui-muted: #6e6e73;
  --codex-ui-user-bg: #eaedf2;
  --codex-ui-user-text: var(--codex-ui-text);
  --codex-ui-border: rgb(15 23 42 / 9%);
  --codex-ui-accent: #007aff;
  --codex-ui-on-accent: #ffffff;
  --codex-ui-danger: #d92d20;
  --codex-ui-error-bg: #fef3f2;
  --codex-ui-focus: #007aff;
  --codex-ui-focus-ring: rgb(0 122 255 / 16%);
  --codex-ui-placeholder: #86868b;
  --codex-ui-disabled-text: #86868b;
  --codex-ui-disabled-bg: #e5e7eb;
  --codex-ui-stop-bg: #1d1d1f;
  --codex-ui-approval-border: #e4a547;
  --codex-ui-approval-text: #7a2e0e;
  --codex-ui-approval-bg: #fff9eb;
  --codex-ui-approval-code-bg: rgb(255 255 255 / 72%);
  --codex-ui-approval-primary: #b54708;
  --codex-ui-approval-on-primary: #ffffff;
  --codex-ui-success: #16a34a;
  --codex-ui-success-bg: #ecfdf3;
  --codex-ui-radius: 14px;
  --codex-ui-z-widget: 900;
  --codex-ui-widget-width: 400px;
  --codex-ui-widget-height: 600px;
  --codex-ui-widget-drawer-width: 480px;
  --codex-ui-widget-offset: 20px;
  --codex-ui-font: ui-sans-serif, system-ui, sans-serif;
  --codex-ui-mono: ui-monospace, monospace;
}
```

</details>

## 本地开发与打包

```bash
pnpm install
pnpm build
pnpm check-types
pnpm lint
pnpm test
pnpm pack
```

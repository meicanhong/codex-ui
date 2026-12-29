export type CodexToolActionLabels = {
  commandRunning?: string;
  commandCompleted?: string;
  commandFailed?: string;
  commandDeclined?: string;
  fileChangeRunning?: string;
  fileChangeCompleted?: string;
  fileChangeFailed?: string;
  fileChangeDeclined?: string;
  mcpRunning?: (server: string) => string;
  mcpCompleted?: (server: string) => string;
  mcpFailed?: (server: string) => string;
  dynamicToolRunning?: (tool: string) => string;
  dynamicToolCompleted?: (tool: string) => string;
  dynamicToolFailed?: (tool: string) => string;
  functionCallOutput?: (name: string) => string;
  collabAgentRunning?: string;
  collabAgentCompleted?: string;
  collabAgentFailed?: string;
  subAgentActivity?: string;
  webSearchRunning?: string;
  webSearchCompleted?: string;
  imageView?: string;
  imageGenerationRunning?: string;
  imageGenerationCompleted?: string;
  sleep?: (duration: string) => string;
  enteredReviewMode?: string;
  exitedReviewMode?: string;
  contextCompaction?: string;
};

export type CodexUiLabels = {
  emptyTitle: string;
  emptyDescription: string;
  composerPlaceholder: string;
  send: string;
  stop: string;
  attachImages: string;
  removeImage: (name: string) => string;
  imageLimitReached: (limit: number) => string;
  imageTooLarge: (name: string, maxMegabytes: number) => string;
  imageTypeUnsupported: (name: string) => string;
  imageReadFailed: (name: string) => string;
  starting: string;
  working: (duration: string) => string;
  completed: (duration: string) => string;
  interrupted: (duration: string) => string;
  failed: (duration: string) => string;
  approve: string;
  approveForSession: string;
  approveWithExecPolicy: string;
  applyNetworkPolicy: (host: string, action: "allow" | "deny") => string;
  decline: string;
  cancel: string;
  approvalTitle: string;
  approvalWaiting: string;
  approvalAccepted: string;
  approvalRejected: string;
  approvalCanceled: string;
  approvalResolved: string;
  approvalUnavailable: string;
  approvalFailed: string;
  approvalCommand: string;
  approvalWorkingDirectory: string;
  approvalNetworkHost: string;
  approvalFiles: string;
  approvalWriteRoot: string;
  serverRequestPending: (method: string) => string;
  details: string;
  plan: string;
  changes: string;
  citations: string;
  hookPrompt: string;
  tokenUsage: (tokens: number) => string;
  unknownItem: (type: string) => string;
  userImageAlt?: string;
  localImagePrefix?: string;
  generatedImageAlt?: string;
  steerPlaceholder?: string;
  steerSend?: string;
  userInputTitle?: string;
  userInputSubmit?: string;
  userInputCustomPlaceholder?: string;
  userInputFailed?: string;
  followUpQuestions?: string;
  copyReply?: string;
  copiedReply?: string;
  copyMessage?: string;
  retryReply?: string;
  stepCount?: (count: number) => string;
  completedSteps?: (count: number, duration: string) => string;
  elapsed?: (duration: string) => string;
  newSession?: string;
  dropImagesHint?: string;
  closePreview?: string;
  openPreview?: string;
  selectSkills?: string;
  skillsMenuTitle?: string;
  searchSkillsPlaceholder?: string;
  skillsKeyboardHint?: string;
  noMatchingSkills?: string;
  removeSkill?: (name: string) => string;
  toolActions?: CodexToolActionLabels;
};

export const defaultCodexUiLabels: CodexUiLabels = {
  emptyTitle: "What can I help with?",
  emptyDescription: "Ask Codex to investigate, explain, or build something.",
  composerPlaceholder: "Message Codex",
  send: "Send message",
  stop: "Stop",
  attachImages: "Attach images",
  removeImage: (name) => `Remove ${name}`,
  imageLimitReached: (limit) => `You can attach up to ${limit} images.`,
  imageTooLarge: (name, maxMegabytes) =>
    `${name} is larger than ${maxMegabytes} MB.`,
  imageTypeUnsupported: (name) => `${name} is not a supported image type.`,
  imageReadFailed: (name) => `${name} could not be read.`,
  starting: "Starting",
  working: (duration) => `Worked for ${duration}`,
  completed: (duration) => `Worked for ${duration}`,
  interrupted: (duration) => `Interrupted after ${duration}`,
  failed: (duration) => `Stopped after ${duration}`,
  approve: "Approve",
  approveForSession: "Approve for session",
  approveWithExecPolicy: "Approve and remember this command",
  applyNetworkPolicy: (host, action) =>
    `${action === "allow" ? "Allow" : "Deny"} ${host} and remember`,
  decline: "Decline",
  cancel: "Cancel",
  approvalTitle: "Codex needs your approval",
  approvalWaiting: "Waiting for approval",
  approvalAccepted: "Approval accepted",
  approvalRejected: "Approval rejected",
  approvalCanceled: "Approval canceled",
  approvalResolved: "Approval completed",
  approvalUnavailable: "The host has not configured approval handling.",
  approvalFailed: "The decision could not be sent. Try again.",
  approvalCommand: "Command",
  approvalWorkingDirectory: "Working directory",
  approvalNetworkHost: "Network host",
  approvalFiles: "Files",
  approvalWriteRoot: "Write scope",
  serverRequestPending: (method) =>
    `Codex is waiting for the host to handle ${method}.`,
  details: "Details",
  plan: "Plan",
  changes: "Changes",
  citations: "Sources",
  hookPrompt: "Hook prompt",
  tokenUsage: (tokens) => `${tokens.toLocaleString()} tokens`,
  unknownItem: (type) => `Received ${type}`,
  userImageAlt: "User image",
  localImagePrefix: "[Image]",
  generatedImageAlt: "Generated image",
  steerPlaceholder: "Guide the active turn...",
  steerSend: "Steer turn",
  userInputTitle: "Codex needs your input",
  userInputSubmit: "Submit",
  userInputCustomPlaceholder: "Type your answer...",
  userInputFailed: "Your answer could not be sent. Try again.",
  followUpQuestions: "Follow-up options",
  copyReply: "Copy reply",
  copiedReply: "Copied",
  copyMessage: "Copy message",
  retryReply: "Retry",
  stepCount: (count) => `${count} ${count === 1 ? "step" : "steps"}`,
  completedSteps: (count, duration) =>
    `${count} ${count === 1 ? "step" : "steps"} · ${duration}`,
  elapsed: (duration) => duration,
  newSession: "New session",
  dropImagesHint: "Drop images to attach",
  closePreview: "Close image preview",
  openPreview: "View full image",
  selectSkills: "Select skills",
  skillsMenuTitle: "Skills",
  searchSkillsPlaceholder: "Search skills...",
  skillsKeyboardHint: "↑↓ Navigate · Enter Select · Esc Close",
  noMatchingSkills: "No matching skills",
  removeSkill: (name) => `Remove $${name}`,
};

export type CodexSessionLabels = {
  newSession: string;
  sessions: string;
  archived: string;
  rename: string;
  archive: string;
  restore: string;
  delete: string;
  confirmDelete: string;
  cancel: string;
  empty: string;
  busy: string;
  close: string;
  recent: string;
  moreActions: string;
  save: string;
  deletePrompt: string;
};

export const defaultCodexSessionLabels: CodexSessionLabels = {
  newSession: "New session",
  sessions: "Sessions",
  archived: "Archived",
  rename: "Rename",
  archive: "Archive",
  restore: "Restore",
  delete: "Delete",
  confirmDelete: "Delete now",
  cancel: "Cancel",
  empty: "No sessions",
  busy: "Finish or stop the current turn first",
  close: "Close session history",
  recent: "Recent {count} conversations",
  moreActions: "More actions",
  save: "Save",
  deletePrompt: "Delete this conversation permanently?",
};

export const zhCNCodexLabels: {
  ui: Partial<CodexUiLabels>;
  session: Partial<CodexSessionLabels>;
} = {
  ui: {
    emptyTitle: "有什么我可以帮你的？",
    emptyDescription: "让 Codex 帮你排查问题、分析数据或完成任务。",
    composerPlaceholder: "给 Codex 发消息",
    send: "发送消息",
    stop: "停止",
    attachImages: "添加图片",
    removeImage: (name) => `移除 ${name}`,
    imageLimitReached: (limit) => `最多可附加 ${limit} 张图片。`,
    imageTooLarge: (name, maxMegabytes) =>
      `${name} 超过 ${maxMegabytes} MB 限制。`,
    imageTypeUnsupported: (name) => `${name} 不是受支持的图片格式。`,
    imageReadFailed: (name) => `无法读取 ${name}。`,
    starting: "正在启动",
    working: (duration) => `已运行 ${duration}`,
    completed: (duration) => `已运行 ${duration}`,
    interrupted: (duration) => `已中断（耗时 ${duration}）`,
    failed: (duration) => `已停止（耗时 ${duration}）`,
    approve: "批准",
    approveForSession: "本会话内始终批准",
    approveWithExecPolicy: "批准并记住此命令",
    applyNetworkPolicy: (host, action) =>
      `${action === "allow" ? "允许" : "拒绝"} ${host} 并记住`,
    decline: "拒绝",
    cancel: "取消",
    approvalTitle: "需要你的批准",
    approvalWaiting: "等待批准",
    approvalAccepted: "已批准",
    approvalRejected: "已拒绝",
    approvalCanceled: "已取消",
    approvalResolved: "已处理",
    approvalUnavailable: "当前宿主未配置审批处理能力。",
    approvalFailed: "审批结果发送失败，请重试。",
    approvalCommand: "命令",
    approvalWorkingDirectory: "工作目录",
    approvalNetworkHost: "网络主机",
    approvalFiles: "涉及文件",
    approvalWriteRoot: "写入范围",
    serverRequestPending: (method) => `Codex 正在等待宿主处理 ${method}。`,
    details: "详情",
    plan: "执行计划",
    changes: "变更",
    citations: "参考来源",
    hookPrompt: "钩子提示",
    tokenUsage: (tokens) => `${tokens.toLocaleString()} tokens`,
    unknownItem: (type) => `收到 ${type}`,
    userImageAlt: "用户图片",
    localImagePrefix: "[图片]",
    generatedImageAlt: "生成的图片",
    steerPlaceholder: "运行中补充指令...",
    steerSend: "发送补充指令",
    userInputTitle: "需要你的补充信息",
    userInputSubmit: "提交",
    userInputCustomPlaceholder: "输入你的回答...",
    userInputFailed: "回答发送失败，请重试。",
    followUpQuestions: "快捷追问",
    copyReply: "复制回复",
    copiedReply: "已复制",
    copyMessage: "复制消息",
    retryReply: "重试",
    stepCount: (count) => `${count} 步`,
    completedSteps: (count, duration) => `已完成 ${count} 个步骤 · ${duration}`,
    elapsed: (duration) => `耗时 ${duration}`,
    newSession: "新建会话",
    dropImagesHint: "松开以添加图片",
    closePreview: "关闭图片预览",
    openPreview: "查看大图",
    selectSkills: "选择技能",
    skillsMenuTitle: "可用技能",
    searchSkillsPlaceholder: "搜索技能...",
    skillsKeyboardHint: "↑↓ 切换 · Enter 选择 · Esc 关闭",
    noMatchingSkills: "没有匹配的技能",
    removeSkill: (name) => `移除 $${name}`,
    toolActions: {
      commandRunning: "正在执行命令",
      commandCompleted: "已执行命令",
      commandFailed: "命令执行失败",
      commandDeclined: "已拒绝执行命令",
      fileChangeRunning: "正在编辑文件",
      fileChangeCompleted: "已编辑文件",
      fileChangeFailed: "文件编辑失败",
      fileChangeDeclined: "已拒绝编辑文件",
      mcpRunning: (server) => `正在调用 ${server}`,
      mcpCompleted: (server) => `已调用 ${server}`,
      mcpFailed: (server) => `${server} 调用失败`,
      dynamicToolRunning: (tool) => `正在调用 ${tool}`,
      dynamicToolCompleted: (tool) => `已调用 ${tool}`,
      dynamicToolFailed: (tool) => `${tool} 调用失败`,
      functionCallOutput: (name) => `${name} 输出`,
      collabAgentRunning: "正在协同代理",
      collabAgentCompleted: "已完成代理协同",
      collabAgentFailed: "代理协同失败",
      subAgentActivity: "子代理活动",
      webSearchRunning: "正在搜索网页",
      webSearchCompleted: "已搜索网页",
      imageView: "已查看图片",
      imageGenerationRunning: "正在生成图片",
      imageGenerationCompleted: "已生成图片",
      sleep: (duration) => `已等待 ${duration}`,
      enteredReviewMode: "已进入审查模式",
      exitedReviewMode: "已退出审查模式",
      contextCompaction: "已压缩上下文",
    },
  },
  session: {
    newSession: "新建会话",
    sessions: "会话列表",
    archived: "已归档",
    rename: "重命名",
    archive: "归档",
    restore: "恢复",
    delete: "删除",
    confirmDelete: "确认删除",
    cancel: "取消",
    empty: "暂无会话",
    busy: "请先等待或停止当前回复",
    close: "关闭会话历史",
    recent: "最近 {count} 个会话",
    moreActions: "更多操作",
    save: "保存",
    deletePrompt: "确定要永久删除这个会话吗？",
  },
};

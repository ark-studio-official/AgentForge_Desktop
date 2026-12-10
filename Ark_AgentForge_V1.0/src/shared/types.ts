/**
 * AgentForge Desktop — 跨进程共享类型。
 * 主进程、预加载、渲染层共用，改动时需同时确认三端。
 */

/* ─────────────────────────── 视图 ─────────────────────────── */

/** 左侧导航的五个视图，一个功能只在这里出现一次 */
export type ViewKey = 'chat' | 'members' | 'memory' | 'tools' | 'settings'

/* ─────────────────────────── 主题 ─────────────────────────── */

export type ThemeMode = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

/* ─────────────────────────── 通道 ─────────────────────────── */

export type ChannelKind = 'inapp' | 'feishu' | 'qq' | 'wechat' | 'dingtalk' | 'telegram' | 'slack'

export type ChannelStatus = 'connected' | 'connecting' | 'disconnected' | 'error'

/**
 * 一个 Agent 可以挂多个通道；同一通道也可以被多个 Agent 认领（群聊里分工应答）。
 * 凭证不落 UI，只保留 configured 标记。
 */
export interface ChannelBinding {
  id: string
  kind: ChannelKind
  /** 展示名，例如「飞书 · 产品共建群」 */
  label: string
  status: ChannelStatus
  /** 是否已配置凭证。UI 只读这个标记，绝不回显密钥 */
  configured: boolean
  /** 最近一次错误，status 为 error 时有值 */
  error?: string
  /** 该通道上的最近活跃时间 */
  lastActiveAt?: number
}

/* ─────────────────────────── Agent ─────────────────────────── */

/** 身份色使用语义 key，具体色值由 CSS 变量按主题解析 */
export type AgentColor = 'mint' | 'honey' | 'blush' | 'azure' | 'iris' | 'moss'

export interface Agent {
  id: string
  name: string
  /** 角色定位，例如「队长 · 分派与终审」 */
  role: string
  /** 人设正文，直接进 system prompt */
  persona: string
  color: AgentColor
  /** 队长：不 @ 任何人时由队长应答 */
  isCaptain: boolean
  /** 启用的工具 id，见 TOOL_CATALOG */
  tools: string[]
  channels: ChannelBinding[]
  /** 模型 id */
  model: string
  /** 采样温度 0-1 */
  temperature: number
  enabled: boolean
  /** 长期记忆摘要，由记忆 Agent 定期改写 */
  memoryDigest: string
  /** 累计对话轮数 */
  turns: number
  createdAt: number
  lastActiveAt: number
}

/* ─────────────────────────── 消息 ─────────────────────────── */

export type MessageRole = 'user' | 'agent' | 'system' | 'command'

export type MessageState = 'streaming' | 'done' | 'error' | 'aborted'

export type ToolRisk = 'safe' | 'guarded' | 'dangerous'

export type ToolGroup = 'file' | 'shell' | 'web' | 'data' | 'agent' | 'memory'

export type SandboxVerdict = 'allowed' | 'denied' | 'needs-approval'

export interface ToolCall {
  id: string
  name: string
  /** 人类可读的参数摘要，避免在气泡里塞原始 JSON */
  argsLabel: string
  status: 'running' | 'ok' | 'error'
  /** 沙箱判定结果 */
  verdict?: SandboxVerdict
  durationMs?: number
  /** 结果预览，展开时显示 */
  resultPreview?: string
}

export type VerdictAgreement = 'agree' | 'dispute' | 'unknown'

/**
 * 多重验证：主回答生成后，另起一个「无任何上下文」的模型，
 * 只喂对话记录让它找出用户真正想问的问题，再让它裸答，最后与主回答比对。
 */
export interface Verification {
  id: string
  /** 抽取出的原始诉求 */
  extractedQuestion: string
  /** 干净模型的回答 */
  cleanAnswer: string
  /** 与主回答的一致性判定 */
  agreement: VerdictAgreement
  /** 主回答是否采纳了干净模型的结论 */
  adopted: boolean
  /** 分歧点，dispute 时有值 */
  divergence?: string
  latencyMs: number
  createdAt: number
}

export interface Message {
  id: string
  role: MessageRole
  /** agent 消息为 agentId；user 为 'me'；system 为 'system' */
  authorId: string
  /** 本条消息 @ 了谁，空数组表示未 @（默认走队长） */
  mentions: string[]
  text: string
  createdAt: number
  state: MessageState
  toolCalls?: ToolCall[]
  /** 多重验证结果，未触发时为 undefined */
  verification?: Verification
  /** 系统消息的类型 */
  systemKind?: 'joined' | 'compacted' | 'memory-saved' | 'channel'
  /** role 为 command 时的载荷，run/done 配对的那条记录 */
  command?: CommandRecord
  /** 渲染在消息下方的一个行动入口，用于「这件事现在做不了，去哪能做」 */
  actionHint?: { label: string; view: ViewKey }
}

/* ─────────────────────────── 记忆 ─────────────────────────── */

export type MemorySource = 'memory-agent' | 'fallback' | 'manual'

/**
 * source 区分三条写入路径：
 * - memory-agent：压缩上下文前由记忆 Agent 整理的结构化条目
 * - fallback：记忆 Agent 不可用时，算法直接把 session 落盘
 * - manual：用户手写
 */
export interface MemoryEntry {
  id: string
  agentId: string
  content: string
  /** 重要度 0-1，决定压缩时的保留优先级 */
  weight: number
  tags: string[]
  source: MemorySource
  createdAt: number
  /** 被引用的次数，影响长期保留 */
  hits: number
}

/* ─────────────────────────── 工具 ─────────────────────────── */

export interface ToolDescriptor {
  id: string
  name: string
  group: ToolGroup
  description: string
  risk: ToolRisk
  enabled: boolean
  /** 最近一次调用时间 */
  lastUsedAt?: number
  /** 累计调用次数 */
  calls: number
}

/**
 * 成员身上的工具授权存的就是工具名（read_file 这种），不是描述符 id。
 * 授权和运行时执行必须用同一个键，否则模型接上之后一个工具都发不出去。
 */
export type GrantedTool = string

/* ─────────────────────────── 沙箱 ─────────────────────────── */

export type PolicyLevel = 'allow' | 'ask' | 'deny'

export interface SandboxPolicy {
  /** 可读写根目录 */
  workspaceRoot: string
  /** 拦截 rm -rf / 格式化等破坏性命令 */
  blockDestructive: boolean
  /** 出网 */
  network: PolicyLevel
  /** 工作区外写入 */
  writeOutside: PolicyLevel
  /** 起子进程 */
  shell: PolicyLevel
  /** 单次操作超时 */
  timeoutSec: number
  /** 命中拦截时的行为 */
  onBlock: 'reject' | 'ask-user'
}

/* ─────────────────────────── 模型接入 ─────────────────────────── */

export interface EndpointProfile {
  id: string
  label: string
  baseUrl: string
  /** 是否已填 key。UI 永不回显 key 本体 */
  hasKey: boolean
  /** 连通性最近一次探测 */
  reachable?: boolean
}

export interface AppSettings {
  theme: ThemeMode
  endpointId: string
  defaultModel: string
  sandbox: SandboxPolicy
  /** 当前权限预设。/permission 切的就是这个，设置页改单项也会反推到这里 */
  permissionPreset: PermissionPresetId
  /** 上下文超过该 token 数触发压缩 */
  compactThresholdTokens: number
  /** 记忆 Agent 挂掉时，用算法直接存 session */
  memoryFallbackEnabled: boolean
  /** 不 @ 人时默认由队长应答 */
  captainAnswersByDefault: boolean
}

/* ─────────────────────────── 斜杠命令 ─────────────────────────── */

export type CommandGroup =
  | 'agent'
  | 'verify'
  | 'session'
  | 'sandbox'
  | 'memory'
  | 'help'

/** 命令的空参数输入描述。没有 input 的命令不接受参数。 */
export interface CommandInput {
  /** 面板里显示的占位提示 */
  hint: string
  /** 是否允许带附件调用 */
  attachments?: boolean
}

/** 破坏性命令的面板内二次确认闸门 */
export interface CommandConfirmation {
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
}

/**
 * 确认闸门是个函数而不是一个常量：同一条命令切到危险档才问，
 * 切到安全档不问。返回 undefined 表示这次不用拦。
 */
export type ConfirmationFor = (args: string | undefined) => CommandConfirmation | undefined

/**
 * 命令描述符。命令由各功能自己注册，不是一个全局写死的数组，
 * 这样加工具、加协作能力时不需要去改一张总表。
 */
export interface CommandDescriptor {
  /** 不含前导斜杠，全局唯一 */
  name: string
  /** 中文别名，输入中文也能命中 */
  aliases: string[]
  /** 面板里的一行说明 */
  description: string
  group: CommandGroup
  input?: CommandInput
  confirmation?: ConfirmationFor
  /**
   * 这条命令现在能不能真跑。false 的命令仍然出现在面板里（可发现），
   * 但会被灰掉并给出原因，不装作能用。
   */
  ready: boolean
  /** ready 为 false 时的原因，会显示在面板行和结算文案里 */
  blockedReason?: string
}

/** 命令的结算结果。成功可以不带文案，错误必须说清为什么。 */
export interface CommandResult {
  kind: 'success' | 'error'
  text?: string
}

/**
 * 会话流里的一条命令记录。run 与 done 成对出现，
 * 所以命令在会话里是一行可展开的痕迹，不是弹一下就没了的 toast。
 */
export interface CommandRecord {
  /** run/done 的配对 id */
  id: string
  /** 命令名，不含斜杠 */
  name: string
  /** 用户敲的整行，含参数，原样保留 */
  raw: string
  /** 解析出的参数，无参时为 undefined */
  args?: string
  status: 'running' | 'success' | 'error'
  /** 结算文案 */
  text?: string
  startedAt: number
  finishedAt?: number
  /** 耗时 */
  durationMs?: number
}

/* ─────────────────────────── 权限预设 ─────────────────────────── */

export type PermissionPresetId = 'readonly' | 'workspace' | 'full'

export interface PermissionPreset {
  id: PermissionPresetId
  label: string
  /** 一句话讲清这一档放行到哪 */
  description: string
  /** 切到这一档时，沙箱策略会被改成什么 */
  policy: Pick<SandboxPolicy, 'network' | 'writeOutside' | 'shell' | 'onBlock' | 'blockDestructive'>
  /** 放开到危险档，切换时需要确认 */
  dangerous: boolean
}

/* ─────────────────────────── 启动引导 ─────────────────────────── */

export type OnboardingStep = 'welcome' | 'endpoint' | 'workspace' | 'members' | 'done'

export type OnboardingCompletion = 'completed' | 'skipped' | null

/**
 * 引导进度是可续跑的：中途关掉，下次打开接着走。
 * 每一步都收集一个真的会被应用的偏好，没有凑数的页。
 */
export interface OnboardingProgress {
  version: 1
  step: OnboardingStep
  /** 引导期间选的主题，落到 settings.theme */
  theme: ThemeMode | null
  /** 选定的接入点 */
  endpointId: string | null
  /** 选定的工作区根目录 */
  workspaceRoot: string
  /** 确认过的队长 id */
  captainId: string | null
  completion: OnboardingCompletion
  /** 引导内容版本号， materially 改动时 bump，老用户会重新看到 */
  contentVersion: string
}
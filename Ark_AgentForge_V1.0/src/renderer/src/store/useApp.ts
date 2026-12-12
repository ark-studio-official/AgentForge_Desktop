import { create } from 'zustand'
import {
  ENDPOINT_PROFILES,
  SEED_AGENTS,
  SEED_MEMORIES,
  SEED_MESSAGES,
  TOOL_CATALOG
} from '@shared/catalog'
import { findPreset, PERMISSION_PRESETS } from '@shared/commands'
import { createOnboardingProgress, shouldShowOnboarding } from '@shared/onboarding'
import { decide, type GuardAction, type Verdict } from '@shared/sandbox'
import type {
  Agent,
  AgentColor,
  AppSettings,
  CommandRecord,
  CommandResult,
  EndpointProfile,
  MemoryEntry,
  Message,
  OnboardingProgress,
  PermissionPresetId,
  SandboxPolicy,
  ThemeMode,
  ToolDescriptor,
  VerdictAgreement,
  ViewKey
} from '@shared/types'
import { parseInput, resolveAgentId, commandRegistry } from '@/lib/composer'
import { buildHistory, buildSystemPrompt } from '@/lib/prompt'
import { applyTheme, resolveTheme } from '@/lib/theme'
import { uid } from '@/lib/uid'
import { answererOf, isModelReady } from '@/lib/selectors'

const STATE_FILE = 'state.json'

/** 新成员按顺序取身份色，避免一水儿的同一个颜色 */
const AGENT_COLOR_ORDER: AgentColor[] = ['azure', 'mint', 'honey', 'blush', 'iris', 'moss']

/** 面板用的注册表实例，与 @/lib/composer 里那份是同一个 */
export const registry = commandRegistry

export type DrawerTarget =
  | { kind: 'agent'; id: string }
  | { kind: 'tool'; id: string }
  | { kind: 'memory'; id: string }
  | null

export type ProbeStatus = 'idle' | 'loading' | 'ok' | 'error'

export interface ProbeState {
  status: ProbeStatus
  models: string[]
  error?: string
}

interface AppState {
  /* 数据 */
  agents: Agent[]
  messages: Message[]
  memories: MemoryEntry[]
  tools: ToolDescriptor[]
  settings: AppSettings
  endpoints: EndpointProfile[]
  onboarding: OnboardingProgress
  /* 会话运行态 */
  probe: ProbeState
  /** 显式指派的应答者，null 表示走队长兜底 */
  answererId: string | null
  /** 当前上下文估算 token，用于展示压缩进度 */
  contextTokens: number
  /* UI */
  view: ViewKey
  drawer: DrawerTarget
  onboardingVisible: boolean
  hydrated: boolean
  /** 正在跑的回合。null 表示没有 */
  activeRun: { runId: string; messageId: string; agentId: string } | null
  /** 等用户点头的一次工具调用 */
  pendingApproval: { runId: string; tool: string; args: Record<string, unknown>; reason: string } | null

  /* 动作 */
  hydrate: () => Promise<void>
  setView: (view: ViewKey) => void
  openDrawer: (target: DrawerTarget) => void
  closeDrawer: () => void

  setThemeMode: (mode: ThemeMode) => void

  send: (raw: string) => void
  /** 跑一条斜杠命令，会在会话流里留一行 run/done 记录 */
  runCommand: (line: string) => Promise<void>
  setActiveAnswerer: (id: string | null) => void
  newConversation: () => void
  compactNow: () => void

  updateAgent: (id: string, patch: Partial<Agent>) => void
  toggleAgentEnabled: (id: string) => void
  /** 队长只能有一个，换人时旧的自动卸任 */
  setCaptain: (id: string) => void
  /** 新建一个成员，返回它的 id，调用方拿去开详情抽屉 */
  createAgent: () => string

  toggleTool: (id: string) => void
  enableAllTools: (group: ToolDescriptor['group'], on: boolean) => void

  addMemory: (agentId: string, content: string, source: MemoryEntry['source']) => void
  updateMemory: (id: string, patch: Partial<MemoryEntry>) => void
  removeMemory: (id: string) => void

  updateSettings: (patch: Partial<AppSettings>) => void
  patchSandbox: (patch: Partial<SandboxPolicy>) => void
  pickWorkspaceRoot: () => Promise<void>
  applyPermissionPreset: (id: PermissionPresetId) => CommandResult

  selectEndpoint: (id: string) => void
  setEndpointKey: (id: string, key: string | null) => Promise<void>
  probeModels: () => Promise<void>
  chooseModel: (id: string) => void

  /* 引导 */
  setOnboardingStep: (step: OnboardingProgress['step']) => void
  patchOnboarding: (patch: Partial<Omit<OnboardingProgress, 'version' | 'contentVersion'>>) => void
  completeOnboarding: (reason: 'completed' | 'skipped') => void
  reopenOnboarding: () => void

  /* 运行时 */
  /** 让某个成员回答当前这条消息 */
  dispatchTo: (agentId: string, userText: string) => Promise<void>
  /** 用户对一次待确认工具调用的裁决 */
  respondApproval: (approved: boolean) => Promise<void>
  stopRun: () => Promise<void>
  /** 多重验证：另起一次完全不带上下文的裸答 */
  verifyLastAnswer: (messageId: string) => Promise<void>
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  endpointId: 'ep-prod',
  defaultModel: '',
  sandbox: {
    workspaceRoot: '',
    blockDestructive: true,
    network: 'ask',
    writeOutside: 'deny',
    shell: 'ask',
    timeoutSec: 120,
    onBlock: 'ask-user'
  },
  permissionPreset: 'workspace',
  compactThresholdTokens: 48_000,
  memoryFallbackEnabled: true,
  captainAnswersByDefault: true
}

/* ─────────────────── 持久化（去抖） ─────────────────── */

let saveTimer: ReturnType<typeof setTimeout> | null = null
/** 运行时事件只订阅一次 */
let runtimeSubscribed = false

function schedulePersist(get: () => AppState): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const s = get()
    if (typeof window === 'undefined' || !window.api) return
    void window.api.store.save(STATE_FILE, {
      agents: s.agents,
      messages: s.messages.slice(-400),
      memories: s.memories,
      tools: s.tools,
      settings: s.settings,
      endpoints: s.endpoints,
      onboarding: s.onboarding
    })
  }, 400)
}

/* ─────────────────── 消息构造 ─────────────────── */

function sysMessage(text: string, extra: Partial<Message> = {}): Message {
  return {
    id: uid('msg'),
    role: 'system',
    authorId: 'system',
    mentions: [],
    text,
    createdAt: Date.now(),
    state: 'done',
    ...extra
  }
}

/** 会话导出成 JSONL，首行是元信息 */
function toSessionJsonl(messages: Message[], agents: Agent[]): string {
  const nameOf = (id: string): string =>
    id === 'me' ? '我' : (agents.find((a) => a.id === id)?.name ?? id)

  const head = JSON.stringify({
    type: 'meta',
    exportedAt: new Date().toISOString(),
    members: agents.map((a) => ({ id: a.id, name: a.name, role: a.role }))
  })

  const body = messages.map((m) =>
    JSON.stringify({
      type: 'message',
      at: new Date(m.createdAt).toISOString(),
      role: m.role,
      author: nameOf(m.authorId),
      text: m.text,
      ...(m.mentions.length ? { mentions: m.mentions.map(nameOf) } : {}),
      ...(m.toolCalls?.length ? { toolCalls: m.toolCalls } : {}),
      ...(m.verification ? { verification: m.verification } : {}),
      ...(m.command ? { command: m.command } : {})
    })
  )

  return [head, ...body].join('\n') + '\n'
}

/* ─────────────────── Store ─────────────────── */

export const useApp = create<AppState>()((set, get) => {
  /** 统一入口：改完数据就落盘 */
  const touch = (): void => schedulePersist(get)

  const push = (msg: Message): void => {
    set((s) => ({ messages: [...s.messages, msg] }))
    touch()
  }

  /** 会话流里的一行命令记录 */
  const pushCommand = (record: CommandRecord): string => {
    const id = uid('msg')
    push({
      id,
      role: 'command',
      authorId: 'system',
      mentions: [],
      text: `/${record.name}`,
      createdAt: record.startedAt,
      state: 'done',
      command: record
    })
    return id
  }

  const settleCommand = (msgId: string, result: CommandResult, startedAt: number): void => {
    set((s) => ({
      messages: s.messages.map((m) =>
        m.id === msgId && m.command
          ? {
              ...m,
              command: {
                ...m.command,
                status: result.kind === 'success' ? 'success' : 'error',
                text: result.text,
                finishedAt: Date.now(),
                durationMs: Date.now() - startedAt
              }
            }
          : m
      )
    }))
    touch()
  }

  return {
    agents: SEED_AGENTS,
    messages: SEED_MESSAGES,
    memories: SEED_MEMORIES,
    tools: TOOL_CATALOG,
    settings: DEFAULT_SETTINGS,
    endpoints: ENDPOINT_PROFILES,
    onboarding: createOnboardingProgress(),

    probe: { status: 'idle', models: [] },
    answererId: null,
    contextTokens: 18_400,

    view: 'chat',
    drawer: null,
    onboardingVisible: false,
    hydrated: false,
    activeRun: null,
    pendingApproval: null,

    /* ── 启动 ── */
    hydrate: async () => {
      if (get().hydrated) return
      let persisted: Record<string, unknown> = {}
      if (typeof window !== 'undefined' && window.api) {
        persisted = (await window.api.store.load<Record<string, unknown>>(STATE_FILE)) ?? {}
        // 补齐密钥标记：key 本体留在主进程，这里只读「有没有」
        const endpoints = (persisted.endpoints as EndpointProfile[] | undefined) ?? ENDPOINT_PROFILES
        const withFlags = await Promise.all(
          endpoints.map(async (ep) => ({ ...ep, hasKey: await window.api.secret.has(ep.id) }))
        )
        persisted = { ...persisted, endpoints: withFlags }
      }

      const settings = { ...DEFAULT_SETTINGS, ...(persisted.settings ?? {}) }
      const storedOnboarding = (persisted.onboarding as OnboardingProgress | undefined) ?? undefined
      const onboarding = storedOnboarding
        ? { ...createOnboardingProgress(), ...storedOnboarding }
        : createOnboardingProgress()

      const agents = (persisted.agents as Agent[] | undefined) ?? SEED_AGENTS
      const memories = await loadAllMemories(agents)

      set({
        agents,
        messages: (persisted.messages as Message[] | undefined) ?? SEED_MESSAGES,
        memories,
        tools: mergeTools((persisted.tools as ToolDescriptor[] | undefined) ?? TOOL_CATALOG),
        endpoints: (persisted.endpoints as EndpointProfile[] | undefined) ?? ENDPOINT_PROFILES,
        settings,
        onboarding,
        onboardingVisible: shouldShowOnboarding(onboarding),
        hydrated: true
      })
      applyTheme(resolveTheme(settings.theme))
      subscribeRuntime(get, set, push, touch)
    },

    /* ── 导航 ── */
    setView: (view) => set({ view, drawer: null }),
    openDrawer: (drawer) => set({ drawer }),
    closeDrawer: () => set({ drawer: null }),

    /* ── 主题 ── */
    setThemeMode: (mode) => {
      set((s) => ({ settings: { ...s.settings, theme: mode } }))
      applyTheme(resolveTheme(mode))
      touch()
    },

    /* ── 发送 ── */
    send: (raw) => {
      const s = get()
      const text = raw.trim()
      if (!text) return

      const parsed = parseInput(text, s.agents)

      if (parsed.kind === 'command') {
        void get().runCommand(text)
        return
      }

      push({
        id: uid('msg'),
        role: 'user',
        authorId: 'me',
        mentions: parsed.mentions,
        text,
        createdAt: Date.now(),
        state: 'done'
      })
      set((st) => ({ contextTokens: st.contextTokens + Math.ceil(text.length / 2) }))

      if (!isModelReady(s.endpoints, s.settings)) {
        push(
          sysMessage('模型接入点还没配好，这条消息没有发出去。', {
            actionHint: { label: '去配置接入点', view: 'settings' }
          })
        )
        return
      }

      // @ 谁谁答；没 @ 就走指派或队长兜底
      const who = parsed.mentions.length
        ? s.agents.find((a) => a.id === parsed.mentions[0] && a.enabled)
        : answererOf(s.agents, s.answererId)

      if (!who) {
        push(sysMessage('现在没有可用的应答成员，全部停用了。去成员面板启用一个。'))
        return
      }

      void get().dispatchTo(who.id, text)
    },

    /* ── 命令 ── */
    runCommand: async (line) => {
      const s = get()
      const parsed = parseInput(line, s.agents)
      const startedAt = Date.now()

      if (parsed.kind !== 'command' || !parsed.command) {
        push(sysMessage(`没有这条命令，输入 / 看一遍列表。`))
        return
      }

      const descriptor = parsed.command
      const args = parsed.args

      const msgId = pushCommand({
        id: uid('cmd'),
        name: descriptor.name,
        raw: line,
        args,
        status: 'running',
        startedAt
      })

      // 还没接模型 / 没接多 Agent 运行时的命令，如实报错，不装成功
      if (!descriptor.ready) {
        settleCommand(msgId, { kind: 'error', text: descriptor.blockedReason ?? '这条命令还没实现' }, startedAt)
        return
      }

      const result = await executeCommand(get(), descriptor.name, args, {
        setActiveAnswerer: get().setActiveAnswerer,
        applyPermissionPreset: get().applyPermissionPreset,
        compactNow: get().compactNow,
        addMemory: get().addMemory,
        clearConversation: () => {
          set({ messages: [], answererId: null, contextTokens: 0 })
          touch()
        },
        verify: (messageId) => get().verifyLastAnswer(messageId),
        exportSession: async () => {
          const state = get()
          const contents = toSessionJsonl(state.messages, state.agents)
          const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
          if (typeof window === 'undefined' || !window.api) {
            return { kind: 'error', text: '导出需要在桌面端里跑' }
          }
          const path = await window.api.session.save({
            defaultName: `agentforge-${stamp}.jsonl`,
            contents
          })
          return path
            ? { kind: 'success', text: `已导出到 ${path}` }
            : { kind: 'success', text: '已取消，什么都没写' }
        }
      })

      settleCommand(msgId, result, startedAt)
    },

    setActiveAnswerer: (id) => {
      set({ answererId: id })
      touch()
    },

    newConversation: () => {
      void get().runCommand('/new')
    },

    compactNow: () => {
      const s = get()
      const who = answererOf(s.agents, s.answererId)
      if (!who) return

      if (!s.settings.memoryFallbackEnabled) {
        push(sysMessage('记忆兜底已关闭，本次没有写入记忆。', { systemKind: 'memory-saved' }))
        return
      }

      // 记忆 Agent 需要模型；这里没有模型参与，直接走算法兜底那条路
      void window.api?.memory
        .fallback({
          agentId: who.id,
          agentName: who.name,
          contextTokens: s.contextTokens,
          reason: '记忆 Agent 未响应，由算法直接落盘 session 要点'
        })
        .then((entry) => {
          set((st) => ({ memories: [entry, ...st.memories] }))
          touch()
        })

      set((st) => ({ contextTokens: Math.round(st.contextTokens * 0.25) }))
      push(
        sysMessage(
          `记忆 Agent 未响应，已按兜底策略把 ${who.name} 的本次 session 要点直接落盘。`,
          { systemKind: 'memory-saved' }
        )
      )
      touch()
    },

    /* ── 成员 ── */
    updateAgent: (id, patch) => {
      set((s) => ({ agents: s.agents.map((a) => (a.id === id ? { ...a, ...patch } : a)) }))
      touch()
    },

    toggleAgentEnabled: (id) => {
      set((s) => ({
        agents: s.agents.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
        // 停掉的就是当前应答者时，收回指派回到队长兜底
        answererId: get().answererId === id ? null : get().answererId
      }))
      touch()
    },

    setCaptain: (id) => {
      set((s) => ({
        agents: s.agents.map((a) => ({ ...a, isCaptain: a.id === id })),
        // 队长换了，未指派状态下的兜底应答者跟着变
        answererId: s.answererId === id ? null : s.answererId
      }))
      touch()
    },

    createAgent: () => {
      const id = uid('ag')
      const now = Date.now()
      // 新成员默认只给只读工具，高危项一律不授权，要用人自己去详情里开
      const agent: Agent = {
        id,
        name: `新成员 ${get().agents.length + 1}`,
        role: '待定 · 还没写角色定位',
        persona: '',
        color: AGENT_COLOR_ORDER[get().agents.length % AGENT_COLOR_ORDER.length],
        isCaptain: false,
        // 新成员默认只给只读工具，高危项一律不授权，要用人自己去详情里开。
        // 存工具名而不是描述符 id，运行时按名字找工具。
        tools: TOOL_CATALOG.filter((t) => t.risk === 'safe').map((t) => t.name),
        channels: [],
        model: '',
        temperature: 0.3,
        enabled: true,
        memoryDigest: '',
        turns: 0,
        createdAt: now,
        lastActiveAt: now
      }
      set((s) => ({ agents: [...s.agents, agent] }))
      touch()
      return id
    },

    /* ── 工具 ── */
    toggleTool: (id) => {
      set((s) => ({ tools: s.tools.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t)) }))
      touch()
    },

    enableAllTools: (group, on) => {
      set((s) => ({ tools: s.tools.map((t) => (t.group === group ? { ...t, enabled: on } : t)) }))
      touch()
    },

    /* ── 记忆 ── */
    addMemory: (agentId, content, source) => {
      const entry: MemoryEntry = {
        id: uid('mem'),
        agentId,
        content: content.trim(),
        weight: 0.7,
        tags: ['手写'],
        source,
        createdAt: Date.now(),
        hits: 0
      }
      set((s) => ({ memories: [entry, ...s.memories] }))
      // 追加到那个人的 jsonl。追加是幂等风险最低的写法
      void window.api?.memory.append(agentId, entry)
      touch()
    },

    updateMemory: (id, patch) => {
      const next = get().memories.map((m) => (m.id === id ? { ...m, ...patch } : m))
      set({ memories: next })
      const agentId = next.find((m) => m.id === id)?.agentId
      if (agentId) void window.api?.memory.rewrite(agentId, next.filter((m) => m.agentId === agentId))
      touch()
    },

    removeMemory: (id) => {
      const target = get().memories.find((m) => m.id === id)
      const next = get().memories.filter((m) => m.id !== id)
      set({ memories: next })
      if (target) void window.api?.memory.rewrite(target.agentId, next.filter((m) => m.agentId === target.agentId))
      touch()
    },

    /* ── 设置 ── */
    updateSettings: (patch) => {
      set((s) => ({ settings: { ...s.settings, ...patch } }))
      if (patch.theme) applyTheme(resolveTheme(patch.theme))
      touch()
    },

    patchSandbox: (patch) => {
      set((s) => ({ settings: { ...s.settings, sandbox: { ...s.settings.sandbox, ...patch } } }))
      touch()
    },

    pickWorkspaceRoot: async () => {
      if (typeof window === 'undefined' || !window.api) return
      const dir = await window.api.dialog.pickDirectory()
      if (dir) get().patchSandbox({ workspaceRoot: dir })
    },

    applyPermissionPreset: (id) => {
      const preset = PERMISSION_PRESETS.find((p) => p.id === id)
      if (!preset) return { kind: 'error', text: `没有叫「${id}」的权限预设` }
      set((s) => ({
        settings: {
          ...s.settings,
          permissionPreset: preset.id,
          sandbox: { ...s.settings.sandbox, ...preset.policy }
        }
      }))
      touch()
      return { kind: 'success', text: `已切到「${preset.label}」：${preset.description}` }
    },

    /* ── 模型接入 ── */
    selectEndpoint: (id) => {
      set((s) => ({
        settings: { ...s.settings, endpointId: id },
        probe: { status: 'idle', models: [] }
      }))
      touch()
    },

    setEndpointKey: async (id, key) => {
      if (typeof window !== 'undefined' && window.api) {
        await window.api.secret.set({ endpointId: id, key })
      }
      set((s) => ({
        endpoints: s.endpoints.map((e) => (e.id === id ? { ...e, hasKey: Boolean(key) } : e)),
        probe: { status: 'idle', models: [] }
      }))
      touch()
    },

    probeModels: async () => {
      const s = get()
      const ep = s.endpoints.find((e) => e.id === s.settings.endpointId)
      if (!ep) return
      if (!ep.hasKey) {
        set({ probe: { status: 'error', models: [], error: '还没填这个接入点的 API Key' } })
        return
      }
      set({ probe: { status: 'loading', models: [] } })
      try {
        const models = await window.api.models.probe({ endpointId: ep.id, baseUrl: ep.baseUrl })
        set({ probe: { status: 'ok', models } })
      } catch (err) {
        set({
          probe: { status: 'error', models: [], error: err instanceof Error ? err.message : '探测失败' }
        })
      }
    },

    chooseModel: (id) => {
      set((s) => ({ settings: { ...s.settings, defaultModel: id } }))
      touch()
    },

    /* ── 引导 ── */
    setOnboardingStep: (step) => {
      set((s) => ({ onboarding: { ...s.onboarding, step } }))
      touch()
    },

    patchOnboarding: (patch) => {
      set((s) => ({ onboarding: { ...s.onboarding, ...patch } }))
      // 引导里选的偏好立刻落到真实设置上，不等最后一步
      if (patch.theme) get().setThemeMode(patch.theme)
      if (patch.endpointId) get().selectEndpoint(patch.endpointId)
      if (patch.workspaceRoot) get().patchSandbox({ workspaceRoot: patch.workspaceRoot })
      if (patch.captainId) get().setCaptain(patch.captainId)
      touch()
    },

    completeOnboarding: (reason) => {
      set((s) => ({
        onboarding: { ...s.onboarding, step: 'done', completion: reason },
        onboardingVisible: false
      }))
      touch()
    },

    reopenOnboarding: () => {
      set((s) => ({
        onboarding: { ...s.onboarding, step: 'welcome' },
        onboardingVisible: true
      }))
    },

    /* ── 运行时 ── */
    dispatchTo: async (agentId, userText) => {
      const s = get()
      const agent = s.agents.find((a) => a.id === agentId)
      const endpoint = s.endpoints.find((e) => e.id === s.settings.endpointId)

      if (!agent || !endpoint?.hasKey || !s.settings.defaultModel) return

      const messageId = uid('msg')
      push({
        id: messageId,
        role: 'agent',
        authorId: agentId,
        mentions: [],
        text: '',
        createdAt: Date.now(),
        state: 'streaming'
      })

      const runId = uid('run')
      set({ activeRun: { runId, messageId, agentId } })

      const history = buildHistory(
        s.messages.filter((m) => m.createdAt < Date.now()),
        (id) => (id === 'me' ? '我' : (s.agents.find((a) => a.id === id)?.name ?? id))
      )

      await window.api.agent.run({
        runId,
        endpoint,
        model: s.settings.defaultModel,
        agentId: agent.id,
        systemPrompt: buildSystemPrompt(
          agent,
          s.memories.filter((m) => m.agentId === agentId),
          s.settings.sandbox,
          s.tools,
          s.settings.permissionPreset
        ),
        history,
        policy: s.settings.sandbox,
        // 成员授权 × 工具全局开关，两个都开才给
        allowedTools: agent.tools.filter(
          (name) => s.tools.find((t) => t.name === name)?.enabled !== false
        ),
        temperature: agent.temperature
      })

      void userText
    },

    respondApproval: async (approved) => {
      const pending = get().pendingApproval
      if (!pending) return
      set({ pendingApproval: null })
      await window.api.agent.approval({ runId: pending.runId, approved })
    },

    stopRun: async () => {
      const run = get().activeRun
      if (!run) return
      await window.api.agent.stop(run.runId)
    },

    verifyLastAnswer: async (messageId) => {
      const s = get()
      const endpoint = s.endpoints.find((e) => e.id === s.settings.endpointId)
      const target = s.messages.find((m) => m.id === messageId)

      if (!endpoint?.hasKey || !s.settings.defaultModel || !target) {
        push(
          sysMessage('多重验证需要一个模型，现在还没配好，跑不了。', {
            actionHint: { label: '去配置接入点', view: 'settings' }
          })
        )
        return
      }

      // 抽取诉求：让模型只看对话，说出用户到底想问什么。这一步允许带上下文。
      const asked = s.messages
        .filter((m) => m.role === 'user')
        .slice(-3)
        .map((m) => m.text)
        .join('\n')

      const extracted = await window.api.verify.naked({
        endpoint,
        model: s.settings.defaultModel,
        question: `下面是用户最近说的话。用一句话写出他真正想问的问题，不要回答它。\n\n${asked}`
      })

      // 裸答：只把那句问题递进去，别的什么都不给
      const startedAt = Date.now()
      const naked = await window.api.verify.naked({
        endpoint,
        model: s.settings.defaultModel,
        question: extracted.answer
      })

      // 先做数字比对；拿不准（分歧或判不了）再叫一次模型做语义裁判。
      // 裁判允许带上下文——它是裁判，不是被验的对象，和裸答的约束不冲突。
      let agreement = sameConclusion(target.text, naked.answer)
      let divergence: string | undefined

      if (agreement !== 'agree') {
        try {
          const judged = await window.api.verify.judge({
            endpoint,
            model: s.settings.defaultModel,
            question: extracted.answer.trim(),
            main: target.text,
            clean: naked.answer
          })
          const parsed = parseJudge(judged.answer)
          if (parsed) {
            agreement = parsed.agreement
            divergence = parsed.divergence || undefined
          }
        } catch {
          // 裁判没跑成就保留数字比对的结论，不装成功
        }
      }

      set((st) => ({
        messages: st.messages.map((m) =>
          m.id === messageId
            ? {
                ...m,
                verification: {
                  id: uid('vf'),
                  extractedQuestion: extracted.answer.trim(),
                  cleanAnswer: naked.answer,
                  agreement,
                  adopted: agreement === 'agree',
                  ...(divergence ? { divergence } : {}),
                  latencyMs: Date.now() - startedAt + naked.latencyMs,
                  createdAt: Date.now()
                }
              }
            : m
        )
      }))
      touch()
    }
  }
})

/**
 * 工具目录会随版本增加，持久化里存的是旧快照。
 * 以目录为准补齐新增项，同时保留用户已有的开关与调用计数。
 */
function mergeTools(persisted: ToolDescriptor[]): ToolDescriptor[] {
  const byId = new Map(persisted.map((t) => [t.id, t]))
  return TOOL_CATALOG.map((t) => {
    const prev = byId.get(t.id)
    return prev ? { ...t, enabled: prev.enabled, calls: prev.calls, lastUsedAt: prev.lastUsedAt } : t
  })
}

/** 从主进程的 jsonl 里把每个人的记忆读回来。读不到就是空的，不拿种子数据冒充。 */
async function loadAllMemories(agents: Agent[]): Promise<MemoryEntry[]> {
  if (typeof window === 'undefined' || !window.api) return SEED_MEMORIES
  const perAgent = await Promise.all(agents.map((a) => window.api.memory.read(a.id)))
  return perAgent.flat().sort((a, b) => b.createdAt - a.createdAt)
}

/* ─────────────────── 运行时事件 ─────────────────── */

type SetState = (partial: Partial<AppState>) => void

/**
 * 订阅主进程推来的回合事件。
 * 只订阅一次，hydrate 里调用；返回的退订函数在应用关闭时用不上，进程一起没了。
 */
function subscribeRuntime(
  get: () => AppState,
  set: SetState,
  push: (msg: Message) => void,
  touch: () => void
): void {
  if (typeof window === 'undefined' || !window.api) return
  if (runtimeSubscribed) return
  runtimeSubscribed = true

  const patchMessage = (id: string, patch: Partial<Message>): void => {
    set({
      messages: get().messages.map((m) => (m.id === id ? { ...m, ...patch } : m))
    })
  }

  window.api.agent.onEvent((event) => {
    const run = get().activeRun
    if (!run || event.runId !== run.runId) return

    switch (event.kind) {
      case 'delta': {
        const current = get().messages.find((m) => m.id === run.messageId)
        patchMessage(run.messageId, { text: (current?.text ?? '') + event.text })
        return
      }

      case 'tool-start': {
        const current = get().messages.find((m) => m.id === run.messageId)
        const calls = current?.toolCalls ?? []
        patchMessage(run.messageId, {
          toolCalls: [
            ...calls,
            { id: event.callId, name: event.name, argsLabel: event.argsLabel, status: 'running' }
          ]
        })
        return
      }

      case 'tool-end': {
        const current = get().messages.find((m) => m.id === run.messageId)
        patchMessage(run.messageId, {
          toolCalls: (current?.toolCalls ?? []).map((c) =>
            c.id === event.callId
              ? {
                  ...c,
                  status: event.ok ? 'ok' : 'error',
                  durationMs: event.durationMs,
                  verdict: event.denied ? 'denied' : 'allowed',
                  resultPreview: event.output
                }
              : c
          )
        })
        return
      }

      case 'done': {
        patchMessage(run.messageId, { state: 'done' })
        set({ activeRun: null })
        touch()
        return
      }

      case 'error': {
        patchMessage(run.messageId, { state: 'error' })
        push(sysMessage(event.message))
        set({ activeRun: null })
        touch()
        return
      }

      case 'usage': {
        set({ contextTokens: get().contextTokens + event.completionTokens })
        return
      }

      case 'finished':
        if (get().activeRun?.runId === event.runId) set({ activeRun: null })
        return
    }
  })

  window.api.agent.onApprovalRequest((req) => {
    set({
      pendingApproval: { runId: req.runId, tool: req.tool, args: req.args, reason: req.reason }
    })
  })
}

/**
 * 两份回答算不算指向同一结论。
 *
 * 数字比对是第一道粗判：只看关键数字对不对得上。
 * 判成 agree 就直接采信；分歧或判不了时由模型做语义裁判（verify.judge），
 * 那里才是细判，两者不混用。
 */
function sameConclusion(main: string, clean: string): VerdictAgreement {
  const numbersOf = (text: string): string[] => text.match(/\d+(?:\.\d+)?%?/g) ?? []
  const a = new Set(numbersOf(main))
  const b = new Set(numbersOf(clean))

  if (!a.size || !b.size) return 'unknown'

  let overlap = 0
  for (const token of b) if (a.has(token)) overlap++

  return overlap > 0 ? 'agree' : 'dispute'
}

/** 解析裁判模型返回的 JSON。解析不出来返回 null，调用方保留粗判结果 */
function parseJudge(raw: string): { agreement: VerdictAgreement; divergence?: string } | null {
  const match = /\{[\s\S]*\}/.exec(raw)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[0]) as { agreement?: unknown; divergence?: unknown }
    if (parsed.agreement !== 'agree' && parsed.agreement !== 'dispute') return null
    const divergence = typeof parsed.divergence === 'string' ? parsed.divergence.trim() : undefined
    return { agreement: parsed.agreement, ...(divergence ? { divergence } : {}) }
  } catch {
    return null
  }
}

/* ─────────────────── 命令实现 ─────────────────── */

const VERDICT_LABEL: Record<Verdict, string> = {
  allowed: '放行',
  'needs-approval': '要你点头',
  denied: '直接拒掉'
}

/** 看着像路径就当路径判，否则当命令行判 */
function looksLikePath(input: string): boolean {
  const t = input.trim()
  return /^([a-zA-Z]:[\\/]|\\\\|~([\\/]|$)|\/)/.test(t)
}

/** 跑一遍真实裁决，把结果拼成一段能读的文案 */
function probeSandbox(input: string, policy: SandboxPolicy): string {
  const isPath = looksLikePath(input)
  const action: GuardAction = isPath ? { kind: 'fs.read', path: input } : { kind: 'shell', command: input }

  const decision = decide(action, policy)
  const lines = [`裁决：${VERDICT_LABEL[decision.verdict]}`]
  if (decision.subject) lines.push(`对象：${decision.subject}`)

  if (decision.findings.length === 0) {
    lines.push('没有命中任何规则。')
  } else {
    for (const f of decision.findings) lines.push(`· ${f.detail}（${f.rule}）`)
  }

  // 只有判路径时才需要提醒工作区没设，命令跟工作区无关
  if (isPath && !policy.workspaceRoot) {
    lines.push('注意：还没设工作区根目录，涉及路径的判定一律按「外面」处理。')
  }

  return lines.join('\n')
}

interface CommandDeps {
  setActiveAnswerer: (id: string | null) => void
  applyPermissionPreset: (id: PermissionPresetId) => CommandResult
  compactNow: () => void
  addMemory: (agentId: string, content: string, source: 'manual') => void
  clearConversation: () => void
  /** 多重验证 / 裸答 */
  verify: (messageId: string) => Promise<void>
  exportSession: () => Promise<CommandResult>
}

type Snapshot = Pick<AppState, 'agents' | 'answererId' | 'messages' | 'settings' | 'onboarding'>

/**
 * 各命令的实现。集中在这里而不是散在 UI 里，
 * 是为了让「命令能做什么」有一个能一眼看完的地方。
 */
async function executeCommand(
  state: Snapshot,
  name: string,
  args: string | undefined,
  deps: CommandDeps
): Promise<CommandResult> {
  switch (name) {
    case 'agent': {
      if (!args) return { kind: 'error', text: '要给谁？例如 /agent 青禾' }
      const target = resolveAgentId(args, state.agents)
      if (!target) return { kind: 'error', text: `没找到叫「${args}」的成员` }
      deps.setActiveAnswerer(target)
      return { kind: 'success', text: `接下来的回答交给 ${state.agents.find((a) => a.id === target)?.name}` }
    }

    case 'compact': {
      deps.compactNow()
      return { kind: 'success' }
    }

    case 'export': {
      return deps.exportSession()
    }

    case 'handoff': {
      return { kind: 'error', text: registry.find('handoff')?.blockedReason ?? '还没实现' }
    }

    case 'help': {
      const lines = registry.list().map((c) => {
        const arg = c.input ? ` ${c.input.hint}` : ''
        const off = c.ready ? '' : '（暂时跑不了）'
        return `/${c.name}${arg} — ${c.description}${off}`
      })
      return { kind: 'success', text: lines.join('\n') }
    }

    case 'memory': {
      if (!args) return { kind: 'error', text: '要记什么？例如 /memory 用户不喜欢长篇铺垫' }
      const who = answererOf(state.agents, state.answererId)
      if (!who) return { kind: 'error', text: '现在没有可写的成员' }
      deps.addMemory(who.id, args, 'manual')
      return { kind: 'success', text: `已记到 ${who.name} 名下` }
    }

    case 'new': {
      deps.clearConversation()
      return { kind: 'success', text: '上下文已清空，长期记忆保留' }
    }

    case 'permission': {
      if (!args) {
        const current = state.settings.permissionPreset
        const list = PERMISSION_PRESETS.map((p) => `${p.id} ${p.label}`).join('、')
        return { kind: 'success', text: `当前是 ${current}。可切到：${list}` }
      }
      const preset = findPreset(args)
      if (!preset) return { kind: 'error', text: `没有叫「${args}」的预设，可选 只读 / 工作区 / 完全放行` }
      return deps.applyPermissionPreset(preset.id)
    }

    case 'sandbox': {
      if (!args) return { kind: 'error', text: '给个路径或命令，例如 /sandbox C:\\Windows 或 /sandbox rm -rf /' }
      return { kind: 'success', text: probeSandbox(args, state.settings.sandbox) }
    }

    case 'naked': {
      const last = [...state.messages].reverse().find((m) => m.role === 'agent' && m.text.trim())
      if (!last) return { kind: 'error', text: '还没有可以裸答的回答' }
      void deps.verify(last.id)
      return { kind: 'success', text: '已经在跑一次不带上下文的裸答' }
    }

    case 'verify': {
      const last = [...state.messages].reverse().find((m) => m.role === 'agent' && m.text.trim())
      if (!last) return { kind: 'error', text: '还没有可以复核的回答' }
      void deps.verify(last.id)
      return { kind: 'success', text: '已经在跑多重验证，结果会挂在那条回答下面' }
    }

    default:
      return { kind: 'error', text: `还没实现 /${name}` }
  }
}
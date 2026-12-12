import { contextBridge, ipcRenderer } from 'electron'
import type { GuardAction, GuardDecision } from '../shared/sandbox'
import type { EndpointProfile, MemoryEntry, SandboxPolicy } from '../shared/types'
import type { ChatMessage } from '../main/llm'

/**
 * 渲染层能用到的全部能力。
 * 约定：密钥类数据只返回布尔标记，绝不把内容穿过 contextBridge。
 */
const api = {
  window: {
    minimize: (): void => {
      void ipcRenderer.invoke('window:minimize')
    },
    toggleMaximize: (): void => {
      void ipcRenderer.invoke('window:toggle-maximize')
    },
    close: (): void => {
      void ipcRenderer.invoke('window:close')
    },
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
    /** 订阅最大化状态变化，标题栏按钮图标要用 */
    onMaximizeState: (cb: (maximized: boolean) => void): (() => void) => {
      const handler = (_e: unknown, maximized: boolean): void => cb(maximized)
      ipcRenderer.on('window:maximize-state', handler)
      return () => ipcRenderer.removeListener('window:maximize-state', handler)
    }
  },

  theme: {
    /** 同步窗口底色，避免主题切换时闪一下白/黑 */
    setBackground: (theme: 'light' | 'dark'): void => {
      void ipcRenderer.invoke('theme:set-background', theme)
    }
  },

  store: {
    load: <T>(file: string): Promise<T | null> => ipcRenderer.invoke('store:load', file),
    save: (file: string, value: unknown): Promise<boolean> => ipcRenderer.invoke('store:save', file, value)
  },

  secret: {
    set: (args: { endpointId: string; key: string | null }): Promise<void> =>
      ipcRenderer.invoke('secret:set', args),
    has: (endpointId: string): Promise<boolean> => ipcRenderer.invoke('secret:has', endpointId)
  },

  dialog: {
    pickDirectory: (): Promise<string | null> => ipcRenderer.invoke('dialog:pick-directory')
  },

  session: {
    /** 返回实际写入的路径，用户取消时返回 null */
    save: (args: { defaultName: string; contents: string }): Promise<string | null> =>
      ipcRenderer.invoke('session:save', args)
  },

  models: {
    probe: (args: { endpointId: string; baseUrl: string }): Promise<string[]> =>
      ipcRenderer.invoke('models:probe', args)
  },

  memory: {
    read: (agentId: string): Promise<MemoryEntry[]> => ipcRenderer.invoke('memory:read', agentId),
    append: (agentId: string, entry: MemoryEntry): Promise<void> =>
      ipcRenderer.invoke('memory:append', agentId, entry),
    rewrite: (agentId: string, entries: MemoryEntry[]): Promise<void> =>
      ipcRenderer.invoke('memory:rewrite', agentId, entries),
    /** 记忆 Agent 不可用时的兜底直存 */
    fallback: (args: {
      agentId: string
      agentName: string
      contextTokens: number
      reason: string
    }): Promise<MemoryEntry> => ipcRenderer.invoke('memory:fallback', args)
  },

  sandbox: {
    probe: (args: { kind: GuardAction['kind']; value: string; policy: SandboxPolicy }): Promise<GuardDecision> =>
      ipcRenderer.invoke('sandbox:probe', args)
  },

  agent: {
    run: (args: {
      runId: string
      endpoint: EndpointProfile
      model: string
      agentId: string
      systemPrompt: string
      history: ChatMessage[]
      policy: SandboxPolicy
      allowedTools: string[]
      temperature?: number
    }): Promise<void> => ipcRenderer.invoke('agent:run', args),
    stop: (runId: string): Promise<void> => ipcRenderer.invoke('agent:stop', runId),
    /** 用户对一次待确认调用的裁决 */
    approval: (args: { runId: string; approved: boolean }): Promise<boolean> =>
      ipcRenderer.invoke('agent:approval', args),
    onEvent: (cb: (event: AgentEvent) => void): (() => void) => {
      const handler = (_e: unknown, event: AgentEvent): void => cb(event)
      ipcRenderer.on('agent:event', handler)
      return () => ipcRenderer.removeListener('agent:event', handler)
    },
    onApprovalRequest: (cb: (req: ApprovalRequest) => void): (() => void) => {
      const handler = (_e: unknown, req: ApprovalRequest): void => cb(req)
      ipcRenderer.on('agent:approval-request', handler)
      return () => ipcRenderer.removeListener('agent:approval-request', handler)
    }
  },

  verify: {
    /** 完全不带上下文的裸答。这就是「不给上下文」的实现方式 */
    naked: (args: {
      endpoint: EndpointProfile
      model: string
      question: string
    }): Promise<{ answer: string; latencyMs: number }> => ipcRenderer.invoke('verify:naked', args),
    /** 语义裁判：数字比对拿不准时再叫一次模型判一致性。这次允许带上下文，它是裁判不是被验对象 */
    judge: (args: {
      endpoint: EndpointProfile
      model: string
      question: string
      main: string
      clean: string
    }): Promise<{ answer: string; latencyMs: number }> => ipcRenderer.invoke('verify:judge', args)
  }
}

export type Api = typeof api

/* ── 运行时事件 ── */

export type AgentEvent =
  | { kind: 'delta'; runId: string; text: string }
  | { kind: 'tool-start'; runId: string; callId: string; name: string; argsLabel: string }
  | {
      kind: 'tool-end'
      runId: string
      callId: string
      ok: boolean
      output: string
      durationMs: number
      denied?: string
    }
  | { kind: 'usage'; runId: string; promptTokens: number; completionTokens: number }
  | { kind: 'done'; runId: string; text: string; rounds: number }
  | { kind: 'error'; runId: string; message: string }
  | { kind: 'finished'; runId: string }

export interface ApprovalRequest {
  runId: string
  tool: string
  args: Record<string, unknown>
  reason: string
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('api', api)
} else {
  // 仅在关闭 contextIsolation 的开发场景下生效，生产构建不会走到
  ;(window as unknown as { api: Api }).api = api
}

export type { EndpointProfile, GuardAction, GuardDecision }
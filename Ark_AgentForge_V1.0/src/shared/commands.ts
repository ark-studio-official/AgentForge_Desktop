import { createCommandRegistry, type CommandRegistry } from './command-registry'
import type { CommandDescriptor, CommandGroup, PermissionPreset } from './types'

/** 面板分组：order 决定分组先后，组内按命令名排 */
export const COMMAND_GROUP_META: Record<CommandGroup, { label: string; order: number }> = {
  verify: { label: '多重验证', order: 10 },
  agent: { label: '成员协作', order: 20 },
  session: { label: '会话', order: 30 },
  memory: { label: '记忆', order: 40 },
  sandbox: { label: '安全边界', order: 50 },
  help: { label: '其他', order: 90 }
}

export const COMMAND_GROUP_ORDER: CommandGroup[] = (
  Object.keys(COMMAND_GROUP_META) as CommandGroup[]
).sort((a, b) => COMMAND_GROUP_META[a].order - COMMAND_GROUP_META[b].order)

/**
 * 需要模型才能跑的命令统一给这个原因。
 * 它们照样出现在面板里——可发现比藏起来强——只是灰掉并说清楚为什么。
 */
const NEEDS_MODEL = '要等模型接入，现在跑不了'

export const COMMAND_DESCRIPTORS: readonly CommandDescriptor[] = [
  {
    name: 'agent',
    aliases: ['转交', '指派'],
    description: '把接下来的回答交给指定成员',
    group: 'agent',
    input: { hint: '<成员名>' },
    ready: true
  },
  {
    name: 'compact',
    aliases: ['压缩', '整理记忆'],
    description: '立即整理记忆并压缩上下文',
    group: 'session',
    ready: true
  },
  {
    name: 'export',
    aliases: ['导出'],
    description: '把本次会话导出成 JSONL',
    group: 'session',
    ready: true
  },
  {
    name: 'handoff',
    aliases: ['派活'],
    description: '把一个子任务派给指定成员去做',
    group: 'agent',
    input: { hint: '<成员名> <任务>' },
    ready: false,
    blockedReason: NEEDS_MODEL
  },
  {
    name: 'help',
    aliases: ['命令', '帮助'],
    description: '列出全部可用命令',
    group: 'help',
    ready: true
  },
  {
    name: 'memory',
    aliases: ['记一下', '备忘'],
    description: '给当前应答的成员手写一条记忆',
    group: 'memory',
    input: { hint: '<内容>' },
    ready: true
  },
  {
    name: 'new',
    aliases: ['新会话', '清空'],
    description: '清空当前上下文，长期记忆保留',
    group: 'session',
    confirmation: () => ({
      title: '开新会话？',
      description: '当前上下文会被清空。长期记忆保留，不会丢。',
      confirmLabel: '开新会话',
      cancelLabel: '取消'
    }),
    ready: true
  },
  {
    name: 'naked',
    aliases: ['裸答', '不给上下文'],
    description: '只要一份完全不给上下文的独立回答，不做比对',
    group: 'verify',
    ready: false,
    blockedReason: NEEDS_MODEL
  },
  {
    name: 'permission',
    aliases: ['权限', '沙箱'],
    description: '切换权限预设（网络 / 写入 / 子进程放行到哪）',
    group: 'sandbox',
    input: { hint: '<只读|工作区|完全放行>' },
    // 只有切到放开档才拦，切到只读或工作区不问
    confirmation: (args) => {
      const preset = args ? findPreset(args) : undefined
      if (!preset?.dangerous) return undefined
      return {
        title: `切到「${preset.label}」？`,
        description: `${preset.description} 这一档会让 AI 能动到工作区外面的东西。`,
        confirmLabel: '切过去',
        cancelLabel: '取消'
      }
    },
    ready: true
  },
  {
    name: 'sandbox',
    aliases: ['裁决', '自检'],
    description: '拿一个路径或命令跑一遍沙箱裁决，看当前策略会怎么判',
    group: 'sandbox',
    input: { hint: '<路径 或 命令>' },
    ready: true
  },
  {
    name: 'verify',
    aliases: ['验证', '复核'],
    description: '另起一个零上下文的模型裸答，再和主回答比对',
    group: 'verify',
    ready: true
  }
]

/** 默认注册表，渲染层和主进程都能直接用 */
export function createAppCommandRegistry(): CommandRegistry {
  const registry = createCommandRegistry()
  for (const descriptor of COMMAND_DESCRIPTORS) registry.register(descriptor)
  return registry
}

/* ─────────────────────────── 权限预设 ─────────────────────────── */

export const PERMISSION_PRESETS: readonly PermissionPreset[] = [
  {
    id: 'readonly',
    label: '只读',
    description: '不能写文件、不能出网、不能起进程。适合只看不动的场合。',
    policy: {
      network: 'deny',
      writeOutside: 'deny',
      shell: 'deny',
      onBlock: 'reject',
      blockDestructive: true
    },
    dangerous: false
  },
  {
    id: 'workspace',
    label: '工作区',
    description: '只能在工作区内读写；出网和起进程每次都问你。默认档。',
    policy: {
      network: 'ask',
      writeOutside: 'deny',
      shell: 'ask',
      onBlock: 'ask-user',
      blockDestructive: true
    },
    dangerous: false
  },
  {
    id: 'full',
    label: '完全放行',
    description: '出网、工作区外写入、起进程全部放开，只保留破坏性命令拦截。',
    policy: {
      network: 'allow',
      writeOutside: 'ask',
      shell: 'allow',
      onBlock: 'ask-user',
      blockDestructive: true
    },
    dangerous: true
  }
]

export function findPreset(id: string) {
  return PERMISSION_PRESETS.find((p) => p.id === id || p.label === id)
}
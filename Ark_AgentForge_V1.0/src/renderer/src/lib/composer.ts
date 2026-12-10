import { createAppCommandRegistry } from '@shared/commands'
import { parseCommand } from '@shared/command-registry'
import type { Agent, CommandDescriptor } from '@shared/types'

/** 应用级命令注册表。加命令去 @shared/commands 里注册，这里不用改。 */
export const commandRegistry = createAppCommandRegistry()

export interface ParsedInput {
  raw: string
  kind: 'command' | 'message'
  /** 解析到的命令；语法像命令但注册表里没有时为 undefined */
  command?: CommandDescriptor
  /** 命令名之后的原文，含分隔空白 */
  args?: string
  /** 正文里 @ 到的成员 id，只有普通消息才解析 */
  mentions: string[]
}

const MENTION_RE = /@([^\s@，,。；;：:！!？?、]+)/g

function findAgentsByName(token: string, agents: Agent[]): Agent[] {
  const t = token.toLowerCase()
  return agents.filter((a) => a.name.toLowerCase().startsWith(t) || a.name.toLowerCase().includes(t))
}

/**
 * 解析输入框内容。
 * 命令必须是第一个 token 且以 / 开头，否则整条按普通消息处理，
 * 避免正文里出现「/」被误判成命令。
 */
export function parseInput(raw: string, agents: Agent[]): ParsedInput {
  const trimmed = raw.trim()
  const base: ParsedInput = { raw, kind: 'message', mentions: [] }

  const parsed = parseCommand(trimmed)
  if (parsed) {
    base.kind = 'command'
    base.command = commandRegistry.resolve(parsed.name)
    base.args = parsed.rawInput.trim() || undefined
    return base
  }

  for (const match of trimmed.matchAll(MENTION_RE)) {
    const hit = findAgentsByName(match[1], agents)
    if (hit.length) base.mentions.push(hit[0].id)
  }
  return base
}

/** 命令面板的过滤：命令名前缀优先，别名和说明包含排后 */
export function filterCommands(query: string): readonly CommandDescriptor[] {
  const q = query.toLowerCase()
  const all = commandRegistry.list()
  if (!q) return all

  const prefix: CommandDescriptor[] = []
  const other: CommandDescriptor[] = []
  for (const cmd of all) {
    if (cmd.name.startsWith(q) || cmd.aliases.some((a) => a.toLowerCase().startsWith(q))) prefix.push(cmd)
    else if (cmd.name.includes(q) || cmd.description.includes(query) || cmd.aliases.some((a) => a.includes(query))) {
      other.push(cmd)
    }
  }
  return [...prefix, ...other]
}

/** @ 面板的模糊匹配：名字前缀优先，其余按包含排后 */
export function rankAgents(query: string, agents: Agent[]): Agent[] {
  const q = query.toLowerCase()
  if (!q) return agents
  const prefix: Agent[] = []
  const other: Agent[] = []
  for (const a of agents) {
    const name = a.name.toLowerCase()
    if (name.startsWith(q)) prefix.push(a)
    else if (name.includes(q) || a.role.toLowerCase().includes(q)) other.push(a)
  }
  return [...prefix, ...other]
}

/** 把成员名解析成 id，解析不到返回 undefined */
export function resolveAgentId(name: string | undefined, agents: Agent[]): string | undefined {
  if (!name) return undefined
  return findAgentsByName(name.trim(), agents)[0]?.id
}
import type { CommandDescriptor } from './types'

/**
 * 命令注册表。
 *
 * 照 DSH 的模型：命令由各自的功能注册进来，不是一张写死的总表。
 * 这样后面加协作能力、加工具时，只需要在那块功能里注册一条，
 * 面板和解析自动就认了。
 *
 * DSH 还分两层「纯客户端动作」和「挂在已有命令上的空参数装饰」，
 * 这两层依赖 UI 运行时，等接通道和模型时再做；现在先把 host 层站稳。
 */
export interface CommandRegistry {
  /** 注册一条命令，返回反注册函数 */
  register(descriptor: CommandDescriptor): () => void
  /** 全部命令，按名字排序 */
  list(): readonly CommandDescriptor[]
  /** 按命令名查 */
  find(name: string): CommandDescriptor | undefined
  /** 按命令名或中文别名查，都查不到返回 undefined */
  resolve(token: string): CommandDescriptor | undefined
}

/** 解析出的一行斜杠命令，还没做注册表解析 */
export interface ParsedCommand {
  /** 小写命令名，不含斜杠 */
  name: string
  /** 命令名之后的原文，含分隔空白，原样保留 */
  rawInput: string
}

/**
 * 拆一行斜杠命令。
 * 只有整行以 / 开头才算命令，避免正文里的斜杠被误判。
 */
export function parseCommand(line: string): ParsedCommand | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('/')) return null

  const body = trimmed.slice(1)
  const split = body.search(/\s/)
  const name = (split === -1 ? body : body.slice(0, split)).toLowerCase()
  if (!name) return null

  return { name, rawInput: split === -1 ? '' : body.slice(split) }
}

export function createCommandRegistry(): CommandRegistry {
  const byName = new Map<string, CommandDescriptor>()

  return {
    register(descriptor) {
      if (byName.has(descriptor.name)) {
        throw new Error(`命令 /${descriptor.name} 重复注册`)
      }
      byName.set(descriptor.name, descriptor)
      return () => {
        byName.delete(descriptor.name)
      }
    },

    list() {
      return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
    },

    find(name) {
      return byName.get(name.toLowerCase())
    },

    resolve(token) {
      const key = token.toLowerCase()
      const direct = byName.get(key)
      if (direct) return direct
      for (const descriptor of byName.values()) {
        if (descriptor.aliases.some((alias) => alias.toLowerCase() === key)) return descriptor
      }
      return undefined
    }
  }
}
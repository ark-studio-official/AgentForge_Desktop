import { join } from 'node:path'
import { readFile, appendFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { app } from 'electron'
import type { MemoryEntry } from '../shared/types'

/**
 * 每个 Agent 一份记忆文件，落在 userData/memories/<agentId>.jsonl。
 *
 * 为什么是 jsonl 而不是一个大 json：写记忆是高频动作，
 * 整文件重写一旦中途崩了就全没了；追加一行最坏只丢最后一条。
 */

function memoryDir(): string {
  return join(app.getPath('userData'), 'memories')
}

function fileOf(agentId: string): string {
  // agentId 会进文件名，先把非法字符挡掉
  const safe = agentId.replace(/[^a-zA-Z0-9._-]/g, '_')
  return join(memoryDir(), `${safe}.jsonl`)
}

async function ensureDir(): Promise<void> {
  await mkdir(memoryDir(), { recursive: true })
}

/** 读一个人的全部记忆，按时间倒序 */
export async function readMemories(agentId: string): Promise<MemoryEntry[]> {
  let raw: string
  try {
    raw = await readFile(fileOf(agentId), 'utf8')
  } catch {
    return []
  }

  const entries: MemoryEntry[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as MemoryEntry
      // 单行坏了不能带崩整个文件，跳过继续读
      if (parsed && typeof parsed.content === 'string') entries.push(parsed)
    } catch {
      // 半截行，忽略
    }
  }

  return entries.sort((a, b) => b.createdAt - a.createdAt)
}

/** 追加一条记忆 */
export async function appendMemory(agentId: string, entry: MemoryEntry): Promise<void> {
  await ensureDir()
  await appendFile(fileOf(agentId), `${JSON.stringify(entry)}\n`, 'utf8')
}

/**
 * 整体替换一个人的记忆。
 * 先写临时文件再改名，避免写一半把原文件截断。
 */
export async function rewriteMemories(agentId: string, entries: MemoryEntry[]): Promise<void> {
  await ensureDir()
  const target = fileOf(agentId)
  const tmp = `${target}.tmp`
  const body = entries.map((e) => JSON.stringify(e)).join('\n')
  await writeFileAtomic(tmp, body ? `${body}\n` : '')
  await rename(tmp, target)
}

async function writeFileAtomic(path: string, content: string): Promise<void> {
  await writeFile(path, content, 'utf8')
}

/**
 * 压缩前的兜底：把本轮会话要点直接落一行。
 * 记忆 Agent 不可用时走这条，宁可不精致也不能丢。
 */
export async function appendFallback(
  agentId: string,
  agentName: string,
  contextTokens: number,
  reason: string
): Promise<MemoryEntry> {
  const entry: MemoryEntry = {
    id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    agentId,
    content: `压缩兜底直存 · ${new Date().toLocaleString('zh-CN', { hour12: false })} · 上下文约 ${contextTokens} tokens · ${reason}`,
    weight: 0.55,
    tags: ['兜底', '压缩', agentName],
    source: 'fallback',
    createdAt: Date.now(),
    hits: 0
  }
  await appendMemory(agentId, entry)
  return entry
}
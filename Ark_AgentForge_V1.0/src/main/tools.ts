import { readFile, readdir, writeFile, stat } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve, extname } from 'node:path'
import type { GuardAction } from '../shared/sandbox'
import type { SandboxPolicy } from '../shared/types'
import type { LlmToolSpec } from './llm'

const run = promisify(execFile)

/** 单次工具调用的结果。ok 为 false 时 output 是给模型看的错误说明。 */
export interface ToolOutcome {
  ok: boolean
  output: string
}

export interface ToolContext {
  policy: SandboxPolicy
  signal?: AbortSignal
}

/**
 * 一个工具声明。
 *
 * 工具本身不做任何安全判断——它只声明「这个动作对应哪种受裁决的操作」，
 * 放行还是拦下由运行时统一裁决。工具越笨，越不容易漏判。
 */
export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  /** 这个动作要先过沙箱裁决；返回 undefined 表示不需要 */
  guard?: (args: Record<string, unknown>) => GuardAction | undefined
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolOutcome>
}

/* ───────────────────────── 实现细节 ───────────────────────── */

const MAX_READ_BYTES = 512 * 1024
const MAX_LIST_ENTRIES = 400
const MAX_SCAN_FILES = 4000
const MAX_FETCH_CHARS = 20000

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.jsonl', '.md', '.txt',
  '.css', '.scss', '.html', '.htm', '.yml', '.yaml', '.toml', '.ini', '.xml',
  '.py', '.go', '.rs', '.java', '.c', '.h', '.cpp', '.sh', '.ps1', '.sql', '.csv', '.env'
])

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'release', '.tmp', '.shots'])

function str(args: Record<string, unknown>, key: string): string {
  const v = args[key]
  return typeof v === 'string' ? v : ''
}

function num(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

/** 把模型给的路径钉到工作区里。相对路径按工作区解析。 */
function under(root: string, path: string): string {
  return resolve(root || '.', path)
}

async function readTextFile(path: string, from: number, lines: number): Promise<ToolOutcome> {
  const info = await stat(path)
  if (!info.isFile()) return { ok: false, output: `${path} 不是文件` }
  if (info.size > MAX_READ_BYTES) {
    return { ok: false, output: `文件有 ${(info.size / 1024).toFixed(0)} KB，超过单次读取上限 512 KB` }
  }
  if (!TEXT_EXTENSIONS.has(extname(path).toLowerCase())) {
    return { ok: false, output: `${extname(path)} 不是文本文件，读出来会是乱码` }
  }

  const raw = await readFile(path, 'utf8')
  const all = raw.split('\n')
  const start = Math.max(0, from - 1)
  const slice = all.slice(start, start + lines)
  // 带行号，模型引用位置时才指得准
  const body = slice.map((line, i) => `${start + i + 1}\t${line}`).join('\n')
  return { ok: true, output: body || '(空文件)' }
}

async function listDir(path: string): Promise<ToolOutcome> {
  const entries = await readdir(path, { withFileTypes: true })
  const shown = entries.slice(0, MAX_LIST_ENTRIES)
  if (!shown.length) return { ok: true, output: '(空目录)' }
  const lines = shown.map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
  const suffix = entries.length > MAX_LIST_ENTRIES ? `\n… 还有 ${entries.length - MAX_LIST_ENTRIES} 项没列` : ''
  return { ok: true, output: lines.join('\n') + suffix }
}

async function searchFiles(root: string, pattern: string, limit: number): Promise<ToolOutcome> {
  let re: RegExp
  try {
    re = new RegExp(pattern, 'i')
  } catch (err) {
    return { ok: false, output: `正则不合法：${err instanceof Error ? err.message : String(err)}` }
  }

  const hits: string[] = []
  const stack = [root]
  let scanned = 0

  while (stack.length && hits.length < limit && scanned < MAX_SCAN_FILES) {
    const dir = stack.pop() as string
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = resolve(dir, entry.name)
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) stack.push(full)
        continue
      }
      if (!TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue
      scanned++
      let text
      try {
        text = await readFile(full, 'utf8')
      } catch {
        continue
      }
      const lines = text.split('\n')
      for (let i = 0; i < lines.length; i++) {
        if (!re.test(lines[i])) continue
        hits.push(`${full}:${i + 1}: ${lines[i].trim().slice(0, 160)}`)
        if (hits.length >= limit) break
      }
      if (hits.length >= limit) break
    }
  }

  return { ok: true, output: hits.length ? hits.join('\n') : `没有命中 ${pattern}` }
}

async function runShell(command: string, ctx: ToolContext): Promise<ToolOutcome> {
  try {
    const { stdout, stderr } = await run(command, {
      shell: true,
      cwd: ctx.policy.workspaceRoot || undefined,
      timeout: ctx.policy.timeoutSec * 1000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      signal: ctx.signal
    })
    const out = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n--- stderr ---\n')
    return { ok: true, output: out || '(没有输出)' }
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    return {
      ok: false,
      output: [e.stdout?.trim(), e.stderr?.trim(), e.message].filter(Boolean).join('\n').slice(0, 2000)
    }
  }
}

/** 任何工具抛出来的异常都转成给模型看的一句话，不让一次失败掀翻整轮 */
function guardRun(fn: () => Promise<ToolOutcome>): Promise<ToolOutcome> {
  return fn().catch((err: unknown) => ({
    ok: false,
    output: err instanceof Error ? err.message : String(err)
  }))
}

/* ───────────────────────── 工具目录 ───────────────────────── */

const PATH_PARAM = {
  path: { type: 'string', description: '目标路径。相对路径按工作区根目录解析。' }
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'read_file',
    description: '读取工作区内一个文本文件的内容，输出带行号。',
    parameters: {
      type: 'object',
      properties: {
        ...PATH_PARAM,
        startLine: { type: 'number', description: '起始行，从 1 开始' },
        lineCount: { type: 'number', description: '读多少行，默认 200' }
      },
      required: ['path']
    },
    guard: (a) => ({ kind: 'fs.read', path: str(a, 'path') }),
    run: (a, ctx) =>
      guardRun(() => readTextFile(under(ctx.policy.workspaceRoot, str(a, 'path')), num(a, 'startLine') ?? 1, num(a, 'lineCount') ?? 200))
  },
  {
    name: 'list_dir',
    description: '列出工作区内一个目录的内容。',
    parameters: { type: 'object', properties: PATH_PARAM, required: ['path'] },
    guard: (a) => ({ kind: 'fs.read', path: str(a, 'path') }),
    run: (a, ctx) => guardRun(() => listDir(under(ctx.policy.workspaceRoot, str(a, 'path'))))
  },
  {
    name: 'search_files',
    description: '在工作区内按正则搜索文本，返回「文件:行号:内容」。',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: '正则表达式' },
        path: { type: 'string', description: '从哪个目录开始，默认工作区根目录' },
        limit: { type: 'number', description: '最多返回多少条，默认 60' }
      },
      required: ['pattern']
    },
    guard: (a) => ({ kind: 'fs.read', path: str(a, 'path') || '.' }),
    run: (a, ctx) =>
      guardRun(() => searchFiles(under(ctx.policy.workspaceRoot, str(a, 'path') || '.'), str(a, 'pattern'), num(a, 'limit') ?? 60))
  },
  {
    name: 'write_file',
    description: '新建或整体覆写工作区内的一个文件。',
    parameters: {
      type: 'object',
      properties: { ...PATH_PARAM, content: { type: 'string', description: '要写入的全部内容' } },
      required: ['path', 'content']
    },
    guard: (a) => ({ kind: 'fs.write', path: str(a, 'path') }),
    run: async (a, ctx) => {
      const path = under(ctx.policy.workspaceRoot, str(a, 'path'))
      const content = str(a, 'content')
      return guardRun(async () => {
        await writeFile(path, content, 'utf8')
        return { ok: true, output: `已写入 ${path}（${Buffer.byteLength(content)} 字节）` }
      })
    }
  },
  {
    name: 'edit_file',
    description: '在工作区内的文件里做定点替换。要替换的原文必须在文件里唯一，否则会被拒绝。',
    parameters: {
      type: 'object',
      properties: {
        ...PATH_PARAM,
        oldText: { type: 'string', description: '要被替换掉的原文，必须在文件里唯一' },
        newText: { type: 'string', description: '替换成的内容' }
      },
      required: ['path', 'oldText', 'newText']
    },
    guard: (a) => ({ kind: 'fs.write', path: str(a, 'path') }),
    run: (a, ctx) =>
      guardRun(async () => {
        const path = under(ctx.policy.workspaceRoot, str(a, 'path'))
        const from = str(a, 'oldText')
        if (!from) return { ok: false, output: 'oldText 不能为空' }
        const raw = await readFile(path, 'utf8')
        const count = raw.split(from).length - 1
        if (count === 0) return { ok: false, output: '文件里找不到要替换的那段文字' }
        if (count > 1) {
          return { ok: false, output: `那段文字出现了 ${count} 次，替换目标不唯一。请给更多上下文再试。` }
        }
        await writeFile(path, raw.replace(from, str(a, 'newText')), 'utf8')
        return { ok: true, output: `已替换 ${path} 中的 1 处` }
      })
  },
  {
    name: 'run_command',
    description: '在工作区根目录下执行一条命令。每次都要过沙箱裁决。',
    parameters: {
      type: 'object',
      properties: { command: { type: 'string', description: '要执行的命令' } },
      required: ['command']
    },
    guard: (a) => ({ kind: 'shell', command: str(a, 'command') }),
    run: (a, ctx) => runShell(str(a, 'command'), ctx)
  },
  {
    name: 'fetch_url',
    description: '抓取一个 http/https 地址的正文，最多 20000 字符。',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: '要抓取的地址' } },
      required: ['url']
    },
    guard: (a) => ({ kind: 'net.fetch', url: str(a, 'url') }),
    run: async (a) => {
      const url = str(a, 'url')
      return guardRun(async () => {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
        if (!res.ok) return { ok: false, output: `HTTP ${res.status} ${res.statusText}` }
        return { ok: true, output: (await res.text()).slice(0, MAX_FETCH_CHARS) }
      })
    }
  }
]

/** 转成模型侧的工具声明。names 为空表示全部。 */
export function toolSpecs(names?: string[]): LlmToolSpec[] {
  return TOOL_DEFINITIONS.filter((t) => !names || names.includes(t.name)).map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters
  }))
}

export function findTool(name: string): ToolDefinition | undefined {
  return TOOL_DEFINITIONS.find((t) => t.name === name)
}
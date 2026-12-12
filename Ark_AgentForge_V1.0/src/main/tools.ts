import { readFile, readdir, writeFile, stat, unlink, mkdir } from 'node:fs/promises'
import { execFile, type ChildProcess } from 'node:child_process'
import { resolve, extname, dirname } from 'node:path'
import type { GuardAction } from '../shared/sandbox'
import type { MemoryEntry, SandboxPolicy } from '../shared/types'
import { appendMemory, readMemories } from './memory'
import type { LlmToolSpec } from './llm'

/** 单次工具调用的结果。ok 为 false 时 output 是给模型看的错误说明。 */
export interface ToolOutcome {
  ok: boolean
  output: string
}

export interface ToolContext {
  policy: SandboxPolicy
  signal?: AbortSignal
  /** 当前发起调用的成员 id。读写自身记忆的工具靠它定位文件 */
  agentId?: string
}

/**
 * 一个工具声明。
 *
 * 工具本身不做任何安全判断——它只声明「这个动作对应哪种受裁决的操作」，
 * 放行还是拦下由运行时统一裁决。工具越笨，越不容易漏判。
 * 一个动作可能对应多条受裁决操作（比如 patch 要写多个文件），返回数组即可，
 * 运行时取其中最严的裁决。
 */
export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  /** 这个动作要先过沙箱裁决；返回 undefined 表示不需要 */
  guard?: (args: Record<string, unknown>) => GuardAction | GuardAction[] | undefined
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolOutcome>
}

/* ───────────────────────── 实现细节 ───────────────────────── */

const MAX_READ_BYTES = 512 * 1024
const MAX_LIST_ENTRIES = 400
const MAX_SCAN_FILES = 4000
const MAX_FETCH_CHARS = 20000
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024

/* ─────────────────── 本应用派生的子进程登记 ─────────────────── */

interface TrackedProcess {
  pid: number
  command: string
  startedAt: number
  child: ChildProcess
  exited: boolean
}

/**
 * kill_process 只杀这里登记过的进程。
 * 「只能杀本应用派生的进程」这条边界由登记表保证，裁决在沙箱那边。
 */
const trackedProcesses: TrackedProcess[] = []

function trackProcess(child: ChildProcess, command: string): void {
  if (child.pid === undefined) return
  const record: TrackedProcess = { pid: child.pid, command, startedAt: Date.now(), child, exited: false }
  trackedProcesses.push(record)
  child.on('close', () => {
    record.exited = true
  })
  // 只保留最近 50 条，长时间会话不会无限累积
  while (trackedProcesses.length > 50) trackedProcesses.shift()
}

function findTrackedProcess(args: Record<string, unknown>): TrackedProcess | undefined {
  const pid = typeof args.pid === 'number' ? args.pid : Number(args.pid)
  if (Number.isFinite(pid) && pid > 0) return trackedProcesses.find((t) => t.pid === pid)
  const query = typeof args.command === 'string' ? args.command.trim().toLowerCase() : ''
  if (!query) return undefined
  const hits = trackedProcesses.filter((t) => t.command.toLowerCase().includes(query))
  return hits[hits.length - 1]
}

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

function runShell(command: string, ctx: ToolContext): Promise<ToolOutcome> {
  return new Promise((settle) => {
    const child = execFile(
      command,
      {
        shell: true,
        cwd: ctx.policy.workspaceRoot || undefined,
        timeout: ctx.policy.timeoutSec * 1000,
        windowsHide: true,
        maxBuffer: 1024 * 1024,
        signal: ctx.signal
      },
      (err, stdout, stderr) => {
        if (err) {
          const e = err as { stdout?: string; stderr?: string; message?: string }
          settle({
            ok: false,
            output: [e.stdout?.trim(), e.stderr?.trim(), e.message].filter(Boolean).join('\n').slice(0, 2000)
          })
          return
        }
        const out = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n--- stderr ---\n')
        settle({ ok: true, output: out || '(没有输出)' })
      }
    )
    trackProcess(child, command)
  })
}

/** 任何工具抛出来的异常都转成给模型看的一句话，不让一次失败掀翻整轮 */
function guardRun(fn: () => Promise<ToolOutcome>): Promise<ToolOutcome> {
  return fn().catch((err: unknown) => ({
    ok: false,
    output: err instanceof Error ? err.message : String(err)
  }))
}

/* ───────────────────────── apply_patch 解析 ───────────────────────── */

interface PatchHunk {
  oldStart: number
  lines: Array<{ kind: ' ' | '-' | '+'; text: string }>
}

interface PatchFile {
  oldPath: string
  newPath: string
  hunks: PatchHunk[]
}

/** 解析 unified diff。解析不出来就返回空数组，让 run 去报错，不在这里抛 */
function parsePatch(patch: string): PatchFile[] {
  const files: PatchFile[] = []
  let current: PatchFile | null = null
  let hunk: PatchHunk | null = null

  for (const rawLine of patch.split('\n')) {
    const line = rawLine.replace(/\r$/, '')

    if (line.startsWith('--- ')) {
      current = { oldPath: line.slice(4).trim().split('\t')[0], newPath: '', hunks: [] }
      files.push(current)
      hunk = null
      continue
    }
    if (!current) continue

    if (line.startsWith('+++ ')) {
      current.newPath = line.slice(4).trim().split('\t')[0]
      continue
    }

    const head = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line)
    if (head) {
      hunk = { oldStart: Number(head[1]), lines: [] }
      current.hunks.push(hunk)
      continue
    }

    if (hunk && (line.startsWith(' ') || line.startsWith('-') || line.startsWith('+'))) {
      hunk.lines.push({ kind: line[0] as ' ' | '-' | '+', text: line.slice(1) })
    }
  }

  return files.filter((f) => f.hunks.length > 0)
}

/** 把一个 hunk 应用到文件行上。找不到能对上上下文的位置就返回 null */
function applyHunk(lines: string[], hunk: PatchHunk): string[] | null {
  // 先按声明位置严格匹配，再允许向后找一小段偏移，容忍少量漂移
  const scanLimit = Math.min(lines.length, hunk.oldStart - 1 + 80)

  for (let start = Math.max(0, hunk.oldStart - 1); start <= scanLimit; start++) {
    let pos = start
    let matches = true
    for (const l of hunk.lines) {
      if (l.kind === '+') continue
      if (pos >= lines.length || lines[pos] !== l.text) {
        matches = false
        break
      }
      pos++
    }
    if (!matches) continue

    const out = lines.slice(0, start)
    pos = start
    for (const l of hunk.lines) {
      if (l.kind === ' ') {
        out.push(lines[pos])
        pos++
      } else if (l.kind === '-') {
        pos++
      } else {
        out.push(l.text)
      }
    }
    out.push(...lines.slice(pos))
    return out
  }

  return null
}

/* ───────────────────────── CSV 解析 ───────────────────────── */

function pickDelimiter(hint: string, text: string): string {
  if (hint === '\t' || hint.toLowerCase() === 'tab') return '\t'
  if (hint === ',' || hint === ';') return hint
  const firstLine = text.split('\n')[0] ?? ''
  const count = (ch: string): number => (firstLine.match(new RegExp(`\\${ch}`, 'g')) ?? []).length
  const tabs = count('\t')
  const commas = count(',')
  const semis = count(';')
  if (tabs > 0 && tabs >= commas && tabs >= semis) return '\t'
  if (semis > commas) return ';'
  return ','
}

/** 带引号处理的 CSV 解析：支持 "..." 包裹、"" 转义、CRLF */
function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === delimiter) {
      row.push(field)
      field = ''
      continue
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      continue
    }
    field += ch
  }

  if (field !== '' || row.length > 0) {
    row.push(field)
    if (row.length > 1 || row[0] !== '') rows.push(row)
  }

  return rows
}

/* ───────────────────────── JSON 摘要 ───────────────────────── */

function typeName(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function describeJson(value: unknown): string {
  if (Array.isArray(value)) {
    const counts = new Map<string, number>()
    for (const item of value.slice(0, 100)) {
      const t = typeName(item)
      counts.set(t, (counts.get(t) ?? 0) + 1)
    }
    const types = [...counts].map(([t, n]) => `${t}×${n}`).join('、')
    return `JSON 数组，${value.length} 个元素${types ? `，元素类型：${types}` : ''}`
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    const lines = entries.map(([k, v]) => {
      const suffix = Array.isArray(v) ? `（${v.length} 项）` : ''
      return `- ${k}: ${typeName(v)}${suffix}`
    })
    return `JSON 对象，${entries.length} 个字段：\n${lines.join('\n')}`
  }
  return `JSON ${typeName(value)}：${String(value).slice(0, 200)}`
}

/* ───────────────────────── 记忆相关性 ───────────────────────── */

/** 切词：英文数字按词，中文取整词加相邻双字，提高召回 */
function tokenize(text: string): string[] {
  const tokens: string[] = []
  for (const word of text.toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/)) {
    if (!word) continue
    if (/^[\u4e00-\u9fff]+$/.test(word)) {
      tokens.push(word)
      for (let i = 0; i + 1 < word.length; i++) tokens.push(word.slice(i, i + 2))
    } else {
      tokens.push(word)
    }
  }
  return tokens
}

/** 查询词在文本里的命中率，0-1 */
function relevance(query: string, text: string): number {
  const tokens = tokenize(query)
  if (!tokens.length) return 0
  const haystack = text.toLowerCase()
  let hit = 0
  for (const token of tokens) if (haystack.includes(token)) hit++
  return hit / tokens.length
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
    name: 'apply_patch',
    description:
      '应用 unified diff 格式的补丁，可以一次改多个文件。所有 hunk 先在内存里算完，任何一处对不上就整体不写盘，等价于回滚。',
    parameters: {
      type: 'object',
      properties: {
        patch: {
          type: 'string',
          description: 'unified diff 文本，含 --- / +++ / @@ 头。相对路径按工作区根目录解析'
        }
      },
      required: ['patch']
    },
    // 一个 patch 可能写多个文件，逐个声明 fs.write，运行时取最严裁决
    guard: (a) =>
      parsePatch(str(a, 'patch'))
        .map((f) => (f.newPath === '/dev/null' ? f.oldPath : f.newPath))
        .filter((p) => p && p !== '/dev/null')
        .map((path) => ({ kind: 'fs.write' as const, path })),
    run: (a, ctx) =>
      guardRun(async () => {
        const patch = str(a, 'patch')
        if (!patch.trim()) return { ok: false, output: 'patch 是空的' }
        const files = parsePatch(patch)
        if (!files.length) return { ok: false, output: '补丁里没解析出任何文件改动，检查是不是标准 unified diff' }

        // 第一阶段：全部在内存里算出结果，任何失败都不落盘
        const planned: Array<{ path: string; action: 'write' | 'delete'; content?: string }> = []
        for (const file of files) {
          const creating = file.oldPath === '/dev/null'
          const deleting = file.newPath === '/dev/null'
          const target = under(ctx.policy.workspaceRoot, deleting ? file.oldPath : file.newPath)

          if (deleting) {
            planned.push({ path: target, action: 'delete' })
            continue
          }

          let lines: string[]
          if (creating) {
            lines = []
          } else {
            const raw = await readFile(target, 'utf8')
            lines = raw.split('\n')
            // 末尾换行产生的空元素不算一行内容，写回时统一补一个换行
            if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
          }

          let current = lines
          for (const hunk of file.hunks) {
            const next = applyHunk(current, hunk)
            if (next === null) {
              return {
                ok: false,
                output: `hunk 对不上：${deleting ? file.oldPath : file.newPath || file.oldPath} 第 ${hunk.oldStart} 行附近。文件可能已经变了，先读一遍再打补丁`
              }
            }
            current = next
          }
          planned.push({ path: target, action: 'write', content: `${current.join('\n')}\n` })
        }

        // 第二阶段：全部校验通过后才落盘
        for (const item of planned) {
          if (item.action === 'delete') {
            await unlink(item.path)
          } else {
            await mkdir(dirname(item.path), { recursive: true })
            await writeFile(item.path, item.content ?? '', 'utf8')
          }
        }

        const changed = planned
          .map((p) => `${p.action === 'delete' ? '删除' : '写入'} ${p.path}`)
          .join('\n')
        return { ok: true, output: `补丁已应用，${planned.length} 个文件：\n${changed}` }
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
    name: 'kill_process',
    description:
      '终止由本应用派生的子进程。给 pid 精确终止，或给 command 子串匹配最近一个。杀不了应用之外的进程。',
    parameters: {
      type: 'object',
      properties: {
        pid: { type: 'number', description: '要终止的进程 id' },
        command: { type: 'string', description: '按命令子串匹配（与 pid 二选一）' }
      }
    },
    guard: (a) => {
      const target = findTrackedProcess(a)
      return target ? { kind: 'process.kill', pid: target.pid } : undefined
    },
    run: (a) =>
      guardRun(async () => {
        const target = findTrackedProcess(a)
        if (!target) {
          const recent = trackedProcesses
            .slice(-5)
            .map((t) => `${t.pid} ${t.command.slice(0, 60)}${t.exited ? '（已退出）' : ''}`)
          return {
            ok: false,
            output: `没找到匹配的进程。最近派生的：${recent.length ? recent.join('；') : '（无）'}`
          }
        }
        if (target.exited) return { ok: false, output: `进程 ${target.pid} 已经退出了，不用再杀` }
        target.child.kill()
        return { ok: true, output: `已向进程 ${target.pid} 发出终止信号` }
      })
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
  },
  {
    name: 'download_file',
    description: '把一个 http/https 地址的文件下载到工作区内的 downloads 目录，返回落盘路径。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '下载地址' },
        filename: { type: 'string', description: '保存的文件名，缺省用地址里的文件名' }
      },
      required: ['url']
    },
    // 落点固定在工作区 downloads 目录内，文件名会剥掉路径分隔符，不存在写出去的可能
    guard: (a) => ({ kind: 'net.fetch', url: str(a, 'url') }),
    run: (a, ctx) =>
      guardRun(async () => {
        if (!ctx.policy.workspaceRoot) return { ok: false, output: '还没设置工作区根目录，下载没地方放' }
        const url = str(a, 'url')
        const res = await fetch(url, { signal: AbortSignal.timeout(60000) })
        if (!res.ok) return { ok: false, output: `HTTP ${res.status} ${res.statusText}` }
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length > MAX_DOWNLOAD_BYTES) {
          return { ok: false, output: `文件有 ${(buf.length / 1024 / 1024).toFixed(1)} MB，超过单次下载上限 50 MB` }
        }

        const fromUrl = url.split('?')[0]!.split('#')[0]!.split('/').pop() ?? ''
        let name = str(a, 'filename') || decodeURIComponent(fromUrl) || 'download'
        // 文件名里的路径分隔符和非法字符一律换成下划线，保证落点还在 downloads 目录里
        name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'download'

        const dir = resolve(ctx.policy.workspaceRoot, 'downloads')
        await mkdir(dir, { recursive: true })
        const target = resolve(dir, name)
        await writeFile(target, buf)
        return { ok: true, output: `已下载到 ${target}（${(buf.length / 1024).toFixed(1)} KB）` }
      })
  },
  {
    name: 'json_parse',
    description: '解析并校验 JSON 或 JSONL，返回结构摘要。可以直接给 content，也可以给工作区内的 path。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '要解析的文本' },
        path: { type: 'string', description: '工作区内文件路径（与 content 二选一）' }
      }
    },
    guard: (a) => (str(a, 'path') ? { kind: 'fs.read', path: str(a, 'path') } : undefined),
    run: (a, ctx) =>
      guardRun(async () => {
        let text = str(a, 'content')
        const path = str(a, 'path')
        if (!text.trim() && path) text = await readFile(under(ctx.policy.workspaceRoot, path), 'utf8')
        if (!text.trim()) return { ok: false, output: 'content 和 path 都是空的，没东西可解析' }

        // 先按整体 JSON 试；失败再按 JSONL 逐行数合法 / 非法
        try {
          return { ok: true, output: describeJson(JSON.parse(text)) }
        } catch {
          // 落到下面的逐行解析
        }

        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
        let okCount = 0
        let badCount = 0
        const keysSeen = new Set<string>()
        for (const line of lines) {
          try {
            const parsed = JSON.parse(line)
            okCount++
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              for (const k of Object.keys(parsed)) keysSeen.add(k)
            }
          } catch {
            badCount++
          }
        }
        const keys = keysSeen.size ? `；出现过的字段：${[...keysSeen].slice(0, 20).join('、')}` : ''
        return { ok: true, output: `JSONL：共 ${lines.length} 行，合法 ${okCount} 行，非法 ${badCount} 行${keys}` }
      })
  },
  {
    name: 'csv_read',
    description: '读取工作区内的 CSV / TSV 文件，返回行数、每列的统计和样例值。',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '工作区内文件路径' },
        delimiter: { type: 'string', description: '分隔符：, / ; / tab，缺省自动判断' },
        maxRows: { type: 'number', description: '最多统计多少数据行，默认 5000' }
      },
      required: ['path']
    },
    guard: (a) => ({ kind: 'fs.read', path: str(a, 'path') }),
    run: (a, ctx) =>
      guardRun(async () => {
        const raw = await readFile(under(ctx.policy.workspaceRoot, str(a, 'path')), 'utf8')
        const delimiter = pickDelimiter(str(a, 'delimiter'), raw)
        const rows = parseCsv(raw, delimiter)
        if (!rows.length) return { ok: false, output: '文件是空的，或者没有可解析的行' }

        const maxRows = num(a, 'maxRows') ?? 5000
        const header = rows[0]!
        const body = rows.slice(1, 1 + maxRows)
        const delimiterName = delimiter === '\t' ? 'Tab' : `"${delimiter}"`

        const lines = [
          `共 ${rows.length} 行（含表头），统计了 ${body.length} 行数据，${header.length} 列，分隔符 ${delimiterName}`,
          ''
        ]
        header.forEach((name, col) => {
          const values = body.map((r) => r[col] ?? '')
          const nonEmpty = values.filter((v) => v.trim() !== '')
          const stats = [`${nonEmpty.length} 个非空值`]

          const numeric: number[] = []
          let allNumeric = nonEmpty.length > 0
          for (const v of nonEmpty) {
            const n = Number(v)
            if (Number.isFinite(n)) numeric.push(n)
            else allNumeric = false
          }
          if (allNumeric) {
            let min = Infinity
            let max = -Infinity
            let sum = 0
            for (const n of numeric) {
              if (n < min) min = n
              if (n > max) max = n
              sum += n
            }
            stats.push(`数值 min ${min} max ${max} avg ${(sum / numeric.length).toFixed(2)}`)
          }
          stats.push(`${new Set(nonEmpty).size} 个不同值`)

          const samples = nonEmpty.slice(0, 3).map((v) => v.slice(0, 24))
          lines.push(
            `列 ${col + 1}「${name || '（未命名）'}」：${stats.join('，')}${samples.length ? `；样例：${samples.join(' | ')}` : ''}`
          )
        })
        return { ok: true, output: lines.join('\n') }
      })
  },
  {
    name: 'recall_memory',
    description: '按关键词检索这个成员自己的长期记忆，返回最相关的几条。记忆存在应用数据目录，不占工作区。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索词，中文英文都行' },
        limit: { type: 'number', description: '最多返回几条，默认 5' }
      },
      required: ['query']
    },
    // 记忆是应用自管数据，不是工作区文件，不存在 fs.read 那类越界问题，故不过闸
    run: (a, ctx) =>
      guardRun(async () => {
        if (!ctx.agentId) return { ok: false, output: '缺少成员上下文，检索不了记忆' }
        const query = str(a, 'query').trim()
        if (!query) return { ok: false, output: 'query 不能为空' }

        const entries = await readMemories(ctx.agentId)
        if (!entries.length) return { ok: true, output: '这个成员目前还没有长期记忆' }

        const scored = entries
          .map((entry) => ({
            entry,
            // 命中率为主，重要度和被引用次数做小幅加成
            score: relevance(query, entry.content) * (0.6 + entry.weight * 0.4) + Math.log(1 + entry.hits) * 0.05
          }))
          .filter((s) => s.score > 0.05)
          .sort((x, y) => y.score - x.score)
          .slice(0, num(a, 'limit') ?? 5)

        if (!scored.length) return { ok: true, output: `没有找到与「${query}」相关的记忆` }
        return {
          ok: true,
          output: scored
            .map(
              ({ entry }) =>
                `- ${entry.content}${entry.tags.length ? `［${entry.tags.join('、')}］` : ''}（记于 ${new Date(entry.createdAt).toLocaleDateString('zh-CN')}）`
            )
            .join('\n')
        }
      })
  },
  {
    name: 'save_memory',
    description: '写一条结构化长期记忆到这个成员自己的记忆里。适合保存用户纠正、项目约定、稳定的事实。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '记忆内容，一句话一条最好' },
        weight: { type: 'number', description: '重要度 0-1，默认 0.7' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签，最多 8 个' }
      },
      required: ['content']
    },
    // 同 recall_memory：应用自管数据，不过工作区闸
    run: (a, ctx) =>
      guardRun(async () => {
        if (!ctx.agentId) return { ok: false, output: '缺少成员上下文，写不了记忆' }
        const content = str(a, 'content').trim()
        if (!content) return { ok: false, output: 'content 不能为空' }

        const weightRaw = num(a, 'weight')
        const entry: MemoryEntry = {
          id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          agentId: ctx.agentId,
          content,
          weight: weightRaw === undefined ? 0.7 : Math.min(1, Math.max(0, weightRaw)),
          tags: Array.isArray(a.tags)
            ? a.tags.filter((t): t is string => typeof t === 'string').slice(0, 8)
            : [],
          source: 'memory-agent',
          createdAt: Date.now(),
          hits: 0
        }
        await appendMemory(ctx.agentId, entry)
        return { ok: true, output: `已写入记忆（重要度 ${entry.weight.toFixed(2)}）` }
      })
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
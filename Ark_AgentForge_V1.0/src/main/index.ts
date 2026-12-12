import { join } from 'node:path'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { is } from '@electron-toolkit/utils'
import { listModels, chatOnce } from './llm'
import type { ChatMessage } from './llm'
import { nakedAnswer, runAgentTurn } from './agent'
import { appendFallback, appendMemory, readMemories, rewriteMemories } from './memory'
import { decide, type GuardAction } from '../shared/sandbox'
import type { EndpointProfile, MemoryEntry, SandboxPolicy } from '../shared/types'

/** 窗口底色跟随主题，切换时不闪 */
const BACKGROUNDS = { dark: '#0E0F11', light: '#FFFFFF' } as const
type BackgroundTheme = keyof typeof BACKGROUNDS

let mainWindow: BrowserWindow | null = null

/**
 * 未打包运行时 Electron 的默认应用名是 "Electron"，userData 会落到
 * %APPDATA%/Electron，打包后又换成另一个目录，配置就分家了。
 * 在 ready 之前钉死一个名字，开发和打包读同一份数据。
 */
app.setName('AgentForgeDesktop')

/* ─────────────────────── 持久化 ─────────────────────── */

const dataDir = (): string => join(app.getPath('userData'), 'agentforge')

async function ensureDataDir(): Promise<void> {
  await mkdir(dataDir(), { recursive: true })
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(join(dataDir(), file), 'utf8')) as T
  } catch {
    return fallback
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await ensureDataDir()
  await writeFile(join(dataDir(), file), JSON.stringify(value, null, 2), 'utf8')
}

const readSecrets = (): Promise<Record<string, string>> => readJson('secrets.json', {})

/* ─────────────────────── 运行中的回合 ─────────────────────── */

interface RunningTurn {
  abort: AbortController
  /** 等用户点允许 / 拒绝，一次只有一个待定 */
  resolveApproval?: (approved: boolean) => void
}

const turns = new Map<string, RunningTurn>()

function emit(channel: string, payload: unknown): void {
  mainWindow?.webContents.send(channel, payload)
}

/* ─────────────────────── 窗口 ─────────────────────── */

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    title: 'AgentForge',
    backgroundColor: '#0E0F11',
    // 无边框 + 自绘标题栏：窗口控件的样式完全由 UI 层掌握，跨平台表现一致
    frame: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  win.on('ready-to-show', () => {
    win.show()
    if (is.dev && process.env.ELECTRON_RENDERER_URL) win.webContents.openDevTools({ mode: 'detach' })
  })

  // 无边框窗口最大化后要贴住边缘，按钮图标也得跟着换
  const emitMaximizeState = (): void => win.webContents.send('window:maximize-state', win.isMaximized())
  win.on('maximize', emitMaximizeState)
  win.on('unmaximize', emitMaximizeState)

  // 渲染层的报错和加载失败必须能看见，否则白屏无从查起
  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 2) console.warn(`[renderer] ${message}  (${sourceId}:${line})`)
  })
  win.webContents.on('did-fail-load', (_e, code, description, url) => {
    console.error(`[renderer] 页面加载失败 ${code} ${description} ${url}`)
  })

  // 外部链接一律走系统浏览器，不在应用内开新窗口
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = win
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
}

/* ─────────────────────── Agent 回合 ─────────────────────── */

interface AgentRunArgs {
  runId: string
  endpoint: EndpointProfile
  model: string
  /** 本次应答的成员 id，读写自身记忆的工具要用 */
  agentId: string
  systemPrompt: string
  history: ChatMessage[]
  policy: SandboxPolicy
  allowedTools: string[]
  temperature?: number
}

async function startTurn(args: AgentRunArgs): Promise<void> {
  const all = await readSecrets()
  const abort = new AbortController()
  const turn: RunningTurn = { abort }
  turns.set(args.runId, turn)

  try {
    for await (const event of runAgentTurn({
      baseUrl: args.endpoint.baseUrl,
      apiKey: all[args.endpoint.id],
      model: args.model,
      agentId: args.agentId,
      systemPrompt: args.systemPrompt,
      history: args.history,
      policy: args.policy,
      allowedTools: args.allowedTools,
      temperature: args.temperature,
      signal: abort.signal,
      requestApproval: (req) =>
        new Promise<boolean>((resolveIt) => {
          turn.resolveApproval = resolveIt
          emit('agent:approval-request', { runId: args.runId, ...req })
        })
    })) {
      emit('agent:event', { runId: args.runId, ...event })
    }
  } catch (err) {
    emit('agent:event', {
      runId: args.runId,
      kind: 'error',
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    turns.delete(args.runId)
    emit('agent:event', { runId: args.runId, kind: 'finished' })
  }
}

/* ─────────────────────── IPC ─────────────────────── */

function registerIpc(): void {
  /* 窗口 */
  ipcMain.handle('window:minimize', () => mainWindow?.minimize())
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })
  ipcMain.handle('window:close', () => mainWindow?.close())
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false)

  ipcMain.handle('theme:set-background', (_e, theme: BackgroundTheme) => {
    mainWindow?.setBackgroundColor(BACKGROUNDS[theme] ?? BACKGROUNDS.dark)
  })

  /* 配置 */
  ipcMain.handle('store:load', (_e, file: string) => {
    if (!/^[\w.-]+\.json$/.test(file)) return null
    return readJson(file, null)
  })
  ipcMain.handle('store:save', (_e, file: string, value: unknown) => {
    if (!/^[\w.-]+\.json$/.test(file)) return false
    void writeJson(file, value)
    return true
  })

  /* 密钥：只回答有没有，本体不过 contextBridge */
  ipcMain.handle('secret:set', async (_e, args: { endpointId: string; key: string | null }) => {
    const all = await readSecrets()
    if (args.key) all[args.endpointId] = args.key
    else delete all[args.endpointId]
    await writeJson('secrets.json', all)
  })
  ipcMain.handle('secret:has', async (_e, endpointId: string) => Boolean((await readSecrets())[endpointId]))

  /* 系统对话框 */
  ipcMain.handle('dialog:pick-directory', async () => {
    if (!mainWindow) return null
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择工作区根目录',
      properties: ['openDirectory', 'createDirectory']
    })
    return res.canceled || !res.filePaths.length ? null : res.filePaths[0]
  })

  ipcMain.handle('session:save', async (_e, args: { defaultName: string; contents: string }) => {
    if (!mainWindow) return null
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出会话',
      defaultPath: args.defaultName,
      filters: [
        { name: 'JSON Lines', extensions: ['jsonl'] },
        { name: '全部文件', extensions: ['*'] }
      ]
    })
    if (res.canceled || !res.filePath) return null
    await writeFile(res.filePath, args.contents, 'utf8')
    return res.filePath
  })

  /* 模型 */
  ipcMain.handle('models:probe', async (_e, args: { endpointId: string; baseUrl: string }) => {
    const all = await readSecrets()
    return listModels(args.baseUrl, all[args.endpointId])
  })

  /* 记忆：每人一份 jsonl */
  ipcMain.handle('memory:read', (_e, agentId: string) => readMemories(agentId))
  ipcMain.handle('memory:append', (_e, agentId: string, entry: MemoryEntry) => appendMemory(agentId, entry))
  ipcMain.handle('memory:rewrite', (_e, agentId: string, entries: MemoryEntry[]) =>
    rewriteMemories(agentId, entries)
  )
  ipcMain.handle(
    'memory:fallback',
    (_e, args: { agentId: string; agentName: string; contextTokens: number; reason: string }) =>
      appendFallback(args.agentId, args.agentName, args.contextTokens, args.reason)
  )

  /* 沙箱自检：和 /sandbox 命令走同一套裁决 */
  ipcMain.handle(
    'sandbox:probe',
    (_e, args: { kind: GuardAction['kind']; value: string; policy: SandboxPolicy }) => {
      if (args.kind === 'process.kill') {
        const pid = Number(args.value)
        if (!Number.isInteger(pid) || pid <= 0) {
          return {
            verdict: 'denied' as const,
            findings: [{ rule: 'probe-invalid-pid', detail: 'PID 必须是一个正整数', severity: 'guard' as const }],
            subject: args.value
          }
        }
        return decide({ kind: 'process.kill', pid }, args.policy)
      }
      const action =
        args.kind === 'shell'
          ? { kind: 'shell' as const, command: args.value }
          : args.kind === 'net.fetch'
            ? { kind: 'net.fetch' as const, url: args.value }
            : { kind: args.kind, path: args.value }
      return decide(action, args.policy)
    }
  )

  /* 对话 */
  ipcMain.handle('agent:run', (_e, args: AgentRunArgs) => startTurn(args))

  ipcMain.handle('agent:stop', (_e, runId: string) => {
    turns.get(runId)?.abort.abort()
    turns.delete(runId)
  })

  ipcMain.handle('agent:approval', (_e, args: { runId: string; approved: boolean }) => {
    const turn = turns.get(args.runId)
    if (!turn?.resolveApproval) return false
    const settle = turn.resolveApproval
    turn.resolveApproval = undefined
    settle(args.approved)
    return true
  })

  /* 多重验证：另起一次完全不带上下文的裸答 */
  ipcMain.handle(
    'verify:naked',
    async (_e, args: { endpoint: EndpointProfile; model: string; question: string }) => {
      const all = await readSecrets()
      const startedAt = Date.now()
      const answer = await nakedAnswer({
        baseUrl: args.endpoint.baseUrl,
        apiKey: all[args.endpoint.id],
        model: args.model,
        question: args.question
      })
      return { answer, latencyMs: Date.now() - startedAt }
    }
  )

  /* 多重验证的语义裁判：数字比对拿不准时再叫一次模型。
     这次允许带上下文——它是裁判，不是被验的对象，和 verify:naked 的约束不冲突。 */
  ipcMain.handle(
    'verify:judge',
    async (_e, args: { endpoint: EndpointProfile; model: string; question: string; main: string; clean: string }) => {
      const all = await readSecrets()
      const startedAt = Date.now()
      const answer = await chatOnce({
        baseUrl: args.endpoint.baseUrl,
        apiKey: all[args.endpoint.id],
        model: args.model,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content: [
              '你是一个严谨的裁判。用户会给你一份用户诉求、两份对该诉求的回答。',
              '判断两份回答是否指向同一个结论：意思相同、数字一致、没有互相矛盾的断言，就算一致；',
              '结论不同、关键数字对不上、或一份否定另一份，就算分歧。表述风格差异不算分歧。',
              '只输出一个 JSON 对象，格式：{"agreement":"agree"或"dispute","divergence":"分歧的一句话说明，一致时为空字符串"}',
              '不要输出 JSON 以外的任何内容。'
            ].join('\n')
          },
          {
            role: 'user',
            content: [
              `用户诉求：${args.question}`,
              '',
              `回答 A（主回答）：\n${args.main.slice(0, 4000)}`,
              '',
              `回答 B（零上下文复核）：\n${args.clean.slice(0, 4000)}`
            ].join('\n')
          }
        ]
      })
      return { answer, latencyMs: Date.now() - startedAt }
    }
  )
}

/* ─────────────────────── 启动 ─────────────────────── */

void app.whenReady().then(() => {
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})
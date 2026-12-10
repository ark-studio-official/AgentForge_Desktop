import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { AtSign, CornerDownLeft, SendHorizontal, ShieldAlert, Slash, Square, TriangleAlert, X } from 'lucide-react'
import { COMMAND_GROUP_META, COMMAND_GROUP_ORDER } from '@shared/commands'
import type { Agent, CommandConfirmation, CommandDescriptor, CommandGroup } from '@shared/types'
import { useApp } from '@/store/useApp'
import { filterCommands, parseInput, rankAgents } from '@/lib/composer'
import { formatTokens } from '@/lib/format'
import { answererOf, isModelReady } from '@/lib/selectors'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

type PaletteKind = 'command' | 'mention'

interface Palette {
  kind: PaletteKind
  query: string
  index: number
}

interface PendingConfirm {
  line: string
  confirmation: CommandConfirmation
}

const MAX_HEIGHT = 208

/** 光标前是否正处于 /命令 输入中 */
function commandQueryAt(text: string, caret: number): string | null {
  const head = text.slice(0, caret)
  if (!head.startsWith('/')) return null
  if (/\s/.test(head.slice(1))) return null
  return head.slice(1)
}

/** 光标前是否正在打 @成员 */
function mentionQueryAt(text: string, caret: number): string | null {
  const head = text.slice(0, caret)
  const match = /@([^\s@]*)$/.exec(head)
  return match ? match[1] : null
}

/**
 * 按分组把命令摊成分组块。
 * flat 下标必须按**渲染顺序**编，不能在分组之前编——
 * 分组会把命令重排，编号错位的话方向键就会乱跳。
 */
interface CommandGroupView {
  group: CommandGroup
  label: string
  rows: Array<{ cmd: CommandDescriptor; flat: number }>
}

function groupCommands(list: readonly CommandDescriptor[]): CommandGroupView[] {
  const buckets = new Map<CommandGroup, CommandDescriptor[]>()
  for (const cmd of list) {
    const rows = buckets.get(cmd.group) ?? []
    rows.push(cmd)
    buckets.set(cmd.group, rows)
  }

  let flat = 0
  return COMMAND_GROUP_ORDER.filter((g) => buckets.has(g)).map((g) => ({
    group: g,
    label: COMMAND_GROUP_META[g].label,
    rows: buckets.get(g)!.map((cmd) => ({ cmd, flat: flat++ }))
  }))
}

export function Composer() {
  const agents = useApp((s) => s.agents)
  const settings = useApp((s) => s.settings)
  const endpoints = useApp((s) => s.endpoints)
  const contextTokens = useApp((s) => s.contextTokens)
  const answererId = useApp((s) => s.answererId)
  const send = useApp((s) => s.send)
  const runCommand = useApp((s) => s.runCommand)
  const setActiveAnswerer = useApp((s) => s.setActiveAnswerer)
  const setView = useApp((s) => s.setView)

  const [text, setText] = useState('')
  const [palette, setPalette] = useState<Palette | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null)
  const composing = useRef(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  /* 聊天优先的应用，进来就该能直接打字 */
  useEffect(() => {
    areaRef.current?.focus()
  }, [])

  /* ── 自动增高 ── */
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? 'auto' : 'hidden'
  }, [text])

  /* ── 面板选项 ── */
  const commandQuery = palette?.kind === 'command' ? palette.query : ''
  const commandGroups = useMemo(
    () => groupCommands(filterCommands(commandQuery)),
    [commandQuery]
  )
  const commandFlat = useMemo(() => commandGroups.flatMap((g) => g.rows), [commandGroups])

  const mentionOptions = useMemo(() => {
    if (palette?.kind !== 'mention') return [] as Agent[]
    return rankAgents(palette.query, agents.filter((a) => a.enabled))
  }, [palette, agents])

  const optionCount =
    palette?.kind === 'command' ? commandFlat.length : palette?.kind === 'mention' ? mentionOptions.length : 0

  /* ── 输入变化时决定要不要弹面板 ── */
  const syncPalette = useCallback((next: string, caret: number) => {
    const cmd = commandQueryAt(next, caret)
    if (cmd !== null) {
      setPalette((p) => {
        if (p?.kind === 'command') return { ...p, query: cmd }
        // 高亮默认停在第一条能真跑的命令上：不打字直接回车也不至于什么也不发生。
        // 下标要按面板的实际渲染顺序算，分组会重排。
        const rows = groupCommands(filterCommands(cmd)).flatMap((g) => g.rows)
        const ready = rows.findIndex((r) => r.cmd.ready)
        return { kind: 'command', query: cmd, index: ready === -1 ? 0 : ready }
      })
      return
    }
    const mention = mentionQueryAt(next, caret)
    if (mention !== null) {
      setPalette((p) =>
        p?.kind === 'mention' ? { ...p, query: mention } : { kind: 'mention', query: mention, index: 0 }
      )
      return
    }
    setPalette(null)
  }, [])

  const onChange = (e: ChangeEvent<HTMLTextAreaElement>): void => {
    setText(e.target.value)
    syncPalette(e.target.value, e.target.selectionStart ?? e.target.value.length)
  }

  /* ── 选中一个命令：有确认闸门的先过闸门 ── */
  const chooseCommand = useCallback(
    (cmd: CommandDescriptor, line?: string, gate?: CommandConfirmation) => {
      setPalette(null)
      // 命令已经进流程了，输入框里的残字要跟着清掉，否则会看到一条命令停在框里
      setText('')
      // 面板路径还没填参数，闸门按无参算；手敲路径会把算好的闸门传进来
      const confirmation = gate ?? cmd.confirmation?.(undefined)
      if (confirmation) {
        setPendingConfirm({ line: line ?? `/${cmd.name}`, confirmation })
        return
      }
      void runCommand(line ?? `/${cmd.name}`)
    },
    [runCommand]
  )

  /** 无参命令直接发出去，省一次回车；有参命令补个空格接着写 */
  const applyCommand = useCallback(
    (cmd: CommandDescriptor) => {
      if (!cmd.input) {
        chooseCommand(cmd)
        return
      }
      const next = `/${cmd.name} `
      setText(next)
      setPalette(null)
      requestAnimationFrame(() => {
        const el = areaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(next.length, next.length)
      })
    },
    [chooseCommand]
  )

  const applyMention = useCallback((agent: Agent) => {
    const el = areaRef.current
    if (!el) return
    const caret = el.selectionStart ?? el.value.length
    const head = el.value.slice(0, caret).replace(/@[^\s@]*$/, `@${agent.name} `)
    setText(head + el.value.slice(caret))
    setPalette(null)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(head.length, head.length)
    })
  }, [])

  const submit = useCallback(() => {
    const value = text.trim()
    if (!value) return

    // 手敲的命令也要过确认闸门，不能因为是从面板选的才拦。
    // 闸门是命令自己按参数算的：/permission 只有切到放开档才问。
    const parsed = parseInput(value, agents)
    const gate = parsed.command?.confirmation?.(parsed.args)
    if (parsed.kind === 'command' && parsed.command && gate) {
      chooseCommand(parsed.command, value, gate)
      return
    }

    send(value)
    setText('')
    setPalette(null)
    requestAnimationFrame(() => areaRef.current?.focus())
  }, [text, agents, send, chooseCommand])

  /* ── 键盘 ── */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    // 中文输入法选字时的回车不能当发送
    if (composing.current) return

    if (palette && optionCount > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        setPalette({ ...palette, index: (palette.index + delta + optionCount) % optionCount })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        if (palette.kind === 'command') {
          const row = commandFlat[palette.index]
          if (row) applyCommand(row.cmd)
        } else {
          const agent = mentionOptions[palette.index]
          if (agent) applyMention(agent)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setPalette(null)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  /* ── 面板高亮跟随 ── */
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    el?.scrollIntoView({ block: 'nearest' })
  }, [palette?.index])

  const who = answererOf(agents, answererId)
  const modelReady = isModelReady(endpoints, settings)
  const usage = Math.min(1, contextTokens / Math.max(1, settings.compactThresholdTokens))
  const canSend = text.trim().length > 0
  const pendingApproval = useApp((s) => s.pendingApproval)
  const respondApproval = useApp((s) => s.respondApproval)
  const activeRun = useApp((s) => s.activeRun)
  const stopRun = useApp((s) => s.stopRun)

  return (
    <div className="shrink-0 px-6 pb-4">
      {/* 工具要越线时的授权请求。工具本身不做安全判断，拦不拦由运行时裁决后交给人定 */}
      {pendingApproval && (
        <ApprovalBar
          request={pendingApproval}
          onDecide={(approved) => void respondApproval(approved)}
        />
      )}

      {/* 破坏性命令的确认闸门，敲进来的和面板选的走同一条路 */}
      {pendingConfirm && (
        <ConfirmBar
          pending={pendingConfirm}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => {
            void runCommand(pendingConfirm.line)
            setPendingConfirm(null)
            setText('')
          }}
        />
      )}

      <div
        className={cn(
          'relative rounded-lg border bg-panel transition-colors duration-150',
          'focus-within:border-line-strong'
        )}
      >
        {/* 命令 / @ 面板 */}
        {palette && optionCount > 0 && (
          <div
            ref={listRef}
            role="listbox"
            className={cn(
              'absolute bottom-[calc(100%+6px)] left-0 z-20 max-h-[320px] w-full max-w-[520px]',
              'animate-fade overflow-y-auto rounded-lg border border-line bg-raise p-1 shadow-pop'
            )}
          >
            {palette.kind === 'command'
              ? commandGroups.map((group) => (
                  <div key={group.group}>
                    <div className="px-2 pt-2 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-subtle uppercase">
                      {group.label}
                    </div>
                    {group.rows.map(({ cmd, flat }) => {
                      const active = flat === palette.index
                      return (
                        <button
                          key={cmd.name}
                          type="button"
                          role="option"
                          aria-selected={active}
                          data-active={active}
                          onMouseEnter={() => setPalette({ ...palette, index: flat })}
                          onClick={() => applyCommand(cmd)}
                          className={cn(
                            'flex w-full items-baseline gap-2.5 rounded-sm px-2 py-1.5 text-left transition-colors',
                            active ? 'bg-sunken' : 'hover:bg-sunken/60',
                            !cmd.ready && 'opacity-55'
                          )}
                        >
                          <span
                            className={cn(
                              'shrink-0 font-mono text-[12.5px]',
                              cmd.ready ? 'text-accent' : 'text-subtle'
                            )}
                          >
                            /{cmd.name}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] text-muted">
                              {cmd.ready ? cmd.description : cmd.blockedReason}
                            </span>
                          </span>
                          {cmd.input && (
                            <span className="shrink-0 font-mono text-[11px] text-subtle">
                              {cmd.input.hint}
                            </span>
                          )}
                          {cmd.confirmation?.(undefined) && (
                            <TriangleAlert size={11} className="shrink-0 text-warn" aria-label="需要确认" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                ))
              : mentionOptions.map((agent, i) => (
                  <button
                    key={agent.id}
                    type="button"
                    role="option"
                    aria-selected={i === palette.index}
                    data-active={i === palette.index}
                    onMouseEnter={() => setPalette({ ...palette, index: i })}
                    onClick={() => applyMention(agent)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left transition-colors',
                      i === palette.index ? 'bg-sunken' : 'hover:bg-sunken/60'
                    )}
                  >
                    <Avatar agent={agent} size="xs" highlight={agent.isCaptain} />
                    <span className="shrink-0 text-[12.5px] font-medium text-fg">{agent.name}</span>
                    <span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-subtle">
                      {agent.role}
                    </span>
                    {agent.isCaptain && <span className="shrink-0 text-[11px] text-subtle">默认应答</span>}
                  </button>
                ))}
          </div>
        )}

        <textarea
          ref={areaRef}
          value={text}
          rows={1}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={(e) => {
            composing.current = false
            syncPalette(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)
          }}
          onClick={(e) => syncPalette(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
          onBlur={() => setPalette(null)}
          placeholder="说点什么。不 @ 人就由队长答，@ 谁就是谁答；输入 / 看命令。"
          className={cn(
            'block w-full resize-none bg-transparent px-3.5 pt-3 pb-1',
            'text-[13.5px] leading-[1.65] text-fg placeholder:text-subtle',
            'focus:outline-none'
          )}
        />

        <div className="flex items-center gap-2 px-2.5 pt-1 pb-2.5">
          <HintButton
            icon={<Slash size={12} />}
            label="命令"
            onClick={() => {
              const el = areaRef.current
              if (!el) return
              el.focus()
              const next = text.startsWith('/') ? text : `/${text}`
              setText(next)
              syncPalette(next, next.length)
            }}
          />
          <HintButton
            icon={<AtSign size={12} />}
            label="成员"
            onClick={() => {
              const el = areaRef.current
              if (!el) return
              el.focus()
              const caret = el.selectionStart ?? el.value.length
              const next = `${el.value.slice(0, caret)}@${el.value.slice(caret)}`
              setText(next)
              syncPalette(next, caret + 1)
            }}
          />

          <div className="ml-auto flex items-center gap-2">
            {activeRun ? (
              <button
                type="button"
                onClick={() => void stopRun()}
                aria-label="停止"
                className="flex size-7 items-center justify-center rounded-sm bg-sunken text-muted transition-colors hover:bg-danger-soft hover:text-danger"
              >
                <Square size={11} className="fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={submit}
                disabled={!canSend}
                aria-label="发送"
                className={cn(
                  'flex size-7 items-center justify-center rounded-sm transition-all duration-150',
                  canSend
                    ? 'bg-accent text-accent-fg hover:bg-accent-hover active:translate-y-px'
                    : 'cursor-not-allowed bg-sunken text-subtle'
                )}
              >
                <SendHorizontal size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 状态条：谁应答 · 上下文用量 · 模型是否就绪 */}
      <div className="mt-2 flex items-center gap-3 px-1 text-[11.5px] text-subtle">
        {answererId && who ? (
          <button
            type="button"
            onClick={() => setActiveAnswerer(null)}
            title="取消指派，回到队长兜底"
            className="flex items-center gap-1 rounded-xs px-1 py-0.5 transition-colors hover:bg-sunken hover:text-fg"
          >
            已指派 {who.name}
            <X size={10} />
          </button>
        ) : (
          <span className="flex items-center gap-1.5">
            {who && <Avatar agent={who} size="xs" />}
            队长兜底 · {who?.name ?? '未设置'}
          </span>
        )}

        <span className="h-3 w-px bg-line" aria-hidden />

        <span
          className="flex items-center gap-1.5"
          title={`压缩阈值 ${formatTokens(settings.compactThresholdTokens)} tokens`}
        >
          上下文
          <span className="relative h-1 w-16 overflow-hidden rounded-full bg-sunken">
            <span
              className={cn(
                'absolute inset-y-0 left-0 rounded-full transition-[width] duration-300',
                usage > 0.85 ? 'bg-warn' : 'bg-accent'
              )}
              style={{ width: `${Math.max(2, usage * 100)}%` }}
            />
          </span>
          <span className="font-mono tabular-nums">{formatTokens(contextTokens)}</span>
        </span>

        <span className="ml-auto flex items-center gap-1.5">
          {modelReady ? (
            <>
              模型
              <span className="font-mono text-muted">{settings.defaultModel}</span>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setView('settings')}
              className="flex items-center gap-1.5 rounded-xs px-1 py-0.5 text-warn transition-colors hover:bg-warn-soft"
            >
              <CornerDownLeft size={10} className="rotate-90" />
              模型未配置
            </button>
          )}
        </span>
      </div>
    </div>
  )
}

/** 工具越线时的授权条。允许就继续跑，拒绝则让模型知道别再试。 */
function ApprovalBar({
  request,
  onDecide
}: {
  request: { tool: string; args: Record<string, unknown>; reason: string }
  onDecide: (approved: boolean) => void
}) {
  const detail = Object.entries(request.args)
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join('  ·  ')

  return (
    <div className="animate-rise mb-2 flex items-start gap-3 rounded-lg border border-warn/40 bg-warn-soft/50 px-3 py-2.5">
      <ShieldAlert size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-medium text-fg">
          <span className="font-mono">{request.tool}</span> 想做一件当前策略不允许的事
        </div>
        <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{request.reason}</div>
        {detail && (
          <div className="prose-selectable mt-0.5 truncate font-mono text-[11px] text-subtle">{detail}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <Button size="sm" variant="ghost" onClick={() => onDecide(false)}>
          拒绝
        </Button>
        <Button size="sm" variant="primary" onClick={() => onDecide(true)} autoFocus>
          这次允许
        </Button>
      </div>
    </div>
  )
}

/** 破坏性命令的确认条。用面板内的一条，而不是再弹一个模态。 */
function ConfirmBar({
  pending,
  onCancel,
  onConfirm
}: {
  pending: PendingConfirm
  onCancel: () => void
  onConfirm: () => void
}) {
  const { confirmation, line } = pending
  return (
    <div className="animate-rise mb-2 flex items-start gap-3 rounded-lg border border-warn/35 bg-warn-soft/50 px-3 py-2.5">
      <TriangleAlert size={14} className="mt-0.5 shrink-0 text-warn" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] font-medium text-fg">{confirmation.title}</div>
        <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{confirmation.description}</div>
        <div className="mt-0.5 font-mono text-[11px] text-subtle">{line}</div>
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {confirmation.cancelLabel}
        </Button>
        <Button size="sm" variant="primary" onClick={onConfirm} autoFocus>
          {confirmation.confirmLabel}
        </Button>
      </div>
    </div>
  )
}

function HintButton({
  icon,
  label,
  onClick
}: {
  icon: ReactNode
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-[11.5px] text-subtle transition-colors hover:bg-sunken hover:text-muted"
    >
      {icon}
      {label}
    </button>
  )
}
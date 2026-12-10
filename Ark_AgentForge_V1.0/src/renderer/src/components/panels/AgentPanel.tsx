import { useState, type CSSProperties } from 'react'
import { CHANNEL_META, IMPLEMENTED_TOOL_NAMES } from '@shared/catalog'
import type { AgentColor } from '@shared/types'
import { useApp } from '@/store/useApp'
import { DrawerSection, DrawerStat } from '@/components/panels/DetailDrawer'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { StatusDot, CHANNEL_STATUS_TEXT } from '@/components/ui/StatusDot'
import { Tag } from '@/components/ui/Tag'
import { Toggle } from '@/components/ui/Toggle'
import { formatRelative } from '@/lib/format'
import { cn } from '@/lib/cn'

const COLORS: AgentColor[] = ['azure', 'mint', 'honey', 'blush', 'iris', 'moss']

export function AgentPanel({ id }: { id: string }) {
  const agent = useApp((s) => s.agents.find((a) => a.id === id))
  const allTools = useApp((s) => s.tools)
  const memories = useApp((s) => s.memories)
  const updateAgent = useApp((s) => s.updateAgent)
  const setCaptain = useApp((s) => s.setCaptain)
  const toggleAgentEnabled = useApp((s) => s.toggleAgentEnabled)
  const addMemory = useApp((s) => s.addMemory)
  const setView = useApp((s) => s.setView)

  if (!agent) {
    return <p className="px-4 py-6 text-[12.5px] text-subtle">这位成员已经不在了。</p>
  }

  const granted = new Set(agent.tools)
  const memoryCount = memories.filter((m) => m.agentId === agent.id).length

  // 只列真能跑的；没实现的留在目录里当规划，不进授权界面
  const implemented = allTools.filter((t) => IMPLEMENTED_TOOL_NAMES.includes(t.name))
  const planned = allTools.filter((t) => !IMPLEMENTED_TOOL_NAMES.includes(t.name))

  const toggleTool = (name: string): void => {
    const next = granted.has(name) ? agent.tools.filter((t) => t !== name) : [...agent.tools, name]
    updateAgent(agent.id, { tools: next })
  }

  return (
    <div>
      {/* 头部身份 */}
      <div className="flex items-start gap-3 border-b border-line px-4 py-4">
        <Avatar agent={agent} size="lg" highlight={agent.isCaptain} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold text-fg">{agent.name}</h3>
            {agent.isCaptain && <Tag tone="accent">队长</Tag>}
          </div>
          <input
            value={agent.role}
            onChange={(e) => updateAgent(agent.id, { role: e.target.value })}
            aria-label="角色定位"
            className={cn(
              'mt-0.5 w-full rounded-xs bg-transparent text-[12.5px] text-muted',
              'transition-colors hover:bg-sunken focus:bg-sunken focus:outline-none'
            )}
          />
        </div>
      </div>

      {/* 人设 */}
      <DrawerSection label="人设">
        <textarea
          value={agent.persona}
          rows={5}
          onChange={(e) => updateAgent(agent.id, { persona: e.target.value })}
          aria-label="人设正文"
          className={cn(
            'prose-selectable w-full resize-y rounded-sm border border-line bg-raise p-2.5',
            'text-[12.5px] leading-relaxed text-fg transition-colors',
            'hover:border-line-strong focus:border-accent focus:outline-none'
          )}
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-subtle">
          这段会原样进 system prompt，写清楚「不做什么」比写「做什么」更有用。
        </p>
      </DrawerSection>

      {/* 身份色与队长 */}
      <DrawerSection label="识别">
        <div className="flex items-center gap-1.5">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`身份色 ${color}`}
              aria-pressed={agent.color === color}
              onClick={() => updateAgent(agent.id, { color })}
              className={cn(
                'size-5 rounded-full transition-transform duration-150 hover:scale-110',
                agent.color === color && 'ring-2 ring-line-strong ring-offset-2 ring-offset-panel'
              )}
              style={{ background: `var(--agent-${color})` } as CSSProperties}
            />
          ))}
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12.5px] text-fg">设为队长</div>
            <div className="mt-0.5 text-[11px] leading-relaxed text-subtle">
              不 @ 任何人时由 TA 应答，换人后旧队长自动卸任。
            </div>
          </div>
          <Toggle
            checked={agent.isCaptain}
            onChange={() => setCaptain(agent.id)}
            label="设为队长"
          />
        </div>
      </DrawerSection>

      {/* 采样 */}
      <DrawerSection label="采样">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-fg">温度</span>
          <span className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={agent.temperature}
              onChange={(e) => updateAgent(agent.id, { temperature: Number(e.target.value) })}
              aria-label="温度"
              className="h-1 w-[120px] cursor-pointer appearance-none rounded-full bg-sunken accent-[var(--accent)]"
            />
            <span className="w-8 text-right font-mono text-[11.5px] text-muted tabular-nums">
              {agent.temperature.toFixed(2)}
            </span>
          </span>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-subtle">
          取数、审校调低；发散、起名调高。
        </p>
      </DrawerSection>

      {/* 工具授权 */}
      <DrawerSection label={`工具授权 · ${agent.tools.length} 项`}>
        <div className="flex flex-wrap gap-1.5">
          {implemented.map((tool) => {
            const on = granted.has(tool.name)
            return (
              <button
                key={tool.name}
                type="button"
                aria-pressed={on}
                title={tool.description}
                onClick={() => toggleTool(tool.name)}
                className={cn(
                  'rounded-xs border px-1.5 py-0.5 font-mono text-[11px] transition-colors',
                  on
                    ? tool.risk === 'dangerous'
                      ? 'border-danger/40 bg-danger-soft text-danger'
                      : 'border-line-strong bg-sunken text-fg'
                    : 'border-line text-subtle hover:text-muted'
                )}
              >
                {tool.name}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-subtle">
          这里只列已经实现了的工具，勾了就能真跑。
          {planned.length > 0 &&
            ` 还有 ${planned.length} 项在「工具」视图里，尚未实现，所以不在这儿出现。`}
        </p>
      </DrawerSection>

      {/* 通道 */}
      <DrawerSection label={`通道 · ${agent.channels.length}`}>
        {agent.channels.length === 0 ? (
          <p className="text-[12px] text-subtle">还没绑通道，只在应用内群聊里出现。</p>
        ) : (
          <div className="space-y-1.5">
            {agent.channels.map((channel) => (
              <div
                key={channel.id}
                className="flex items-center gap-2 rounded-sm border border-line bg-sunken/50 px-2 py-1.5"
              >
                <StatusDot status={channel.status} />
                <span className="min-w-0 flex-1 truncate text-[12px] text-fg">{channel.label}</span>
                <span
                  className={cn(
                    'shrink-0 text-[11px]',
                    channel.status === 'error' ? 'text-danger' : 'text-subtle'
                  )}
                >
                  {CHANNEL_STATUS_TEXT[channel.status]}
                </span>
              </div>
            ))}
            {agent.channels.some((c) => c.error) && (
              <p className="text-[11px] leading-relaxed text-danger">
                {agent.channels.find((c) => c.error)?.error}
              </p>
            )}
            <p className="pt-0.5 text-[11px] leading-relaxed text-subtle">
              {CHANNEL_META[agent.channels[0].kind].label} 的接入与重新授权在下一阶段实现。
            </p>
          </div>
        )}
      </DrawerSection>

      {/* 记忆 */}
      <DrawerSection label="长期记忆摘要">
        <textarea
          value={agent.memoryDigest}
          rows={3}
          onChange={(e) => updateAgent(agent.id, { memoryDigest: e.target.value })}
          aria-label="记忆摘要"
          className={cn(
            'prose-selectable w-full resize-y rounded-sm border border-line bg-raise p-2.5',
            'text-[12.5px] leading-relaxed text-fg transition-colors',
            'hover:border-line-strong focus:border-accent focus:outline-none'
          )}
        />
        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setView('memory')}>
            查看全部 {memoryCount} 条
          </Button>
        </div>
        <QuickMemory agentId={agent.id} onAdd={addMemory} />
      </DrawerSection>

      {/* 统计 */}
      <DrawerSection label="状态">
        <div className="flex items-center justify-between gap-3 py-1">
          <span className="text-[12.5px] text-fg">启用</span>
          <Toggle
            checked={agent.enabled}
            onChange={() => toggleAgentEnabled(agent.id)}
            label="启用成员"
          />
        </div>
        <DrawerStat label="累计对话" value={`${agent.turns} 轮`} />
        <DrawerStat label="加入时间" value={formatRelative(agent.createdAt)} />
        <DrawerStat label="最近活跃" value={formatRelative(agent.lastActiveAt)} />
      </DrawerSection>
    </div>
  )
}

/** 手写一条记忆：写记忆的动作留在这儿，浏览和编辑在「记忆」视图 */
function QuickMemory({
  agentId,
  onAdd
}: {
  agentId: string
  onAdd: (agentId: string, content: string, source: 'manual') => void
}) {
  const [draft, setDraft] = useState('')

  return (
    <form
      className="mt-2"
      onSubmit={(e) => {
        e.preventDefault()
        const content = draft.trim()
        if (!content) return
        onAdd(agentId, content, 'manual')
        setDraft('')
      }}
    >
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="补一条记忆，回车写入"
        aria-label="手写记忆"
        className={cn(
          'h-7 w-full rounded-sm border border-line bg-raise px-2 text-[12px] text-fg',
          'placeholder:text-subtle transition-colors focus:border-accent focus:outline-none'
        )}
      />
    </form>
  )
}
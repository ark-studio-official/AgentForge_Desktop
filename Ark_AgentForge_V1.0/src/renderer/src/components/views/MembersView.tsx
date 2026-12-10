import { useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { CHANNEL_META } from '@shared/catalog'
import type { Agent } from '@shared/types'
import { useApp } from '@/store/useApp'
import { ViewBody, ViewHeader } from '@/components/shell/ViewHeader'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { Tag } from '@/components/ui/Tag'
import { Toggle } from '@/components/ui/Toggle'
import { StatusDot, CHANNEL_STATUS_TEXT } from '@/components/ui/StatusDot'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatRelative } from '@/lib/format'
import { cn } from '@/lib/cn'

type Filter = 'all' | 'attention' | 'off'

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'attention', label: '需要处理' },
  { value: 'off', label: '已停用' }
]

function needsAttention(agent: Agent): boolean {
  return agent.channels.some((c) => c.status === 'error' || c.status === 'disconnected')
}

function matches(agent: Agent, query: string): boolean {
  if (!query) return true
  const q = query.toLowerCase()
  return (
    agent.name.toLowerCase().includes(q) ||
    agent.role.toLowerCase().includes(q) ||
    agent.persona.toLowerCase().includes(q) ||
    agent.channels.some((c) => c.label.toLowerCase().includes(q))
  )
}

function AgentCard({ agent }: { agent: Agent }) {
  const openDrawer = useApp((s) => s.openDrawer)
  const toggleAgentEnabled = useApp((s) => s.toggleAgentEnabled)

  return (
    <article
      onClick={() => openDrawer({ kind: 'agent', id: agent.id })}
      className={cn(
        'group cursor-pointer rounded-lg border border-line bg-panel p-4 transition-colors',
        'hover:border-line-strong',
        !agent.enabled && 'opacity-60'
      )}
    >
      <div className="flex items-start gap-3.5">
        <Avatar agent={agent} size="lg" highlight={agent.isCaptain} />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-semibold text-fg">{agent.name}</h3>
            {agent.isCaptain && <Tag tone="accent">队长</Tag>}
            {!agent.enabled && <Tag tone="neutral">已停用</Tag>}
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted">{agent.role}</p>
          <p className="truncate-2 mt-1.5 text-[12px] leading-relaxed text-subtle">{agent.persona}</p>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {agent.channels.length === 0 ? (
              <span className="text-[11.5px] text-subtle">未绑定通道，只在应用内出现</span>
            ) : (
              agent.channels.map((channel) => (
                <span
                  key={channel.id}
                  className="inline-flex items-center gap-1.5 rounded-xs border border-line bg-sunken/60 px-1.5 py-0.5 text-[11.5px] text-muted"
                  title={
                    channel.status === 'error' && channel.error
                      ? channel.error
                      : `${CHANNEL_META[channel.kind].label} · ${CHANNEL_STATUS_TEXT[channel.status]}`
                  }
                >
                  <StatusDot status={channel.status} />
                  {channel.label}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2" onClick={(e) => e.stopPropagation()}>
          <Toggle
            checked={agent.enabled}
            onChange={() => toggleAgentEnabled(agent.id)}
            label={`${agent.enabled ? '停用' : '启用'} ${agent.name}`}
          />
          <span className="text-[11px] text-subtle">
            {agent.tools.length} 项工具 · {agent.turns} 轮
          </span>
          <span className="text-[11px] text-subtle">最近 {formatRelative(agent.lastActiveAt)}</span>
        </div>
      </div>
    </article>
  )
}

export function MembersView() {
  const agents = useApp((s) => s.agents)
  const createAgent = useApp((s) => s.createAgent)
  const openDrawer = useApp((s) => s.openDrawer)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')

  const list = useMemo(
    () =>
      agents.filter((a) => {
        if (!matches(a, query)) return false
        if (filter === 'attention') return needsAttention(a)
        if (filter === 'off') return !a.enabled
        return true
      }),
    [agents, query, filter]
  )

  const attentionCount = agents.filter(needsAttention).length

  return (
    <>
      <ViewHeader
        title="成员"
        description="每个人各自连一个通道、各自记一份账。人设、工具授权和记忆都在成员详情里改。"
        actions={
          <Button
            variant="primary"
            size="sm"
            onClick={() => openDrawer({ kind: 'agent', id: createAgent() })}
          >
            <Plus size={13} />
            添加成员
          </Button>
        }
        toolbar={
          <div className="flex items-center gap-2">
            <div className="relative flex-1 max-w-[260px]">
              <Search
                size={13}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-subtle"
                aria-hidden
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜名字、角色或通道"
                className={cn(
                  'h-8 w-full rounded-sm border border-line bg-panel pr-2.5 pl-7.5',
                  'text-[12.5px] text-fg placeholder:text-subtle',
                  'transition-colors hover:border-line-strong focus:border-accent focus:outline-none'
                )}
              />
            </div>

            <div className="flex items-center gap-0.5 rounded-sm border border-line bg-panel p-0.5">
              {FILTERS.map((f) => {
                const active = filter === f.value
                const count =
                  f.value === 'attention'
                    ? attentionCount
                    : f.value === 'off'
                      ? agents.filter((a) => !a.enabled).length
                      : agents.length
                return (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setFilter(f.value)}
                    className={cn(
                      'flex h-7 items-center gap-1.5 rounded-xs px-2 text-[12px] font-medium transition-colors',
                      active ? 'bg-sunken text-fg' : 'text-muted hover:text-fg'
                    )}
                  >
                    {f.label}
                    <span className="font-mono text-[11px] text-subtle tabular-nums">{count}</span>
                  </button>
                )
              })}
            </div>
          </div>
        }
      />

      <ViewBody>
        {list.length === 0 ? (
          <EmptyState
            title="没有符合条件的成员"
            body="换个关键词，或者把筛选切回「全部」。"
          />
        ) : (
          <div className="space-y-2.5">
            {list.map((agent) => (
              <AgentCard key={agent.id} agent={agent} />
            ))}
          </div>
        )}

        <p className="mt-5 text-[11.5px] leading-relaxed text-subtle">
          通道的接入与授权在下一阶段实现，这里现在只展示绑定关系和连接状态。
        </p>
      </ViewBody>
    </>
  )
}
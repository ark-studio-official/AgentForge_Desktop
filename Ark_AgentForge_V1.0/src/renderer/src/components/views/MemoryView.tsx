import { useMemo, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { MemoryEntry, MemorySource } from '@shared/types'
import { useApp } from '@/store/useApp'
import { ViewBody, ViewHeader } from '@/components/shell/ViewHeader'
import { Avatar } from '@/components/ui/Avatar'
import { Tag } from '@/components/ui/Tag'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatRelative } from '@/lib/format'
import { cn } from '@/lib/cn'

const SOURCE_META: Record<MemorySource, { label: string; tone: 'accent' | 'warn' | 'neutral' }> = {
  'memory-agent': { label: '记忆整理', tone: 'accent' },
  fallback: { label: '算法兜底', tone: 'warn' },
  manual: { label: '手写', tone: 'neutral' }
}

type Sort = 'weight' | 'recent'

function weightTone(weight: number): string {
  if (weight >= 0.85) return 'bg-ok'
  if (weight >= 0.6) return 'bg-accent'
  return 'bg-line-strong'
}

function MemoryRow({ entry, agentName, agentColor }: { entry: MemoryEntry; agentName: string; agentColor: string }) {
  const openDrawer = useApp((s) => s.openDrawer)
  const removeMemory = useApp((s) => s.removeMemory)
  const meta = SOURCE_META[entry.source]

  return (
    <article
      onClick={() => openDrawer({ kind: 'memory', id: entry.id })}
      className="group cursor-pointer rounded-lg border border-line bg-panel p-3.5 transition-colors hover:border-line-strong"
    >
      <div className="flex items-center gap-2">
        <span
          className="size-[7px] shrink-0 rounded-full"
          style={{ background: `var(--agent-${agentColor})` } as CSSProperties}
          aria-hidden
        />
        <span className="shrink-0 text-[12.5px] font-medium text-fg">{agentName}</span>
        <Tag tone={meta.tone}>{meta.label}</Tag>
        <span className="shrink-0 text-[11.5px] text-subtle">{formatRelative(entry.createdAt)}</span>

        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          <span
            className="flex items-center gap-1.5"
            title={`重要度 ${entry.weight.toFixed(2)}，压缩时按这个优先级保留`}
          >
            <span className="relative h-1 w-12 overflow-hidden rounded-full bg-sunken">
              <span
                className={cn('absolute inset-y-0 left-0 rounded-full', weightTone(entry.weight))}
                style={{ width: `${entry.weight * 100}%` }}
              />
            </span>
            <span className="font-mono text-[11px] text-subtle tabular-nums">
              {entry.weight.toFixed(2)}
            </span>
          </span>

          <button
            type="button"
            aria-label="删除这条记忆"
            onClick={(e) => {
              e.stopPropagation()
              removeMemory(entry.id)
            }}
            className="rounded-xs p-1 text-subtle opacity-0 transition-all group-hover:opacity-100 hover:bg-danger-soft hover:text-danger focus-visible:opacity-100"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <p className="prose-selectable mt-2 text-[13px] leading-relaxed whitespace-pre-wrap text-fg">
        {entry.content}
      </p>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {entry.tags.map((tag) => (
          <span key={tag} className="rounded-xs bg-sunken px-1.5 py-0.5 text-[11px] text-subtle">
            #{tag}
          </span>
        ))}
        <span className="ml-auto font-mono text-[11px] text-subtle tabular-nums">命中 {entry.hits} 次</span>
      </div>
    </article>
  )
}

export function MemoryView() {
  const memories = useApp((s) => s.memories)
  const agents = useApp((s) => s.agents)
  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [sort, setSort] = useState<Sort>('recent')

  const list = useMemo(() => {
    const filtered = memories.filter((m) => agentFilter === 'all' || m.agentId === agentFilter)
    return [...filtered].sort((a, b) =>
      sort === 'weight' ? b.weight - a.weight : b.createdAt - a.createdAt
    )
  }, [memories, agentFilter, sort])

  const fallbackCount = memories.filter((m) => m.source === 'fallback').length

  return (
    <>
      <ViewHeader
        title="记忆"
        description={
          <>
            记忆按人分开存，谁记的东西只有谁能用。上下文压缩前先由记忆 Agent 整理成条目；
            它没响应时走算法兜底直接落盘 session，目前兜底写了 {fallbackCount} 条。
          </>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAgentFilter('all')}
              className={cn(
                'h-7 rounded-sm px-2.5 text-[12px] font-medium transition-colors',
                agentFilter === 'all'
                  ? 'border border-line-strong bg-sunken text-fg'
                  : 'border border-line text-muted hover:text-fg'
              )}
            >
              全部
              <span className="ml-1.5 font-mono text-[11px] text-subtle tabular-nums">{memories.length}</span>
            </button>
            {agents.map((agent) => {
              const count = memories.filter((m) => m.agentId === agent.id).length
              const active = agentFilter === agent.id
              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setAgentFilter(agent.id)}
                  className={cn(
                    'flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-[12px] font-medium transition-colors',
                    active
                      ? 'border border-line-strong bg-sunken text-fg'
                      : 'border border-line text-muted hover:text-fg'
                  )}
                >
                  <Avatar agent={agent} size="xs" />
                  {agent.name}
                  <span className="font-mono text-[11px] text-subtle tabular-nums">{count}</span>
                </button>
              )
            })}

            <div className="ml-auto flex items-center gap-0.5 rounded-sm border border-line bg-panel p-0.5">
              {(
                [
                  { value: 'recent', label: '按时间' },
                  { value: 'weight', label: '按重要度' }
                ] as Array<{ value: Sort; label: string }>
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setSort(opt.value)}
                  className={cn(
                    'h-6 rounded-xs px-2 text-[12px] font-medium transition-colors',
                    sort === opt.value ? 'bg-sunken text-fg' : 'text-muted hover:text-fg'
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        }
      />

      <ViewBody>
        {list.length === 0 ? (
          <EmptyState
            title="这里还是空的"
            body="记忆会在上下文压缩时自动写入，你也可以在成员详情里手动补一条。"
          />
        ) : (
          <div className="space-y-2.5">
            {list.map((entry) => {
              const agent = agents.find((a) => a.id === entry.agentId)
              return (
                <MemoryRow
                  key={entry.id}
                  entry={entry}
                  agentName={agent?.name ?? '未知成员'}
                  agentColor={agent?.color ?? 'azure'}
                />
              )
            })}
          </div>
        )}
      </ViewBody>
    </>
  )
}
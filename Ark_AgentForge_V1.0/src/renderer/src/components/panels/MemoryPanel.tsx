import { Trash2 } from 'lucide-react'
import type { MemorySource } from '@shared/types'
import { useApp } from '@/store/useApp'
import { DrawerSection, DrawerStat } from '@/components/panels/DetailDrawer'
import { Button } from '@/components/ui/Button'
import { Tag } from '@/components/ui/Tag'
import { formatRelative } from '@/lib/format'
import { cn } from '@/lib/cn'

const SOURCE_NOTE: Record<MemorySource, string> = {
  'memory-agent': '上下文压缩前由记忆 Agent 整理出来的条目。',
  fallback: '记忆 Agent 没响应时，算法直接把 session 要点写盘的结果。',
  manual: '你手写的，优先级不会被压缩稀释。'
}

export function MemoryPanel({ id }: { id: string }) {
  const entry = useApp((s) => s.memories.find((m) => m.id === id))
  const agent = useApp((s) => s.agents.find((a) => a.id === entry?.agentId))
  const updateMemory = useApp((s) => s.updateMemory)
  const removeMemory = useApp((s) => s.removeMemory)
  const closeDrawer = useApp((s) => s.closeDrawer)

  if (!entry) return <p className="px-4 py-6 text-[12.5px] text-subtle">这条记忆已经不在了。</p>

  return (
    <div>
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-4">
        {agent && (
          <>
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: `var(--agent-${agent.color})` }}
              aria-hidden
            />
            <span className="text-[13px] font-semibold text-fg">{agent.name}</span>
            <span className="text-[12px] text-subtle">{agent.role}</span>
          </>
        )}
      </div>

      <DrawerSection label="内容">
        <textarea
          value={entry.content}
          rows={6}
          onChange={(e) => updateMemory(entry.id, { content: e.target.value })}
          aria-label="记忆内容"
          className={cn(
            'prose-selectable w-full resize-y rounded-sm border border-line bg-raise p-2.5',
            'text-[12.5px] leading-relaxed text-fg transition-colors',
            'hover:border-line-strong focus:border-accent focus:outline-none'
          )}
        />
      </DrawerSection>

      <DrawerSection label="重要度">
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={entry.weight}
            onChange={(e) => updateMemory(entry.id, { weight: Number(e.target.value) })}
            aria-label="重要度"
            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-sunken accent-[var(--accent)]"
          />
          <span className="w-9 text-right font-mono text-[11.5px] text-muted tabular-nums">
            {entry.weight.toFixed(2)}
          </span>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-subtle">
          压缩上下文时按这个值决定谁留谁走。手写的条目建议给到 0.8 以上。
        </p>
      </DrawerSection>

      <DrawerSection label="标签">
        <input
          value={entry.tags.join('、')}
          onChange={(e) =>
            updateMemory(entry.id, {
              tags: e.target.value
                .split(/[、,，\s]+/)
                .map((t) => t.trim())
                .filter(Boolean)
            })
          }
          aria-label="标签，用顿号或逗号分隔"
          placeholder="用顿号或逗号分隔"
          className={cn(
            'h-7 w-full rounded-sm border border-line bg-raise px-2 text-[12px] text-fg',
            'placeholder:text-subtle transition-colors focus:border-accent focus:outline-none'
          )}
        />
        {entry.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {entry.tags.map((tag) => (
              <span key={tag} className="rounded-xs bg-sunken px-1.5 py-0.5 text-[11px] text-subtle">
                #{tag}
              </span>
            ))}
          </div>
        )}
      </DrawerSection>

      <DrawerSection label="来源与记录">
        <div className="mb-2">
          <Tag tone={entry.source === 'fallback' ? 'warn' : entry.source === 'manual' ? 'neutral' : 'accent'}>
            {entry.source === 'memory-agent' ? '记忆整理' : entry.source === 'fallback' ? '算法兜底' : '手写'}
          </Tag>
        </div>
        <p className="mb-2 text-[11.5px] leading-relaxed text-subtle">{SOURCE_NOTE[entry.source]}</p>
        <DrawerStat label="写入时间" value={formatRelative(entry.createdAt)} />
        <DrawerStat label="被引用" value={`${entry.hits} 次`} />
      </DrawerSection>

      <div className="px-4 py-4">
        <Button
          variant="danger"
          size="sm"
          block
          onClick={() => {
            removeMemory(entry.id)
            closeDrawer()
          }}
        >
          <Trash2 size={12} />
          删除这条记忆
        </Button>
      </div>
    </div>
  )
}
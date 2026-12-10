import { useState } from 'react'
import { ChevronRight, CircleCheck, CircleX, LoaderCircle } from 'lucide-react'
import type { CommandRecord } from '@shared/types'
import { formatClock, formatDuration } from '@/lib/format'
import { cn } from '@/lib/cn'

/**
 * 会话流里的一行命令记录。
 * run 与 done 成对，所以这里既看得到「什么时候敲的」也看得到「结果如何」，
 * 不是弹一下就没了的 toast。
 */
export function CommandRow({ record }: { record: CommandRecord }) {
  const [open, setOpen] = useState(false)
  const expandable = Boolean(record.text || record.args)

  return (
    <div className="animate-rise px-1 py-0.5">
      <button
        type="button"
        disabled={!expandable}
        onClick={() => expandable && setOpen((v) => !v)}
        className={cn(
          'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left transition-colors',
          expandable && 'hover:bg-sunken/70'
        )}
      >
        {expandable ? (
          <ChevronRight
            size={11}
            className={cn('shrink-0 text-subtle transition-transform duration-200', open && 'rotate-90')}
            aria-hidden
          />
        ) : (
          <span className="size-[11px] shrink-0" aria-hidden />
        )}

        <span className="shrink-0">
          {record.status === 'running' && (
            <LoaderCircle size={12} className="animate-spin text-accent" aria-label="执行中" />
          )}
          {record.status === 'success' && (
            <CircleCheck size={12} className="text-ok" aria-label="成功" />
          )}
          {record.status === 'error' && (
            <CircleX size={12} className="text-danger" aria-label="失败" />
          )}
        </span>

        <span className="shrink-0 font-mono text-[12px] text-fg">/{record.name}</span>
        {record.args && (
          <span className="shrink-0 font-mono text-[11.5px] text-subtle">{record.args}</span>
        )}

        {record.status !== 'running' && (
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-[11.5px]',
              record.status === 'error' ? 'text-danger' : 'text-subtle'
            )}
          >
            {record.text}
          </span>
        )}

        <time className="ml-auto shrink-0 font-mono text-[11px] text-subtle tabular-nums">
          {record.durationMs !== undefined
            ? formatDuration(record.durationMs)
            : formatClock(record.startedAt)}
        </time>
      </button>

      {open && (
        <div className="animate-fade mt-0.5 space-y-1.5 rounded-sm border border-line bg-sunken/50 px-2.5 py-2">
          <div className="font-mono text-[11.5px] text-subtle">{record.raw}</div>
          {record.text && (
            <pre className="prose-selectable font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted">
              {record.text}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
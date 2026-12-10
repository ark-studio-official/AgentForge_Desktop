import { useState } from 'react'
import { Check, ChevronRight, LoaderCircle, ShieldAlert, TriangleAlert } from 'lucide-react'
import type { ToolCall } from '@shared/types'
import { formatDuration } from '@/lib/format'
import { Tag } from '@/components/ui/Tag'
import { cn } from '@/lib/cn'

const VERDICT_TAG = {
  denied: { tone: 'danger', text: '已拦截' },
  'needs-approval': { tone: 'warn', text: '待你确认' }
} as const

/**
 * 一次工具调用一行。默认只显示「做了什么 + 多久」，
 * 需要看结果时展开，避免把气泡撑成一坨日志。
 */
export function ToolCallRow({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false)
  const expandable = Boolean(call.resultPreview)

  return (
    <div className="overflow-hidden rounded-sm border border-line bg-sunken/60">
      <button
        type="button"
        disabled={!expandable}
        onClick={() => expandable && setOpen((v) => !v)}
        className={cn(
          'flex w-full items-center gap-2 px-2 py-1.5 text-left',
          expandable && 'hover:bg-sunken'
        )}
      >
        {expandable ? (
          <ChevronRight
            size={12}
            className={cn('shrink-0 text-subtle transition-transform duration-200', open && 'rotate-90')}
            aria-hidden
          />
        ) : (
          <span className="size-3 shrink-0" aria-hidden />
        )}

        <span className="shrink-0">
          {call.status === 'running' && (
            <LoaderCircle size={13} className="animate-spin text-accent" aria-label="执行中" />
          )}
          {call.status === 'ok' && <Check size={13} className="text-ok" aria-label="成功" />}
          {call.status === 'error' && (
            <TriangleAlert size={13} className="text-danger" aria-label="失败" />
          )}
        </span>

        <span className="shrink-0 font-mono text-[11.5px] text-fg">{call.name}</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-subtle">{call.argsLabel}</span>

        {call.verdict && call.verdict !== 'allowed' && (
          <Tag tone={VERDICT_TAG[call.verdict].tone}>
            <ShieldAlert size={10} aria-hidden />
            {VERDICT_TAG[call.verdict].text}
          </Tag>
        )}

        {call.durationMs !== undefined && (
          <span className="shrink-0 font-mono text-[11px] text-subtle tabular-nums">
            {formatDuration(call.durationMs)}
          </span>
        )}
      </button>

      {open && call.resultPreview && (
        <div className="animate-fade border-t border-line px-2.5 py-2 pl-[30px]">
          <pre className="prose-selectable font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted">
            {call.resultPreview}
          </pre>
        </div>
      )}
    </div>
  )
}
import { useState, type ReactNode } from 'react'
import { ChevronRight, GitCompareArrows, ShieldCheck, ShieldAlert, ShieldQuestion } from 'lucide-react'
import type { Verification, VerdictAgreement } from '@shared/types'
import { formatDuration } from '@/lib/format'
import { Tag } from '@/components/ui/Tag'
import { cn } from '@/lib/cn'

const AGREEMENT: Record<
  VerdictAgreement,
  { label: string; tone: 'ok' | 'warn' | 'neutral'; Icon: typeof ShieldCheck }
> = {
  agree: { label: '独立复核一致', tone: 'ok', Icon: ShieldCheck },
  dispute: { label: '独立复核有分歧', tone: 'warn', Icon: ShieldAlert },
  unknown: { label: '尚未判定', tone: 'neutral', Icon: ShieldQuestion }
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold tracking-[0.05em] text-subtle uppercase">{label}</div>
      <div className="prose-selectable text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg">
        {children}
      </div>
    </div>
  )
}

/**
 * 多重验证的落点。
 * 卖点在「另起一个完全不知道前情的模型」，所以卡片里必须把
 * 「它看到了什么」和「它答了什么」都摆出来，否则用户没法判断可信度。
 */
export function VerificationCard({ verification }: { verification: Verification }) {
  const [open, setOpen] = useState(false)
  const meta = AGREEMENT[verification.agreement]
  const { Icon } = meta

  return (
    <div
      className={cn(
        'overflow-hidden rounded-md border',
        verification.agreement === 'dispute'
          ? 'border-warn/35 bg-warn-soft/40'
          : 'border-line bg-sunken/50'
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-sunken/70"
      >
        <ChevronRight
          size={12}
          className={cn('shrink-0 text-subtle transition-transform duration-200', open && 'rotate-90')}
          aria-hidden
        />
        <GitCompareArrows size={13} className="shrink-0 text-muted" aria-hidden />
        <span className="shrink-0 text-[12px] font-medium text-fg">多重验证</span>
        <Tag tone={meta.tone} dot>
          {meta.label}
        </Tag>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-subtle tabular-nums">
          无上下文复核 · {formatDuration(verification.latencyMs)}
        </span>
      </button>

      {open && (
        <div className="animate-fade space-y-3.5 border-t border-line px-3 py-3">
          <Block label="它看到的原始诉求">{verification.extractedQuestion}</Block>

          <div className="h-px bg-line" aria-hidden />

          <Block label="它在零上下文下的回答">{verification.cleanAnswer}</Block>

          <div className="h-px bg-line" aria-hidden />

          <div className="flex flex-wrap items-center gap-2">
            <Icon size={13} className="text-muted" aria-hidden />
            <span className="text-[12px] text-muted">
              {verification.agreement === 'agree'
                ? '两份回答指向同一结论，主回答可信度较高。'
                : verification.agreement === 'dispute'
                  ? '两份回答不一致，建议人工确认后再采信。'
                  : '还没跑出比对结论。'}
            </span>
            <Tag tone={verification.adopted ? 'accent' : 'neutral'}>
              {verification.adopted ? '主回答已采纳' : '主回答未采纳'}
            </Tag>
          </div>

          {verification.divergence && (
            <div className="rounded-sm border border-warn/30 bg-warn-soft/50 px-2.5 py-2">
              <div className="mb-1 text-[11px] font-semibold tracking-[0.05em] text-warn uppercase">
                分歧点
              </div>
              <div className="prose-selectable text-[12.5px] leading-relaxed text-fg">
                {verification.divergence}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface FormRowProps {
  label: string
  /** 一行说明，讲清这个开关到底管什么 */
  hint?: string
  control: ReactNode
  /** 说明文字挂在标题下方还是控件下方 */
  hintBelow?: boolean
  className?: string
}

/** 设置项的统一排布：左边说清楚，右边放控件 */
export function FormRow({ label, hint, control, hintBelow, className }: FormRowProps) {
  const hintNode = hint ? (
    <div className="text-[12px] leading-relaxed text-subtle">{hint}</div>
  ) : null

  return (
    <div className={cn('px-4 py-3', className)}>
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-fg">{label}</div>
          {hint && !hintBelow && <div className="mt-0.5">{hintNode}</div>}
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-px">{control}</div>
      </div>
      {hint && hintBelow && <div className="mt-1">{hintNode}</div>}
    </div>
  )
}

/** 带下划线的分组标题 */
export function GroupTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-4">
      <h3 className="text-[12px] font-semibold tracking-[0.06em] text-subtle uppercase">{children}</h3>
      {aside}
    </div>
  )
}

/** 设置卡片：一组相关项装在一起，行间用细分隔线 */
export function Card({
  title,
  description,
  children,
  aside
}: {
  title: string
  description?: string
  children: ReactNode
  aside?: ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-panel">
      <header className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-semibold text-fg">{title}</h2>
          {description && <p className="mt-0.5 text-[12px] leading-relaxed text-subtle">{description}</p>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </header>
      <div className="divide-y divide-line">{children}</div>
    </section>
  )
}
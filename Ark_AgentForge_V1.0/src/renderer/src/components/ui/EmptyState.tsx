import type { ReactNode } from 'react'

export interface EmptyStateProps {
  title: string
  body?: ReactNode
  /** 一个主行动，别放两个互相抢注意力的按钮 */
  action?: ReactNode
}

export function EmptyState({ title, body, action }: EmptyStateProps) {
  return (
    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 px-6 text-center">
      <h3 className="text-[14px] font-semibold text-fg">{title}</h3>
      {body && <p className="max-w-[380px] text-[12.5px] leading-relaxed text-subtle">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
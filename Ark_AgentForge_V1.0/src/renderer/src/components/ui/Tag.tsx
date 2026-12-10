import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger'

const TONES: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  accent: 'bg-accent-soft text-accent',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger'
}

export interface TagProps {
  children: ReactNode
  tone?: Tone
  /** 前面带一个小圆点，用来标状态 */
  dot?: boolean
  className?: string
}

export function Tag({ children, tone = 'neutral', dot, className }: TagProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-xs px-1.5 py-0.5 text-[11.5px] leading-[1.5] font-medium whitespace-nowrap',
        TONES[tone],
        className
      )}
    >
      {dot && <span className="size-[5px] rounded-full bg-current" />}
      {children}
    </span>
  )
}
import type { CSSProperties } from 'react'
import type { Agent } from '@shared/types'
import { cn } from '@/lib/cn'

type Size = 'xs' | 'sm' | 'md' | 'lg'

const SIZES: Record<Size, string> = {
  xs: 'size-5 text-[10px]',
  sm: 'size-7 text-[12px]',
  md: 'size-8 text-[13px]',
  lg: 'size-11 text-[16px]'
}

export interface AvatarProps {
  agent: Agent
  size?: Size
  /** 队长加一圈描边，群聊里一眼能认出兜底应答的人 */
  highlight?: boolean
  className?: string
}

/** 用名字首字做头像，不占外部资源，主题切换自动跟随身份色 */
export function Avatar({ agent, size = 'md', highlight, className }: AvatarProps) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-medium agent-soft agent-text',
        SIZES[size],
        highlight && 'agent-ring',
        !agent.enabled && 'opacity-45 saturate-0',
        className
      )}
      style={{ '--agent-color': `var(--agent-${agent.color})` } as CSSProperties}
      aria-hidden
    >
      {agent.name.slice(0, 1)}
    </span>
  )
}
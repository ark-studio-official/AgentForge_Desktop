import type { ChannelStatus } from '@shared/types'
import { cn } from '@/lib/cn'

const COLORS: Record<ChannelStatus, string> = {
  connected: 'bg-ok',
  connecting: 'bg-warn',
  disconnected: 'bg-subtle',
  error: 'bg-danger'
}

export const CHANNEL_STATUS_TEXT: Record<ChannelStatus, string> = {
  connected: '已连接',
  connecting: '连接中',
  disconnected: '未连接',
  error: '连接异常'
}

export interface StatusDotProps {
  status: ChannelStatus
  /** connecting 时轻微呼吸，其余静止 */
  pulse?: boolean
  className?: string
}

export function StatusDot({ status, pulse = true, className }: StatusDotProps) {
  return (
    <span className={cn('relative inline-flex size-[7px] shrink-0', className)}>
      {pulse && status === 'connecting' && (
        <span className={cn('absolute inset-0 animate-ping rounded-full opacity-60', COLORS[status])} />
      )}
      <span className={cn('relative size-[7px] rounded-full', COLORS[status])} />
    </span>
  )
}
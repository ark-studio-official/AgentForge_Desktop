import { Brain, MessagesSquare, Settings, Users, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ViewKey } from '@shared/types'
import { useApp } from '@/store/useApp'
import { channelHealth } from '@/lib/selectors'
import { Tooltip } from '@/components/ui/Tooltip'
import { cn } from '@/lib/cn'

interface RailItem {
  key: ViewKey
  label: string
  icon: LucideIcon
  hint: string
}

const ITEMS: RailItem[] = [
  { key: 'chat', label: '群聊', icon: MessagesSquare, hint: '和所有成员一起说话' },
  { key: 'members', label: '成员', icon: Users, hint: '人设、通道与工具授权' },
  { key: 'memory', label: '记忆', icon: Brain, hint: '每个人各自的长期记忆' },
  { key: 'tools', label: '工具', icon: Wrench, hint: '可调用的能力与沙箱裁决' },
  { key: 'settings', label: '设置', icon: Settings, hint: '接入点、模型与安全边界' }
]

export function Rail() {
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)
  const agents = useApp((s) => s.agents)
  const broken = channelHealth(agents).broken

  return (
    <nav
      aria-label="主导航"
      className="flex w-[58px] shrink-0 flex-col items-center gap-1 border-r border-line bg-panel py-2.5"
    >
      {ITEMS.map((item, index) => {
        const active = view === item.key
        const Icon = item.icon
        return (
          <Tooltip
            key={item.key}
            content={
              <span className="flex items-center gap-2">
                <span className="font-medium text-fg">{item.label}</span>
                <span>{item.hint}</span>
                <kbd className="rounded-xs border border-line px-1 font-mono text-[10.5px] text-subtle">
                  Alt+{index + 1}
                </kbd>
              </span>
            }
          >
            <button
              type="button"
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => setView(item.key)}
              className={cn(
                'relative flex size-[38px] items-center justify-center rounded-md transition-colors duration-150',
                active ? 'bg-sunken text-fg' : 'text-subtle hover:bg-sunken/60 hover:text-muted'
              )}
            >
              {/* 选中态用一根细条表示，比整块高亮更不打扰 */}
              <span
                className={cn(
                  'absolute top-1/2 -left-[9px] h-4 w-[2px] -translate-y-1/2 rounded-full bg-accent transition-opacity duration-200',
                  active ? 'opacity-100' : 'opacity-0'
                )}
                aria-hidden
              />
              <Icon size={18} strokeWidth={active ? 1.9 : 1.7} />

              {item.key === 'members' && broken > 0 && (
                <span className="absolute top-[7px] right-[7px] size-[6px] rounded-full bg-danger ring-2 ring-panel" />
              )}
            </button>
          </Tooltip>
        )
      })}
    </nav>
  )
}
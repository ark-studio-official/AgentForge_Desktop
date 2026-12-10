import { FolderOpen } from 'lucide-react'
import { PERMISSION_PRESETS } from '@shared/commands'
import type { ThemeMode } from '@shared/types'
import { useApp } from '@/store/useApp'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { CredentialEditor } from '@/components/settings/CredentialEditor'
import { cn } from '@/lib/cn'

const THEME_CARDS: Array<{ value: ThemeMode; label: string; hint: string }> = [
  { value: 'light', label: '浅色', hint: '白天、浅色桌面环境' },
  { value: 'dark', label: '深色', hint: '长时间盯着屏幕' },
  { value: 'system', label: '跟随系统', hint: '跟着 Windows 的昼夜走' }
]

/** 第一步：选主题。选完立刻生效，不是先记着最后再应用。说明文案在 ONBOARDING_STEP_META 里，这里不重复。 */
export function WelcomeStep() {
  const theme = useApp((s) => s.settings.theme)
  const patchOnboarding = useApp((s) => s.patchOnboarding)

  return (
    <div className="grid grid-cols-3 gap-2">
        {THEME_CARDS.map((card) => {
          const active = theme === card.value
          return (
            <button
              key={card.value}
              type="button"
              aria-pressed={active}
              onClick={() => patchOnboarding({ theme: card.value })}
              className={cn(
                'rounded-lg border p-3 text-left transition-colors',
                active
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-panel hover:border-line-strong'
              )}
            >
              {/* 主题色板：浅色一张白底、深色一张黑底、跟随系统各占一半 */}
              <span
                className={cn(
                  'mb-2 flex h-10 w-full overflow-hidden rounded-sm border border-line',
                  card.value === 'system' && '[&>span]:flex-1'
                )}
              >
                {card.value === 'system' ? (
                  <>
                    <span className="bg-white" />
                    <span className="bg-[#0E0F11]" />
                  </>
                ) : (
                  <span className={card.value === 'light' ? 'bg-white' : 'bg-[#0E0F11]'} />
                )}
              </span>
              <span className={cn('block text-[13px] font-medium', active ? 'text-fg' : 'text-muted')}>
                {card.label}
              </span>
              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-subtle">{card.hint}</span>
            </button>
          )
        })}
    </div>
  )
}

/** 第二步：接模型。直接复用设置页那套凭据编辑器，Key 只在一个地方输。 */
export function EndpointStep() {
  return (
    <div>
      <CredentialEditor variant="onboarding" />
    </div>
  )
}

/** 第三步：划工作区。这是安全边界的地基，值得单独占一步。 */
export function WorkspaceStep() {
  const root = useApp((s) => s.settings.sandbox.workspaceRoot)
  const pickWorkspaceRoot = useApp((s) => s.pickWorkspaceRoot)

  return (
    <div>
      <div className="flex items-center gap-3 rounded-lg border border-line bg-panel px-3 py-3">
        <FolderOpen size={15} className="shrink-0 text-subtle" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg">
          {root || '还没选'}
        </span>
        <Button size="sm" onClick={() => void pickWorkspaceRoot()}>
          选择目录
        </Button>
      </div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-subtle">
        不选也能用，只是涉及读写的工具都会被拦下来问你。
      </p>
    </div>
  )
}

/** 第四步：确认队长。不 @ 任何人时由 TA 应答。 */
export function MembersStep() {
  const agents = useApp((s) => s.agents)
  const captainId = useApp((s) => s.onboarding.captainId)
  const patchOnboarding = useApp((s) => s.patchOnboarding)
  const current = captainId ?? agents.find((a) => a.isCaptain)?.id

  return (
    <div className="space-y-1.5">
        {agents
          .filter((a) => a.enabled)
          .map((agent) => {
            const active = current === agent.id
            return (
              <button
                key={agent.id}
                type="button"
                aria-pressed={active}
                onClick={() => patchOnboarding({ captainId: agent.id })}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                  active ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:border-line-strong'
                )}
              >
                <Avatar agent={agent} size="sm" highlight={active} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-fg">{agent.name}</span>
                  <span className="block truncate text-[11.5px] text-subtle">{agent.role}</span>
                </span>
                {active && <span className="shrink-0 text-[11.5px] text-accent">当前队长</span>}
              </button>
            )
          })}
    </div>
  )
}

/** 收尾：把刚才定下来的东西列一遍，让人确认自己改了什么。 */
export function DoneStep() {
  const settings = useApp((s) => s.settings)
  const agents = useApp((s) => s.agents)
  const endpoints = useApp((s) => s.endpoints)
  const captain = agents.find((a) => a.isCaptain)
  const endpoint = endpoints.find((e) => e.id === settings.endpointId)

  const rows: Array<[string, string]> = [
    ['主题', settings.theme === 'system' ? '跟随系统' : settings.theme === 'light' ? '浅色' : '深色'],
    ['接入点', endpoint ? `${endpoint.label}${endpoint.hasKey ? ' · 已配置 Key' : ' · 未配置 Key'}` : '未选择'],
    ['工作区', settings.sandbox.workspaceRoot || '未设置'],
    ['队长', captain?.name ?? '未指定'],
    ['权限', PERMISSION_PRESETS.find((p) => p.id === settings.permissionPreset)?.label ?? settings.permissionPreset]
  ]

  return (
    <div>
      <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
        这些是刚才定下来的，都已经是生效状态，不是待办。
      </p>
      <div className="overflow-hidden rounded-lg border border-line">
        {rows.map(([label, value], i) => (
          <div
            key={label}
            className={cn(
              'flex items-baseline gap-4 px-3 py-2',
              i > 0 && 'border-t border-line'
            )}
          >
            <span className="w-16 shrink-0 text-[12px] text-subtle">{label}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg">{value}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11.5px] leading-relaxed text-subtle">
        输入 <span className="rounded-xs bg-sunken px-1 font-mono">/</span> 看全部命令，
        输入 <span className="rounded-xs bg-sunken px-1 font-mono">@</span> 指派成员。
      </p>
    </div>
  )
}
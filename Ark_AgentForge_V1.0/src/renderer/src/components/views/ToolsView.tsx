import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react'
import type { ToolDescriptor, ToolGroup, ToolRisk } from '@shared/types'
import { TOOL_GROUP_META } from '@shared/catalog'
import { useApp } from '@/store/useApp'
import { ViewBody, ViewHeader } from '@/components/shell/ViewHeader'
import { Card } from '@/components/ui/FormRow'
import { Tag } from '@/components/ui/Tag'
import { Toggle } from '@/components/ui/Toggle'
import { formatRelative } from '@/lib/format'

const RISK_META: Record<ToolRisk, { label: string; tone: 'neutral' | 'warn' | 'danger'; Icon: typeof ShieldCheck }> = {
  safe: { label: '只读', tone: 'neutral', Icon: ShieldCheck },
  guarded: { label: '需守卫', tone: 'warn', Icon: ShieldQuestion },
  dangerous: { label: '高危', tone: 'danger', Icon: ShieldAlert }
}

const GROUP_ORDER: ToolGroup[] = ['file', 'shell', 'web', 'data', 'agent', 'memory']

function ToolRow({ tool }: { tool: ToolDescriptor }) {
  const toggleTool = useApp((s) => s.toggleTool)
  const openDrawer = useApp((s) => s.openDrawer)
  const risk = RISK_META[tool.risk]
  const { Icon } = risk

  return (
    <div className="flex items-start gap-4 px-4 py-2.5">
      <button
        type="button"
        onClick={() => openDrawer({ kind: 'tool', id: tool.id })}
        className="min-w-0 flex-1 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="font-mono text-[12.5px] text-fg">{tool.name}</span>
          <Tag tone={risk.tone}>
            <Icon size={10} aria-hidden />
            {risk.label}
          </Tag>
        </div>
        <p className="mt-0.5 text-[12px] leading-relaxed text-subtle">{tool.description}</p>
      </button>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <Toggle
          checked={tool.enabled}
          onChange={() => toggleTool(tool.id)}
          label={`${tool.enabled ? '关闭' : '启用'} ${tool.name}`}
        />
        {tool.calls > 0 && (
          <span className="font-mono text-[11px] text-subtle tabular-nums">
            {tool.calls} 次 · {formatRelative(tool.lastUsedAt ?? Date.now())}
          </span>
        )}
      </div>
    </div>
  )
}

export function ToolsView() {
  const tools = useApp((s) => s.tools)
  const setView = useApp((s) => s.setView)
  const enableAllTools = useApp((s) => s.enableAllTools)
  const enabledCount = tools.filter((t) => t.enabled).length

  return (
    <>
      <ViewHeader
        title="工具"
        description={
          <>
            当前开放 {enabledCount} / {tools.length} 项。高危项默认关闭，开启后每次调用仍要过沙箱裁决——
            裁决规则在「设置 · 安全边界」里。
          </>
        }
        actions={
          <button
            type="button"
            onClick={() => setView('settings')}
            className="h-7 rounded-sm border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
          >
            安全边界
          </button>
        }
      />

      <ViewBody>
        <div className="space-y-4">
          {GROUP_ORDER.map((group) => {
            const items = tools.filter((t) => t.group === group)
            if (!items.length) return null
            const on = items.filter((t) => t.enabled).length

            return (
              <Card
                key={group}
                title={TOOL_GROUP_META[group].label}
                description={`${on} / ${items.length} 项已开放`}
                aside={
                  <button
                    type="button"
                    onClick={() => enableAllTools(group, on < items.length)}
                    className="h-7 rounded-sm border border-line px-2.5 text-[12px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
                  >
                    {on < items.length ? '全开' : '全关'}
                  </button>
                }
              >
                {items.map((tool) => (
                  <ToolRow key={tool.id} tool={tool} />
                ))}
              </Card>
            )
          })}
        </div>
      </ViewBody>
    </>
  )
}
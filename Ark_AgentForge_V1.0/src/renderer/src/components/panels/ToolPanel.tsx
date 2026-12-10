import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react'
import type { ToolRisk } from '@shared/types'
import { TOOL_GROUP_META } from '@shared/catalog'
import { useApp } from '@/store/useApp'
import { DrawerSection, DrawerStat } from '@/components/panels/DetailDrawer'
import { Avatar } from '@/components/ui/Avatar'
import { Tag } from '@/components/ui/Tag'
import { Toggle } from '@/components/ui/Toggle'
import { formatRelative } from '@/lib/format'

const RISK_META: Record<ToolRisk, { label: string; tone: 'neutral' | 'warn' | 'danger'; Icon: typeof ShieldCheck; note: string }> = {
  safe: {
    label: '只读',
    tone: 'neutral',
    Icon: ShieldCheck,
    note: '不改动任何状态，沙箱默认放行。'
  },
  guarded: {
    label: '需守卫',
    tone: 'warn',
    Icon: ShieldQuestion,
    note: '会写文件或出网，按「安全边界」里的策略逐次裁决。'
  },
  dangerous: {
    label: '高危',
    tone: 'danger',
    Icon: ShieldAlert,
    note: '能起子进程或改系统状态，默认关闭，开启后仍受破坏性命令拦截约束。'
  }
}

export function ToolPanel({ id }: { id: string }) {
  const tool = useApp((s) => s.tools.find((t) => t.id === id))
  const agents = useApp((s) => s.agents)
  const toggleTool = useApp((s) => s.toggleTool)

  if (!tool) return <p className="px-4 py-6 text-[12.5px] text-subtle">这个工具已经不在目录里了。</p>

  const risk = RISK_META[tool.risk]
  const { Icon } = risk
  const holders = agents.filter((a) => a.tools.includes(tool.id))

  return (
    <div>
      <div className="border-b border-line px-4 py-4">
        <h3 className="font-mono text-[15px] font-semibold text-fg">{tool.name}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Tag tone="neutral">{TOOL_GROUP_META[tool.group].label}</Tag>
          <Tag tone={risk.tone} dot>
            {risk.label}
          </Tag>
          {!tool.enabled && <Tag tone="neutral">已关闭</Tag>}
        </div>
      </div>

      <DrawerSection label="说明">
        <p className="text-[12.5px] leading-relaxed text-fg">{tool.description}</p>
        <p className="mt-2 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-subtle">
          <Icon size={12} className="mt-0.5 shrink-0" aria-hidden />
          {risk.note}
        </p>
      </DrawerSection>

      <DrawerSection label="开关">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] text-fg">{tool.enabled ? '已开放' : '已关闭'}</span>
          <Toggle
            checked={tool.enabled}
            onChange={() => toggleTool(tool.id)}
            label={`${tool.enabled ? '关闭' : '开放'} ${tool.name}`}
          />
        </div>
      </DrawerSection>

      <DrawerSection label={`哪些成员能用 · ${holders.length}`}>
        {holders.length === 0 ? (
          <p className="text-[12px] text-subtle">还没授权给任何成员，开了也没人会用。</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {holders.map((agent) => (
              <span
                key={agent.id}
                className="inline-flex items-center gap-1.5 rounded-xs border border-line bg-sunken/60 py-0.5 pr-2 pl-1 text-[11.5px] text-muted"
              >
                <Avatar agent={agent} size="xs" />
                {agent.name}
              </span>
            ))}
          </div>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-subtle">
          授权在成员详情里改。
        </p>
      </DrawerSection>

      <DrawerSection label="调用记录">
        <DrawerStat label="累计调用" value={`${tool.calls} 次`} />
        <DrawerStat
          label="最近一次"
          value={tool.lastUsedAt ? formatRelative(tool.lastUsedAt) : '没跑过'}
        />
      </DrawerSection>
    </div>
  )
}
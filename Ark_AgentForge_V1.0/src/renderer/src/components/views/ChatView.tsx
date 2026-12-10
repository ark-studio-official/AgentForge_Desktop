import { useApp } from '@/store/useApp'
import { MessageList } from '@/components/chat/MessageList'
import { Composer } from '@/components/chat/Composer'
import { Avatar } from '@/components/ui/Avatar'
import { Tooltip } from '@/components/ui/Tooltip'

/** 头像堆叠，最多露 5 个，多的折成 +N */
function MemberStack() {
  const agents = useApp((s) => s.agents)
  const openDrawer = useApp((s) => s.openDrawer)
  const shown = agents.slice(0, 5)
  const rest = agents.length - shown.length

  return (
    <div className="flex items-center">
      {shown.map((agent, i) => (
        <Tooltip key={agent.id} content={`${agent.name} · ${agent.role}`} delay={400}>
          <button
            type="button"
            onClick={() => openDrawer({ kind: 'agent', id: agent.id })}
            className="rounded-full ring-2 ring-bg transition-transform duration-150 hover:-translate-y-0.5"
            style={{ marginLeft: i === 0 ? 0 : -8, zIndex: shown.length - i }}
          >
            <Avatar agent={agent} size="sm" highlight={agent.isCaptain} />
          </button>
        </Tooltip>
      ))}
      {rest > 0 && (
        <span
          className="ml-[-8px] flex size-7 items-center justify-center rounded-full bg-sunken text-[11px] font-medium text-muted ring-2 ring-bg"
          style={{ zIndex: 0 }}
        >
          +{rest}
        </span>
      )}
    </div>
  )
}

export function ChatView() {
  const agents = useApp((s) => s.agents)

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* 通道健康度只在标题栏出现一次，这里不重复 */}
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line px-6">
        <MemberStack />
        <span className="text-[12.5px] text-muted">
          {agents.length} 位成员
          <span className="mx-1.5 text-subtle">·</span>
          <span className="text-subtle">
            {agents.filter((a) => a.enabled).length} 人应答中
          </span>
        </span>
      </header>

      <MessageList />
      <Composer />
    </div>
  )
}
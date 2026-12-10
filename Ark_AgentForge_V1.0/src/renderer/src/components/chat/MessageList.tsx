import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import type { Message } from '@shared/types'
import { useApp } from '@/store/useApp'
import { MessageBubble } from '@/components/chat/MessageBubble'
import { EmptyState } from '@/components/ui/EmptyState'
import { formatDayDivider } from '@/lib/format'
import { cn } from '@/lib/cn'

const COLLAPSE_GAP = 5 * 60_000
const NEAR_BOTTOM = 80

function startOfDay(ts: number): number {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

interface Row {
  message: Message
  collapsed: boolean
  divider?: string
}

function buildRows(messages: Message[]): Row[] {
  const rows: Row[] = []
  let prev: Message | undefined

  for (const message of messages) {
    const divider =
      !prev || startOfDay(prev.createdAt) !== startOfDay(message.createdAt)
        ? formatDayDivider(message.createdAt)
        : undefined

    const collapsed =
      !divider &&
      prev !== undefined &&
      message.role !== 'system' &&
      message.role !== 'command' &&
      prev.role !== 'system' &&
      prev.role !== 'command' &&
      prev.role === message.role &&
      prev.authorId === message.authorId &&
      message.createdAt - prev.createdAt < COLLAPSE_GAP

    rows.push({ message, collapsed, divider })
    prev = message
  }
  return rows
}

export function MessageList() {
  const messages = useApp((s) => s.messages)
  const agents = useApp((s) => s.agents)
  const setView = useApp((s) => s.setView)
  const openDrawer = useApp((s) => s.openDrawer)

  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const [showJump, setShowJump] = useState(false)

  const rows = buildRows(messages)

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
    stickToBottom.current = true
    setShowJump(false)
  }, [])

  const onScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distance < NEAR_BOTTOM
    stickToBottom.current = nearBottom
    setShowJump(!nearBottom && messages.length > 0)
  }, [messages.length])

  // 首次挂载直接贴底，不做动画
  useLayoutEffect(() => {
    scrollToBottom('auto')
  }, [scrollToBottom])

  // 新消息到达时，只有用户本来就贴在底部才跟随
  useEffect(() => {
    if (stickToBottom.current) scrollToBottom('auto')
  }, [messages, scrollToBottom])

  const agentOf = (id: string) => agents.find((a) => a.id === id)

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="h-full overflow-y-auto overflow-x-hidden px-6 pt-3 pb-6"
      >
        {messages.length === 0 ? (
          <EmptyState
            title="还没有人说过话"
            body={
              <>
                不 @ 任何人时，默认由队长应答；@ 谁就是谁答。
                <br />
                输入 <code className="rounded-xs bg-sunken px-1 font-mono">/</code> 可以唤出命令面板。
              </>
            }
          />
        ) : (
          rows.map(({ message, collapsed, divider }) => (
            <div key={message.id}>
              {divider && (
                <div className="my-4 flex items-center gap-3">
                  <span className="h-px flex-1 bg-line" aria-hidden />
                  <span className="text-[11px] font-medium tracking-[0.04em] text-subtle">{divider}</span>
                  <span className="h-px flex-1 bg-line" aria-hidden />
                </div>
              )}
              <MessageBubble
                message={message}
                author={message.role === 'agent' ? agentOf(message.authorId) : undefined}
                agents={agents}
                collapsed={collapsed}
                onOpenAgent={(id) => openDrawer({ kind: 'agent', id })}
                onNavigate={setView}
              />
            </div>
          ))
        )}
      </div>

      <button
        type="button"
        aria-label="回到最新消息"
        onClick={() => scrollToBottom()}
        className={cn(
          'absolute right-6 bottom-4 flex size-8 items-center justify-center rounded-full',
          'border border-line bg-raise text-muted shadow-pop transition-all duration-200',
          'hover:border-line-strong hover:text-fg',
          showJump ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-1.5 opacity-0'
        )}
      >
        <ArrowDown size={15} />
      </button>
    </div>
  )
}
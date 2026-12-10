import { Fragment, type CSSProperties, type ReactNode } from 'react'
import type { Agent, Message, ViewKey } from '@shared/types'
import { Avatar } from '@/components/ui/Avatar'
import { Tag } from '@/components/ui/Tag'
import { ToolCallRow } from '@/components/chat/ToolCallRow'
import { CommandRow } from '@/components/chat/CommandRow'
import { VerificationCard } from '@/components/chat/VerificationCard'
import { formatClock } from '@/lib/format'
import { cn } from '@/lib/cn'

const MENTION_RE = /(@[^\s@，,。；;：:！!？?、]+)/g

/** 把正文里的 @成员 高亮出来，其余原样保留换行 */
function withMentions(text: string, agents: Agent[]): ReactNode[] {
  const names = new Map(agents.map((a) => [a.name, a]))
  return text.split(MENTION_RE).map((chunk, i) => {
    if (!chunk.startsWith('@')) return <Fragment key={i}>{chunk}</Fragment>
    const agent = names.get(chunk.slice(1))
    if (!agent) return <Fragment key={i}>{chunk}</Fragment>
    return (
      <span
        key={i}
        className="rounded-xs px-0.5 agent-soft agent-text font-medium"
        style={{ '--agent-color': `var(--agent-${agent.color})` } as CSSProperties}
      >
        {chunk}
      </span>
    )
  })
}

export interface MessageBubbleProps {
  message: Message
  /** 用户消息传 undefined，正文里用「我」代替 */
  author?: Agent
  agents: Agent[]
  /** 与上一条同人且间隔很近时省掉头像与名字 */
  collapsed?: boolean
  onOpenAgent: (id: string) => void
  onNavigate: (view: ViewKey) => void
}

export function MessageBubble({
  message,
  author,
  agents,
  collapsed,
  onOpenAgent,
  onNavigate
}: MessageBubbleProps) {
  if (message.role === 'command') {
    return message.command ? <CommandRow record={message.command} /> : null
  }

  if (message.role === 'system') {
    return (
      <div className="animate-rise flex flex-col items-center gap-1.5 py-1.5">
        <div className="flex max-w-[70%] items-center gap-2 text-center text-[11.5px] leading-relaxed text-subtle">
          <span className="h-px flex-1 bg-line" aria-hidden />
          <span className="shrink-0">{message.text}</span>
          <span className="h-px flex-1 bg-line" aria-hidden />
        </div>
        {message.actionHint && (
          <ActionHintButton
            label={message.actionHint.label}
            onClick={() => onNavigate(message.actionHint!.view)}
          />
        )}
      </div>
    )
  }

  const isUser = message.role === 'user'
  const colorVar = isUser
    ? 'var(--accent)'
    : `var(--agent-${author?.color ?? 'azure'})`

  return (
    <article className={cn('animate-rise group flex gap-3 px-1', collapsed ? 'mt-0.5' : 'mt-4')}>
      <div className="w-8 shrink-0 pt-0.5">
        {!collapsed &&
          (isUser ? (
            <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent-soft text-[13px] font-medium text-accent">
              我
            </span>
          ) : (
            author && <Avatar agent={author} size="md" highlight={author.isCaptain} />
          ))}
      </div>

      {/* 正文列限宽：1400px 的窗口里一行拉到底，中文根本没法读 */}
      <div className="min-w-0 max-w-[820px] flex-1">
        {!collapsed && (
          <header className="mb-0.5 flex items-baseline gap-2">
            {isUser ? (
              <span className="text-[13px] font-semibold text-accent">我</span>
            ) : (
              author && (
                <button
                  type="button"
                  onClick={() => onOpenAgent(author.id)}
                  className="text-[13px] font-semibold transition-opacity hover:opacity-70"
                  style={{ color: colorVar }}
                >
                  {author.name}
                </button>
              )
            )}
            {!isUser && author?.isCaptain && <Tag tone="neutral">队长</Tag>}
            {!isUser && author && !author.isCaptain && (
              <span className="text-[11.5px] text-subtle">{author.role.split(' · ')[0]}</span>
            )}
            <time className="font-mono text-[11px] text-subtle tabular-nums">
              {formatClock(message.createdAt)}
            </time>
            {message.state === 'error' && <Tag tone="danger">发送失败</Tag>}
          </header>
        )}

        <div className="prose-selectable text-[13.5px] leading-[1.7] whitespace-pre-wrap text-fg">
          {withMentions(message.text, agents)}
          {message.state === 'streaming' && (
            <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-blink bg-accent" />
          )}
        </div>

        {message.toolCalls && message.toolCalls.length > 0 && (
          <div className="mt-2 space-y-1">
            {message.toolCalls.map((call) => (
              <ToolCallRow key={call.id} call={call} />
            ))}
          </div>
        )}

        {message.verification && (
          <div className="mt-2">
            <VerificationCard verification={message.verification} />
          </div>
        )}

        {message.actionHint && (
          <div className="mt-2">
            <ActionHintButton
              label={message.actionHint.label}
              onClick={() => onNavigate(message.actionHint!.view)}
            />
          </div>
        )}
      </div>
    </article>
  )
}

function ActionHintButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm border border-line bg-raise px-2 py-1 text-[11.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-fg"
    >
      {label}
    </button>
  )
}
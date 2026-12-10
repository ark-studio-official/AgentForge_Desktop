import type { ReactNode } from 'react'

export interface ViewHeaderProps {
  title: string
  description?: ReactNode
  actions?: ReactNode
  /** 标题下的一行筛选/工具条 */
  toolbar?: ReactNode
}

/** 除群聊外的四个视图共用同一个头部结构，避免各视图各长一套 */
export function ViewHeader({ title, description, actions, toolbar }: ViewHeaderProps) {
  return (
    <header className="shrink-0 border-b border-line px-8 pt-5 pb-4">
      <div className="mx-auto flex w-full max-w-[880px] items-start gap-6">
        <div className="min-w-0 flex-1">
          <h1 className="text-[16px] font-semibold tracking-[-0.01em] text-fg">{title}</h1>
          {description && (
            <p className="mt-1 text-[12.5px] leading-relaxed text-subtle">{description}</p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div>}
      </div>
      {toolbar && <div className="mx-auto mt-3.5 w-full max-w-[880px]">{toolbar}</div>}
    </header>
  )
}

/** 视图正文的统一容器。左右留白放在宽度容器外面，保证和 ViewHeader 的文字左对齐 */
export function ViewBody({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-8 py-5">
      <div className="mx-auto w-full max-w-[880px]">{children}</div>
    </div>
  )
}
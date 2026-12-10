import { useEffect, useState, type ReactNode } from 'react'
import { useApp } from '@/store/useApp'
import { channelHealth } from '@/lib/selectors'
import { cn } from '@/lib/cn'
// 走 import 而不是字符串路径：Vite 才会把资源拷进产物并加上 hash
import logoWhite from '@/assets/logo-white.png'
import logoBlack from '@/assets/logo-black.png'

/* 自绘窗口控件：无边框窗口下样式必须自己拿住 */

function GlyphMinimize() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
      <path d="M1 5.5h9" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  )
}

function GlyphMaximize({ restored }: { restored: boolean }) {
  if (restored) {
    return (
      <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
        <path
          d="M3.4 3.4V2.2a.8.8 0 0 1 .8-.8h4.6a.8.8 0 0 1 .8.8v4.6a.8.8 0 0 1-.8.8H7.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <rect x="1.4" y="3.4" width="6.2" height="6.2" rx="0.8" fill="none" stroke="currentColor" strokeWidth="1.1" />
      </svg>
    )
  }
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
      <rect x="1.4" y="1.4" width="8.2" height="8.2" rx="1" fill="none" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  )
}

function GlyphClose() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden>
      <path d="M1.6 1.6 9.4 9.4M9.4 1.6 1.6 9.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  )
}

function WindowButton({
  label,
  onClick,
  danger,
  children
}: {
  label: string
  onClick: () => void
  danger?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        'no-drag flex h-full w-[44px] items-center justify-center text-muted transition-colors duration-150',
        danger ? 'hover:bg-danger hover:text-white' : 'hover:bg-line-strong/60 hover:text-fg'
      )}
    >
      {children}
    </button>
  )
}

export function TitleBar() {
  const agents = useApp((s) => s.agents)
  const setView = useApp((s) => s.setView)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.api) return
    let alive = true
    void window.api.window.isMaximized().then((v) => alive && setMaximized(v))
    return window.api.window.onMaximizeState((v) => alive && setMaximized(v))
  }, [])

  const health = channelHealth(agents)

  return (
    <header className="drag-region flex h-11 shrink-0 items-stretch border-b border-line bg-panel/80 backdrop-blur-sm">
      <div className="flex min-w-0 flex-1 items-center gap-3 px-4">
        {/* 工作室的 AR 标。按主题切明暗版：深底用白版，浅底用黑版 */}
        <img
          src={logoWhite}
          alt=""
          aria-hidden
          draggable={false}
          className="size-[18px] shrink-0 dark:hidden"
        />
        <img
          src={logoBlack}
          alt=""
          aria-hidden
          draggable={false}
          className="hidden size-[18px] shrink-0 dark:block"
        />

        <span className="flex items-baseline gap-[1px] text-[13px] font-semibold tracking-[-0.01em]">
          <span className="text-fg">Agent</span>
          <span className="text-muted">Forge</span>
        </span>
        <span className="size-[3px] rounded-full bg-accent" aria-hidden />

        {health.broken > 0 ? (
          <button
            type="button"
            onClick={() => setView('members')}
            className="no-drag flex items-center gap-1.5 rounded-xs px-1.5 py-0.5 text-[12px] text-muted transition-colors hover:bg-sunken hover:text-fg"
          >
            <span className="size-[6px] rounded-full bg-danger" aria-hidden />
            {health.total} 个通道，{health.broken} 个待处理
          </button>
        ) : (
          <span className="flex items-center gap-1.5 text-[12px] text-subtle">
            <span className="size-[6px] rounded-full bg-ok" aria-hidden />
            {health.total} 个通道全部在线
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-stretch">
        <WindowButton label="最小化" onClick={() => window.api?.window.minimize()}>
          <GlyphMinimize />
        </WindowButton>
        <WindowButton
          label={maximized ? '向下还原' : '最大化'}
          onClick={() => window.api?.window.toggleMaximize()}
        >
          <GlyphMaximize restored={maximized} />
        </WindowButton>
        <WindowButton label="关闭" danger onClick={() => window.api?.window.close()}>
          <GlyphClose />
        </WindowButton>
      </div>
    </header>
  )
}
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/cn'

interface TooltipProps {
  content: ReactNode
  children: ReactNode
  /** 默认出现在右侧，导航栏用这个；顶部栏可以传 top */
  side?: 'right' | 'bottom'
  /** 延迟出现，避免鼠标扫过就闪 */
  delay?: number
}

const GAP = 8

export function Tooltip({ content, children, side = 'right', delay = 260 }: TooltipProps) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const floatRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })

  useEffect(() => {
    if (!open) return
    const close = (): void => setOpen(false)
    window.addEventListener('mousedown', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('blur', close)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!open) return
    const a = anchorRef.current?.getBoundingClientRect()
    const f = floatRef.current?.getBoundingClientRect()
    if (!a || !f) return
    const next =
      side === 'right'
        ? { top: a.top + a.height / 2 - f.height / 2, left: a.right + GAP }
        : { top: a.bottom + GAP, left: a.left + a.width / 2 - f.width / 2 }
    // 贴边时收进视口，别被裁掉
    next.left = Math.min(Math.max(GAP, next.left), window.innerWidth - f.width - GAP)
    next.top = Math.min(Math.max(GAP, next.top), window.innerHeight - f.height - GAP)
    setPos(next)
  }, [open, side])

  const show = (): void => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), delay)
  }
  const hide = (): void => {
    if (timer.current) clearTimeout(timer.current)
    setOpen(false)
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  return (
    <>
      <span
        ref={anchorRef}
        className="inline-flex"
        onPointerEnter={show}
        onPointerLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <div
            ref={floatRef}
            role="tooltip"
            className={cn(
              'pointer-events-none fixed z-50 max-w-[260px] animate-fade',
              'rounded-sm border border-line bg-raise px-2 py-1 text-[12px] leading-snug text-muted',
              'shadow-pop'
            )}
            style={{ top: pos.top, left: pos.left }}
          >
            {content}
          </div>,
          document.body
        )}
    </>
  )
}
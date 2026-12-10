import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useApp } from '@/store/useApp'
import { AgentPanel } from '@/components/panels/AgentPanel'
import { ToolPanel } from '@/components/panels/ToolPanel'
import { MemoryPanel } from '@/components/panels/MemoryPanel'

const EASE = [0.22, 1, 0.36, 1] as const

function Panel({ kind, id }: { kind: 'agent' | 'tool' | 'memory'; id: string }) {
  if (kind === 'agent') return <AgentPanel id={id} />
  if (kind === 'tool') return <ToolPanel id={id} />
  return <MemoryPanel id={id} />
}

/**
 * 右侧详情抽屉：成员、工具、记忆共用这一个落点。
 * 三种详情都在这儿出现，避免各自再长一套弹层。
 */
export function DetailDrawer() {
  const drawer = useApp((s) => s.drawer)
  const closeDrawer = useApp((s) => s.closeDrawer)

  return (
    <AnimatePresence initial={false}>
      {drawer && (
        <motion.aside
          key={`${drawer.kind}-${drawer.id}`}
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 20 }}
          transition={{ duration: 0.22, ease: EASE }}
          className="flex w-[336px] shrink-0 flex-col border-l border-line bg-panel"
        >
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
            <span className="flex-1 truncate text-[12.5px] font-semibold tracking-[0.02em] text-muted uppercase">
              {drawer.kind === 'agent' ? '成员详情' : drawer.kind === 'tool' ? '工具详情' : '记忆详情'}
            </span>
            <button
              type="button"
              aria-label="关闭详情"
              onClick={closeDrawer}
              className="flex size-7 items-center justify-center rounded-sm text-subtle transition-colors hover:bg-sunken hover:text-fg"
            >
              <X size={14} />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <Panel kind={drawer.kind} id={drawer.id} />
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

/** 抽屉里的小节标题 */
export function DrawerSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3.5">
      <h4 className="mb-2 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase">{label}</h4>
      {children}
    </section>
  )
}

/** 抽屉里的只读键值行 */
export function DrawerStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <span className="shrink-0 text-[12px] text-subtle">{label}</span>
      <span className="min-w-0 truncate text-right text-[12px] text-muted">{value}</span>
    </div>
  )
}
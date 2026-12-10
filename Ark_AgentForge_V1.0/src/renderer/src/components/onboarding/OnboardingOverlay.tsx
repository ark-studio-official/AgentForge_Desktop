import { useEffect, useRef, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react'
import { ONBOARDING_STEP_META } from '@shared/onboarding'
import type { OnboardingStep } from '@shared/types'
import { useApp } from '@/store/useApp'
import { Button } from '@/components/ui/Button'
import { DoneStep, EndpointStep, MembersStep, WelcomeStep, WorkspaceStep } from './steps'

const EASE = [0.22, 1, 0.36, 1] as const

const STEP_ORDER: OnboardingStep[] = ['welcome', 'endpoint', 'workspace', 'members', 'done']

const STEP_COMPONENTS: Record<OnboardingStep, ComponentType> = {
  welcome: WelcomeStep,
  endpoint: EndpointStep,
  workspace: WorkspaceStep,
  members: MembersStep,
  done: DoneStep
}

/**
 * 启动引导。
 *
 * 照 DSH 的做法：阻塞式面板 + 把 #root 设成 inert，不许点外面关掉；
 * 但每一步都能主动跳，跳的时候问一句。进度落盘，中途关了下次接着走。
 * 每一步都收集一个真的会生效的偏好，没有凑数的页。
 */
export function OnboardingOverlay() {
  const visible = useApp((s) => s.onboardingVisible)
  const step = useApp((s) => s.onboarding.step)
  const setOnboardingStep = useApp((s) => s.setOnboardingStep)
  const completeOnboarding = useApp((s) => s.completeOnboarding)

  const headingRef = useRef<HTMLHeadingElement>(null)
  const [confirmSkip, setConfirmSkip] = useState(false)

  /* 引导期间锁住后面的界面，避免点到看不见还能用的东西 */
  useEffect(() => {
    const root = document.getElementById('root')
    if (!root) return
    const previous = root.inert
    root.inert = true
    return () => {
      root.inert = previous
    }
  }, [])

  /* 换步时把焦点挪到标题上，键盘用户不会丢位置 */
  useEffect(() => {
    headingRef.current?.focus()
  }, [step])

  /* Esc 不关，但打开跳过确认时 Esc 要能取消 */
  useEffect(() => {
    if (!confirmSkip) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setConfirmSkip(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmSkip])

  if (!visible) return null

  const meta = ONBOARDING_STEP_META[step]
  const index = STEP_ORDER.indexOf(step)
  const isLast = step === 'done'
  const StepBody = STEP_COMPONENTS[step]

  const forward = (): void => {
    if (isLast) {
      completeOnboarding('completed')
      return
    }
    setOnboardingStep(STEP_ORDER[index + 1])
  }

  const back = (): void => {
    if (index === 0) return
    setOnboardingStep(STEP_ORDER[index - 1])
  }

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="onboarding"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18, ease: EASE }}
        className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--scrim)] p-6"
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="onboarding-title"
          initial={{ opacity: 0, y: 12, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.24, ease: EASE }}
          className="relative flex max-h-[86vh] w-full max-w-[560px] flex-col overflow-hidden rounded-xl border border-line bg-bg shadow-pop"
        >
          {/* 步骤条 */}
          <div className="flex items-center gap-2 border-b border-line px-5 pt-4">
            {STEP_ORDER.map((s, i) => (
              <span key={s} aria-hidden className={stepBarClass(i === index, i < index)} />
            ))}
            <span className="ml-auto pb-1 text-[11px] text-subtle tabular-nums">
              {index + 1} / {STEP_ORDER.length}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-2">
            <h2
              id="onboarding-title"
              ref={headingRef}
              tabIndex={-1}
              className="text-[16px] font-semibold tracking-[-0.01em] text-fg outline-none"
            >
              {meta.title}
            </h2>
            {meta.hint && (
              <p className="mt-1 text-[12.5px] leading-relaxed text-subtle">{meta.hint}</p>
            )}

            <div className="mt-4">
              <StepBody />
            </div>
          </div>

          {/* 底部动作条 */}
          <div className="flex items-center gap-2 border-t border-line px-5 py-3">
            {!isLast ? (
              <button
                type="button"
                onClick={() => setConfirmSkip(true)}
                className="rounded-sm px-2 py-1 text-[12px] text-subtle transition-colors hover:bg-sunken hover:text-muted"
              >
                跳过引导
              </button>
            ) : (
              <span className="text-[11.5px] text-subtle">这些都还能在设置里改</span>
            )}

            <div className="ml-auto flex items-center gap-2">
              {index > 0 && (
                <Button size="sm" variant="ghost" onClick={back}>
                  <ArrowLeft size={12} />
                  上一步
                </Button>
              )}
              <Button size="sm" variant="primary" onClick={forward} autoFocus>
                {isLast ? (
                  <>
                    <Check size={12} />
                    开始用
                  </>
                ) : (
                  <>
                    下一步
                    <ArrowRight size={12} />
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* 跳过确认：说清楚跳过了什么，而不是直接关 */}
          {confirmSkip && (
            <div className="absolute inset-0 flex items-end justify-center bg-[var(--scrim)] p-5">
              <div className="animate-rise w-full rounded-lg border border-line bg-raise p-4 shadow-pop">
                <div className="text-[13.5px] font-semibold text-fg">现在跳过？</div>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">
                  跳过后引导不再打扰你，设置里随时能重看。没配 Key 的话消息发不出去，
                  其他功能不受影响。
                </p>
                <div className="mt-3 flex items-center justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConfirmSkip(false)}>
                    继续设置
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setConfirmSkip(false)
                      completeOnboarding('skipped')
                    }}
                  >
                    <X size={12} />
                    跳过
                  </Button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body
  )
}

function stepBarClass(active: boolean, done: boolean): string {
  return [
    'h-[3px] rounded-full transition-colors duration-200',
    active ? 'w-6 bg-accent' : done ? 'w-3 bg-accent/45' : 'w-3 bg-line-strong'
  ].join(' ')
}
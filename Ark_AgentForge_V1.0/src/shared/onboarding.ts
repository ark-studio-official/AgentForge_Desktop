import type { OnboardingProgress, OnboardingStep } from './types'

/**
 * 引导内容版本号。 materially 改动引导步骤或文案时 bump 它，
 * 老用户会重新走一遍——DSH 的 welcome notice 就是这么做的。
 */
export const ONBOARDING_CONTENT_VERSION = '2026-12-08.1'

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  'welcome',
  'endpoint',
  'workspace',
  'members',
  'done'
]

/** 步骤在面板上的文案。每一步都收一个真的会被应用的偏好，没有凑数的页。 */
export const ONBOARDING_STEP_META: Record<
  OnboardingStep,
  { index: number; title: string; hint: string }
> = {
  welcome: { index: 0, title: '先用起来', hint: '选个看着舒服的主题，之后随时能在设置里改。' },
  endpoint: {
    index: 1,
    title: '接上模型',
    hint: '填了 API Key 才能真的对话。跳过也行，只是消息发不出去，其余功能照常。'
  },
  workspace: { index: 2, title: '划定活动范围', hint: 'AI 只能在这个目录里读写，目录外一律拒绝。' },
  members: { index: 3, title: '确认队长', hint: '不 @ 任何人时由队长应答，选错随时能换。' },
  done: { index: 4, title: '好了', hint: '' }
}

export function createOnboardingProgress(): OnboardingProgress {
  return {
    version: 1,
    step: 'welcome',
    theme: null,
    endpointId: null,
    workspaceRoot: '',
    captainId: null,
    completion: null,
    contentVersion: ONBOARDING_CONTENT_VERSION
  }
}

/**
 * 什么时候该弹引导。
 * 完成过或主动跳过就不再打扰，除非引导内容版本变了。
 */
export function shouldShowOnboarding(progress: OnboardingProgress): boolean {
  if (progress.contentVersion !== ONBOARDING_CONTENT_VERSION) return true
  return progress.completion === null
}

/** 下一步。到 done 为止，done 由 complete 收尾。 */
export function nextStep(step: OnboardingStep): OnboardingStep {
  const i = ONBOARDING_STEPS.indexOf(step)
  return ONBOARDING_STEPS[Math.min(i + 1, ONBOARDING_STEPS.length - 1)]
}

/** 上一步，welcome 不能再往前 */
export function prevStep(step: OnboardingStep): OnboardingStep {
  const i = ONBOARDING_STEPS.indexOf(step)
  return ONBOARDING_STEPS[Math.max(i - 1, 0)]
}
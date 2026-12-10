import type { Agent, AppSettings, EndpointProfile } from '@shared/types'

/** 当前接入点是否具备出话条件：有 key 且选了模型 */
export function isModelReady(
  endpoints: EndpointProfile[],
  settings: Pick<AppSettings, 'endpointId' | 'defaultModel'>
): boolean {
  const ep = endpoints.find((e) => e.id === settings.endpointId)
  return Boolean(ep?.hasKey && settings.defaultModel)
}

export function captainOf(agents: Agent[]): Agent | undefined {
  return agents.find((a) => a.isCaptain && a.enabled) ?? agents.find((a) => a.enabled)
}

/** 下一条消息该谁答：显式指派 > 队长兜底 */
export function answererOf(agents: Agent[], answererId: string | null): Agent | undefined {
  if (answererId) {
    const explicit = agents.find((a) => a.id === answererId && a.enabled)
    if (explicit) return explicit
  }
  return captainOf(agents)
}

export function agentById(agents: Agent[], id: string): Agent | undefined {
  return agents.find((a) => a.id === id)
}

/** 通道健康度汇总，标题栏上那颗状态点用它 */
export function channelHealth(agents: Agent[]): { total: number; broken: number } {
  let total = 0
  let broken = 0
  for (const a of agents) {
    for (const c of a.channels) {
      total += 1
      if (c.status === 'error' || c.status === 'disconnected') broken += 1
    }
  }
  return { total, broken }
}
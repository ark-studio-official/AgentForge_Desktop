import { chatStream, type ChatMessage, type LlmToolSpec } from './llm'
import { findTool, toolSpecs, type ToolOutcome } from './tools'
import { decide, type GuardAction, type GuardDecision, type Verdict } from '../shared/sandbox'
import type { SandboxPolicy } from '../shared/types'

/** 运行时向界面要一次授权。渲染层拒绝就当拦下处理。 */
export type ApprovalRequester = (req: {
  tool: string
  args: Record<string, unknown>
  reason: string
}) => Promise<boolean>

export interface RunOptions {
  baseUrl: string
  apiKey?: string
  model: string
  /** 本次应答的成员 id，读写自身记忆的工具要用 */
  agentId: string
  /** system prompt，由调用方按人设 + 记忆拼好 */
  systemPrompt: string
  /** 本轮对话历史，不含 system */
  history: ChatMessage[]
  policy: SandboxPolicy
  /** 这个成员被授权用到的工具名 */
  allowedTools: string[]
  temperature?: number
  /** 最多连续跑多少轮工具。防止模型和工具互相踢皮球把 token 烧光 */
  maxToolRounds?: number
  signal?: AbortSignal
  requestApproval: ApprovalRequester
}

export type RunEvent =
  | { kind: 'delta'; text: string }
  | { kind: 'tool-start'; callId: string; name: string; argsLabel: string }
  | { kind: 'tool-end'; callId: string; ok: boolean; output: string; durationMs: number; denied?: string }
  | { kind: 'usage'; promptTokens: number; completionTokens: number }
  | { kind: 'done'; text: string; rounds: number }
  | { kind: 'error'; message: string }

const MAX_TOOL_ROUNDS = 8
const ARGS_PREVIEW = 120

const VERDICT_RANK: Record<Verdict, number> = { allowed: 0, 'needs-approval': 1, denied: 2 }

/** 一个工具可能声明多条受裁决操作，取其中最严的一条，findings 合并 */
function worstDecision(a: GuardDecision, b: GuardDecision): GuardDecision {
  const winner = VERDICT_RANK[a.verdict] >= VERDICT_RANK[b.verdict] ? a : b
  const seen = new Set(a.findings.map((f) => f.rule))
  return {
    verdict: winner.verdict,
    subject: winner.subject,
    findings: [...a.findings, ...b.findings.filter((f) => !seen.has(f.rule))]
  }
}

/** 把工具声明的动作列表裁决成一条结果；没有声明就返回 undefined */
function adjudicate(
  actions: GuardAction | GuardAction[] | undefined,
  policy: SandboxPolicy
): GuardDecision | undefined {
  if (!actions) return undefined
  const list = Array.isArray(actions) ? actions : [actions]
  let decision: GuardDecision | undefined
  for (const action of list) {
    const verdict = decide(action, policy)
    decision = decision ? worstDecision(decision, verdict) : verdict
  }
  return decision
}

function preview(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  if (!text) return ''
  return text.length > ARGS_PREVIEW ? `${text.slice(0, ARGS_PREVIEW)}…` : text
}

/** 把参数压成一行给人看的摘要，别在气泡里塞原始 JSON */
function argsLabel(name: string, args: Record<string, unknown>): string {
  if (name === 'run_command') return preview(args.command)
  if (name === 'fetch_url') return preview(args.url)
  if (args.path) return preview(args.path)
  const first = Object.values(args)[0]
  return first === undefined ? '' : preview(first)
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    // 模型偶尔吐半截 JSON，当空参数处理比抛异常好，工具自己会报缺参数
    return {}
  }
}

/**
 * 跑一轮完整的 Agent 回合：模型说话 → 要调工具 → 过沙箱 → 回结果 → 继续说，
 * 直到它不再要调工具，或者轮数用尽。
 */
export async function* runAgentTurn(opts: RunOptions): AsyncGenerator<RunEvent> {
  const maxRounds = opts.maxToolRounds ?? MAX_TOOL_ROUNDS
  const specs: LlmToolSpec[] = toolSpecs(opts.allowedTools)

  const messages: ChatMessage[] = [
    { role: 'system', content: opts.systemPrompt },
    ...opts.history
  ]

  let rounds = 0

  for (;;) {
    let text = ''
    /** 按 index 累积的分片，OpenAI 会把一次调用拆成很多片 */
    const pending = new Map<number, { id?: string; name?: string; args: string }>()
    let usage: { promptTokens: number; completionTokens: number } | undefined

    try {
      for await (const event of chatStream({
        baseUrl: opts.baseUrl,
        apiKey: opts.apiKey,
        model: opts.model,
        messages,
        tools: specs.length ? specs : undefined,
        temperature: opts.temperature,
        signal: opts.signal
      })) {
        if (event.kind === 'delta') {
          text += event.text
          yield { kind: 'delta', text: event.text }
        } else if (event.kind === 'tool-call') {
          const slot = pending.get(event.index) ?? { args: '' }
          if (event.id) slot.id = event.id
          if (event.name) slot.name = event.name
          slot.args += event.arguments
          pending.set(event.index, slot)
        } else if (event.kind === 'usage') {
          usage = { promptTokens: event.promptTokens, completionTokens: event.completionTokens }
        }
      }
    } catch (err) {
      yield { kind: 'error', message: err instanceof Error ? err.message : String(err) }
      return
    }

    if (usage) yield { kind: 'usage', ...usage }

    const calls = [...pending.values()].filter((c) => c.name)
    if (!calls.length) {
      yield { kind: 'done', text, rounds }
      return
    }

    if (rounds >= maxRounds) {
      yield {
        kind: 'error',
        message: `工具调用轮数用尽（上限 ${maxRounds} 轮），这一轮停在这里。已经说出的内容仍然有效。`
      }
      return
    }
    rounds++

    // 把这次assistant回合原样记进历史，工具结果要挂在他后面
    messages.push({
      role: 'assistant',
      content: text,
      toolCalls: calls.map((c, i) => ({
        id: c.id ?? `call_${rounds}_${i}`,
        name: c.name as string,
        arguments: c.args
      }))
    })

    for (const [i, call] of calls.entries()) {
      const callId = call.id ?? `call_${rounds}_${i}`
      const name = call.name as string
      const args = parseArgs(call.args)
      const tool = findTool(name)

      yield { kind: 'tool-start', callId, name, argsLabel: argsLabel(name, args) }
      const startedAt = Date.now()

      let outcome: ToolOutcome
      let denied: string | undefined

      if (!tool) {
        outcome = { ok: false, output: `没有叫 ${name} 的工具` }
      } else {
        // 裁决统一在这里做，工具自己不做任何安全判断
        const verdict = adjudicate(tool.guard?.(args), opts.policy)

        if (verdict && verdict.verdict === 'denied') {
          denied = verdict.findings.map((f) => f.detail).join('；')
          outcome = { ok: false, output: `沙箱拦下了这次调用：${denied}` }
        } else if (verdict && verdict.verdict === 'needs-approval') {
          const reason = verdict.findings.map((f) => f.detail).join('；') || '当前策略要求确认'
          const approved = await opts.requestApproval({ tool: name, args, reason })
          if (approved) {
            outcome = await tool.run(args, { policy: opts.policy, signal: opts.signal, agentId: opts.agentId })
          } else {
            outcome = { ok: false, output: '用户拒绝了这次调用，不要重试同一个动作。' }
          }
        } else {
          outcome = await tool.run(args, { policy: opts.policy, signal: opts.signal, agentId: opts.agentId })
        }
      }

      yield {
        kind: 'tool-end',
        callId,
        ok: outcome.ok,
        output: outcome.output,
        durationMs: Date.now() - startedAt,
        ...(denied ? { denied } : {})
      }

      messages.push({
        role: 'tool',
        toolCallId: callId,
        name,
        // 工具输出可能很长，截一刀再喂回去
        content: outcome.output.slice(0, 12000)
      })
    }
  }
}

/**
 * 多重验证用的裸答：只给一句从对话里抽出来的诉求，别的一概不给。
 * 这就是「不给上下文」的实现——不是提示词里写「请忽略前文」，是真的不传前文。
 */
export interface NakedAnswerOptions {
  baseUrl: string
  apiKey?: string
  model: string
  question: string
  temperature?: number
  signal?: AbortSignal
}

export async function nakedAnswer(opts: NakedAnswerOptions): Promise<string> {
  // 没有 system prompt，没有工具，没有历史。一条 user 消息进去。
  let text = ''
  for await (const event of chatStream({
    baseUrl: opts.baseUrl,
    apiKey: opts.apiKey,
    model: opts.model,
    temperature: opts.temperature ?? 0,
    signal: opts.signal,
    messages: [{ role: 'user', content: opts.question }]
  })) {
    if (event.kind === 'delta') text += event.text
  }
  return text
}
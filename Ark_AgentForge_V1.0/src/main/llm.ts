/**
 * OpenAI 兼容的对话客户端。主进程里跑，渲染层拿不到 key。
 *
 * 只做一件事：把 SSE 流拆成增量事件。工具调用的分片累积交给 Agent 运行时，
 * 这里不猜语义，收到什么原样吐什么。
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  /** assistant 消息发起的工具调用 */
  toolCalls?: Array<{ id: string; name: string; arguments: string }>
  /** role 为 tool 时指向哪次调用 */
  toolCallId?: string
  name?: string
}

export interface LlmToolSpec {
  name: string
  description: string
  /** JSON Schema */
  parameters: Record<string, unknown>
}

export interface ChatRequest {
  baseUrl: string
  apiKey?: string
  model: string
  messages: ChatMessage[]
  tools?: LlmToolSpec[]
  temperature?: number
  signal?: AbortSignal
}

export type StreamEvent =
  | { kind: 'delta'; text: string }
  /** 工具调用的分片。同一次调用的分片共用 index，参数要自己拼起来 */
  | { kind: 'tool-call'; index: number; id?: string; name?: string; arguments: string }
  | { kind: 'usage'; promptTokens: number; completionTokens: number }

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = 'LlmError'
  }
}

function ensureTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`
}

function toWireMessage(m: ChatMessage): Record<string, unknown> {
  const base: Record<string, unknown> = { role: m.role, content: m.content }
  if (m.name) base.name = m.name
  if (m.toolCallId) base.tool_call_id = m.toolCallId
  if (m.toolCalls?.length) {
    base.tool_calls = m.toolCalls.map((c) => ({
      id: c.id,
      type: 'function',
      function: { name: c.name, arguments: c.arguments }
    }))
  }
  return base
}

/** 发一次请求并把 SSE 流拆成事件。非 2xx 直接抛 LlmError，带上响应体片段方便排查。 */
export async function* chatStream(req: ChatRequest): AsyncGenerator<StreamEvent> {
  const endpoint = new URL('chat/completions', ensureTrailingSlash(req.baseUrl)).toString()

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: req.model,
      messages: req.messages.map(toWireMessage),
      stream: true,
      ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function', function: t })) } : {}),
      ...(req.temperature !== undefined ? { temperature: req.temperature } : {})
    }),
    signal: req.signal
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new LlmError(`模型返回 ${res.status} ${res.statusText}${body ? `：${body.slice(0, 300)}` : ''}`, res.status)
  }
  if (!res.body) throw new LlmError('模型没有返回响应体')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      // SSE 以空行分事件，一行一条 data:
      let sep: number
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const chunk = buffer.slice(0, sep)
        buffer = buffer.slice(sep + 2)

        for (const line of chunk.split('\n')) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const payload = trimmed.slice(5).trim()
          if (!payload || payload === '[DONE]') continue

          let parsed: unknown
          try {
            parsed = JSON.parse(payload)
          } catch {
            // 半截 JSON 或者代理塞的心跳，跳过比崩掉好
            continue
          }

          const events = parseChunk(parsed)
          for (const event of events) yield event
        }
      }
    }
  } finally {
    reader.cancel().catch(() => undefined)
  }
}

interface WireChunk {
  choices?: Array<{
    delta?: {
      content?: string | null
      tool_calls?: Array<{
        index?: number
        id?: string
        function?: { name?: string; arguments?: string }
      }>
    }
    finish_reason?: string | null
  }>
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

function parseChunk(raw: unknown): StreamEvent[] {
  const chunk = raw as WireChunk
  const events: StreamEvent[] = []

  if (chunk.usage) {
    events.push({
      kind: 'usage',
      promptTokens: chunk.usage.prompt_tokens ?? 0,
      completionTokens: chunk.usage.completion_tokens ?? 0
    })
  }

  const delta = chunk.choices?.[0]?.delta
  if (!delta) return events

  if (delta.content) events.push({ kind: 'delta', text: delta.content })

  // 同一个分片可能既有正文又有工具调用，也可能并行发起多个调用，一个都不能丢
  for (const call of delta.tool_calls ?? []) {
    events.push({
      kind: 'tool-call',
      index: call.index ?? 0,
      ...(call.id ? { id: call.id } : {}),
      ...(call.function?.name ? { name: call.function.name } : {}),
      arguments: call.function?.arguments ?? ''
    })
  }

  return events
}

/** 一次性请求，不要流。多重验证的裸答走这条。 */
export async function chatOnce(req: ChatRequest): Promise<string> {
  let text = ''
  for await (const event of chatStream(req)) {
    if (event.kind === 'delta') text += event.text
  }
  return text
}

/** 探测模型列表 */
export async function listModels(baseUrl: string, apiKey?: string): Promise<string[]> {
  const res = await fetch(new URL('models', ensureTrailingSlash(baseUrl)).toString(), {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(8000)
  })
  if (!res.ok) throw new LlmError(`探测模型返回 ${res.status} ${res.statusText}`, res.status)
  const body = (await res.json()) as { data?: Array<{ id?: string }> }
  return (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string').sort()
}
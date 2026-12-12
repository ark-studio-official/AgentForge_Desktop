import type { Agent, MemoryEntry, SandboxPolicy, ToolDescriptor } from '@shared/types'
import { findPreset } from '@shared/commands'

const POLICY_TEXT: Record<string, string> = {
  allow: '允许',
  ask: '每次询问',
  deny: '禁止'
}

/**
 * 拼 system prompt。
 *
 * 顺序是有讲究的：人设在前，记忆居中，边界在后。
 * 边界放最后是因为越靠后越不容易被前面的长文本冲掉。
 */
export function buildSystemPrompt(
  agent: Agent,
  memories: MemoryEntry[],
  policy: SandboxPolicy,
  tools: ToolDescriptor[],
  presetId: string
): string {
  const parts: string[] = []

  parts.push(agent.persona.trim() || `你是「${agent.name}」，${agent.role}。`)

  if (memories.length) {
    // 只带权重最高的几条，全塞进去等于没有重点
    const top = [...memories].sort((a, b) => b.weight - a.weight).slice(0, 12)
    parts.push(
      `你记住的事情（按重要度排）：\n${top.map((m) => `- ${m.content}`).join('\n')}`
    )
  }

  const preset = findPreset(presetId)
  // 授权里存的是工具名（read_file 这种），不是描述符 id，两边必须用同一个键
  const granted = tools.filter((t) => agent.tools.includes(t.name) && t.enabled).map((t) => t.name)

  parts.push(
    [
      '当前的安全边界：',
      `- 权限预设：${preset?.label ?? presetId}`,
      `- 工作区根目录：${policy.workspaceRoot || '未设置'}`,
      `- 出网：${POLICY_TEXT[policy.network] ?? policy.network}`,
      `- 工作区外写入：${POLICY_TEXT[policy.writeOutside] ?? policy.writeOutside}`,
      `- 起子进程：${POLICY_TEXT[policy.shell] ?? policy.shell}`,
      `- 破坏性命令拦截：${policy.blockDestructive ? '开' : '关'}`,
      `- 你能用的工具：${granted.length ? granted.join('、') : '没有'}`,
      '',
      '工具被沙箱拦下时，不要换个写法重试同一个动作，直接告诉用户被拦了以及为什么。'
    ].join('\n')
  )

  parts.push(
    [
      '说话方式：',
      '- 先给结论，理由和出处放后面。',
      '- 不确定的地方明确标出来，不要替别人编。',
      '- 需要用户确认的事情，直接问，不要自己拍板。'
    ].join('\n')
  )

  return parts.join('\n\n')
}

/**
 * 把会话历史压成模型能吃的消息数组。
 *
 * 群聊里多个成员共用一条流，所以每条都得标上说话人，
 * 否则模型分不清哪句是用户说的、哪句是别的成员说的。
 */
export function buildHistory(
  messages: Array<{ role: string; authorId: string; text: string }>,
  nameOf: (authorId: string) => string
): Array<{ role: 'user' | 'assistant'; content: string }> {
  return messages
    .filter((m) => m.role === 'user' || m.role === 'agent')
    .map((m) => {
      const speaker = nameOf(m.authorId)
      const content = `${speaker}：${m.text}`
      return { role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant', content }
    })
}
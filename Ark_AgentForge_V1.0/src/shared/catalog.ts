import type {
  Agent,
  ChannelKind,
  EndpointProfile,
  MemoryEntry,
  Message,
  ToolDescriptor,
  ToolGroup
} from './types'

/* ───────────────────────── 通道元数据 ───────────────────────── */

export const CHANNEL_META: Record<ChannelKind, { label: string; short: string }> = {
  inapp: { label: '应用内群聊', short: '应用内' },
  feishu: { label: '飞书 / Lark', short: '飞书' },
  qq: { label: 'QQ 机器人', short: 'QQ' },
  wechat: { label: '企业微信', short: '企微' },
  dingtalk: { label: '钉钉', short: '钉钉' },
  telegram: { label: 'Telegram', short: 'TG' },
  slack: { label: 'Slack', short: 'Slack' }
}

/* ───────────────────────── 工具目录 ───────────────────────── */

export const TOOL_GROUP_META: Record<ToolGroup, { label: string }> = {
  file: { label: '文件' },
  shell: { label: '命令' },
  web: { label: '网络' },
  data: { label: '数据' },
  agent: { label: '协作' },
  memory: { label: '记忆' }
}

export const TOOL_CATALOG: ToolDescriptor[] = [
  // 文件
  { id: 'fs.read', name: 'read_file', group: 'file', description: '读取工作区内文件的文本内容，支持行范围', risk: 'safe', enabled: true, calls: 0 },
  { id: 'fs.list', name: 'list_dir', group: 'file', description: '列出目录结构与文件大小', risk: 'safe', enabled: true, calls: 0 },
  { id: 'fs.search', name: 'search_files', group: 'file', description: '按正则或关键字在工作区内检索内容', risk: 'safe', enabled: true, calls: 0 },
  { id: 'fs.write', name: 'write_file', group: 'file', description: '新建或整体覆写文件，写入前做路径白名单校验', risk: 'guarded', enabled: true, calls: 0 },
  { id: 'fs.edit', name: 'edit_file', group: 'file', description: '按唯一字符串做定点替换，避免整文件重写', risk: 'guarded', enabled: true, calls: 0 },
  { id: 'fs.patch', name: 'apply_patch', group: 'file', description: '应用 unified diff，失败时整体回滚', risk: 'guarded', enabled: true, calls: 0 },

  // 命令
  { id: 'sh.exec', name: 'run_command', group: 'shell', description: '在工作区根目录下执行子进程命令', risk: 'dangerous', enabled: false, calls: 0 },
  { id: 'sh.kill', name: 'kill_process', group: 'shell', description: '终止由本应用派生的子进程', risk: 'dangerous', enabled: false, calls: 0 },

  // 网络
  { id: 'net.search', name: 'web_search', group: 'web', description: '联网检索并返回摘要与来源链接', risk: 'safe', enabled: true, calls: 0 },
  { id: 'net.fetch', name: 'fetch_url', group: 'web', description: '抓取单个 URL 的正文，限制域名与体积', risk: 'guarded', enabled: true, calls: 0 },
  { id: 'net.download', name: 'download_file', group: 'web', description: '下载文件到工作区的 downloads 目录', risk: 'guarded', enabled: true, calls: 0 },

  // 数据
  { id: 'db.query', name: 'sql_query', group: 'data', description: '对工作区内的 SQLite 库执行只读查询', risk: 'guarded', enabled: true, calls: 0 },
  { id: 'data.json', name: 'json_parse', group: 'data', description: '解析并校验 JSON / JSONL，返回结构摘要', risk: 'safe', enabled: true, calls: 0 },
  { id: 'data.csv', name: 'csv_read', group: 'data', description: '读取 CSV / TSV 并做列级统计', risk: 'safe', enabled: true, calls: 0 },

  // 协作
  { id: 'agent.handoff', name: 'handoff', group: 'agent', description: '把当前子任务转交给另一个 Agent 继续处理', risk: 'safe', enabled: true, calls: 0 },
  { id: 'agent.broadcast', name: 'broadcast', group: 'agent', description: '向群内其他 Agent 广播一条结论或求助', risk: 'guarded', enabled: true, calls: 0 },
  { id: 'agent.ask', name: 'ask_user', group: 'agent', description: '向用户提出一个需要确认的问题并等待回答', risk: 'safe', enabled: true, calls: 0 },

  // 记忆
  { id: 'mem.recall', name: 'recall_memory', group: 'memory', description: '按语义检索该 Agent 自己的长期记忆', risk: 'safe', enabled: true, calls: 0 },
  { id: 'mem.save', name: 'save_memory', group: 'memory', description: '写入一条结构化长期记忆', risk: 'safe', enabled: true, calls: 0 },
  { id: 'mem.compact', name: 'compact_context', group: 'memory', description: '压缩当前上下文并把要点固化为记忆条目', risk: 'guarded', enabled: true, calls: 0 }
]

/**
 * 已经真能跑的工具名。
 *
 * 授权界面只列这些——勾了一个没实现的名字，等于告诉用户「它能用」，
 * 而运行时根本找不到这个工具。没实现的留在目录里当规划，不进授权。
 */
export const IMPLEMENTED_TOOL_NAMES: readonly string[] = [
  'read_file',
  'list_dir',
  'search_files',
  'write_file',
  'edit_file',
  'run_command',
  'fetch_url'
]

/* ───────────────────────── 模型接入点 ───────────────────────── */

export const ENDPOINT_PROFILES: EndpointProfile[] = [
  { id: 'ep-lab', label: '测试环境 · 内网', baseUrl: 'http://192.168.50.211:8888/v1', hasKey: false },
  { id: 'ep-prod', label: '发布 / 内测', baseUrl: 'https://agnetforge.fzarkstudio.com.cn/v1', hasKey: false }
]

/* ───────────────────────── 种子数据 ───────────────────────── */

const HOUR = 3600_000
const now = Date.now()

export const SEED_AGENTS: Agent[] = [
  {
    id: 'ag-yantai',
    name: '砚台',
    role: '队长 · 分派与终审',
    persona: '群里的队长。负责把用户的问题拆给合适的成员，汇总各方结论后给出最终答复。不确定的部分要明确标注，不替成员编造。',
    color: 'azure',
    isCaptain: true,
    // 授权存工具名，和运行时执行的键保持一致
    tools: ['read_file', 'search_files', 'handoff', 'broadcast', 'ask_user', 'recall_memory', 'save_memory'],
    channels: [
      { id: 'ch-1', kind: 'inapp', label: '应用内群聊', status: 'connected', configured: true, lastActiveAt: now - 12 * 60_000 },
      { id: 'ch-2', kind: 'feishu', label: '飞书 · 产品共建群', status: 'connected', configured: true, lastActiveAt: now - 3 * HOUR }
    ],
    model: '',
    temperature: 0.4,
    enabled: true,
    memoryDigest: '用户偏好中文回复；结论必须给出来源；不喜欢长篇铺垫，先给答案再给理由。',
    turns: 148,
    createdAt: now - 30 * 24 * HOUR,
    lastActiveAt: now - 12 * 60_000
  },
  {
    id: 'ag-qinghe',
    name: '青禾',
    role: '研究员 · 检索与取证',
    persona: '负责查资料、读文档、找出处。给出的每条结论都要能指回原文位置，找不到就说找不到。',
    color: 'mint',
    isCaptain: false,
    tools: ['read_file', 'search_files', 'list_dir', 'web_search', 'fetch_url', 'json_parse', 'recall_memory', 'save_memory'],
    channels: [{ id: 'ch-3', kind: 'qq', label: 'QQ · 技术答疑 bot', status: 'connected', configured: true, lastActiveAt: now - 26 * HOUR }],
    model: '',
    temperature: 0.2,
    enabled: true,
    memoryDigest: '已知内网文档站在 192.168.50.211；用户提到「那份表格」时指的是 Q3 成本拆分表。',
    turns: 92,
    createdAt: now - 28 * 24 * HOUR,
    lastActiveAt: now - 26 * HOUR
  },
  {
    id: 'ag-xingzhou',
    name: '行舟',
    role: '工程师 · 实现与验证',
    persona: '负责写代码和跑验证。改文件前先看现状，改完必须自己跑一遍再说完成。',
    color: 'honey',
    isCaptain: false,
    tools: ['read_file', 'write_file', 'edit_file', 'apply_patch', 'run_command', 'csv_read', 'recall_memory', 'save_memory'],
    channels: [],
    model: '',
    temperature: 0.1,
    enabled: true,
    memoryDigest: '本机 Node 24 / npm 11；构建产物在 out/ 目录；用户要求改动后附验证输出。',
    turns: 210,
    createdAt: now - 28 * 24 * HOUR,
    lastActiveAt: now - 5 * HOUR
  },
  {
    id: 'ag-shiyi',
    name: '拾遗',
    role: '审校 · 挑错与核对',
    persona: '专门挑刺。拿到别人的结论先找反例，找不到反例才认可。语气直接，不客套。',
    color: 'blush',
    isCaptain: false,
    tools: ['read_file', 'search_files', 'fetch_url', 'json_parse', 'recall_memory'],
    channels: [{ id: 'ch-4', kind: 'feishu', label: '飞书 · 评审频道', status: 'disconnected', configured: true, error: '凭证已过期，请重新授权' }],
    model: '',
    temperature: 0.3,
    enabled: true,
    memoryDigest: '历史上被用户纠正过两次：不要把「可能」写成「一定」；引用数字必须带单位。',
    turns: 64,
    createdAt: now - 20 * 24 * HOUR,
    lastActiveAt: now - 2 * 24 * HOUR
  }
]

export const SEED_MEMORIES: MemoryEntry[] = [
  {
    id: 'mem-1',
    agentId: 'ag-yantai',
    content: '用户要求：回复先给结论，理由和出处放后面。避免超过三段铺垫。',
    weight: 0.92,
    tags: ['偏好', '输出格式'],
    source: 'memory-agent',
    createdAt: now - 6 * 24 * HOUR,
    hits: 34
  },
  {
    id: 'mem-2',
    agentId: 'ag-yantai',
    content: '「那份表格」在本项目语境下固定指 Q3 成本拆分表，不要再去确认。',
    weight: 0.74,
    tags: ['指代', '项目'],
    source: 'fallback',
    createdAt: now - 3 * 24 * HOUR,
    hits: 11
  },
  {
    id: 'mem-3',
    agentId: 'ag-qinghe',
    content: '内网文档站 http://192.168.50.211 需要登录态才能访问 /internal 路径，公开路径可直接抓取。',
    weight: 0.81,
    tags: ['环境', '网络'],
    source: 'memory-agent',
    createdAt: now - 9 * 24 * HOUR,
    hits: 22
  },
  {
    id: 'mem-4',
    agentId: 'ag-shiyi',
    content: '被纠正两次：不要把「可能」写成「一定」；引用数字必须带单位。',
    weight: 0.88,
    tags: ['纠正', '写作'],
    source: 'manual',
    createdAt: now - 12 * 24 * HOUR,
    hits: 41
  }
]

/* ───────────────────────── 种子会话 ───────────────────────── */

const MIN = 60_000

/**
 * 演示用会话：覆盖队长兜底应答、@ 指派、工具调用卡片、多重验证卡片四种形态。
 * 接上模型后这段只作为首次启动的示例，用户可随时 /new 清掉。
 */
export const SEED_MESSAGES: Message[] = [
  {
    id: 'msg-0',
    role: 'system',
    authorId: 'system',
    mentions: [],
    text: '拾遗 通过「飞书 · 评审频道」加入了群聊',
    createdAt: now - 96 * MIN,
    state: 'done',
    systemKind: 'joined'
  },
  {
    id: 'msg-1',
    role: 'user',
    authorId: 'me',
    mentions: [],
    text: 'Q3 成本拆分表里，哪个模块涨得最离谱？',
    createdAt: now - 94 * MIN,
    state: 'done'
  },
  {
    id: 'msg-2',
    role: 'agent',
    authorId: 'ag-yantai',
    mentions: ['ag-qinghe'],
    text: '@青禾 拉一下 Q3 拆分表，按环比涨幅排序，给我前三，注明口径。',
    createdAt: now - 93 * MIN,
    state: 'done',
    toolCalls: [
      {
        id: 'tc-1',
        name: 'handoff',
        argsLabel: '→ 青禾 · 子任务「取数与排序」',
        status: 'ok',
        verdict: 'allowed',
        durationMs: 42,
        resultPreview: '已转交，等待青禾回传'
      }
    ]
  },
  {
    id: 'msg-3',
    role: 'agent',
    authorId: 'ag-qinghe',
    mentions: [],
    text: '环比涨幅前三（7 月对 6 月）：\n1. 推理算力 +38.4%\n2. 向量检索 +21.7%\n3. 外网出口带宽 +9.2%\n\n原始表格在《Q3 成本拆分》第 2 节，表头单位是「万元」。',
    createdAt: now - 88 * MIN,
    state: 'done',
    toolCalls: [
      {
        id: 'tc-2',
        name: 'search_files',
        argsLabel: 'Q3 成本拆分 — 命中 3 处',
        status: 'ok',
        verdict: 'allowed',
        durationMs: 318,
        resultPreview: 'docs/finance/Q3-成本拆分.md:41'
      },
      {
        id: 'tc-3',
        name: 'csv_read',
        argsLabel: 'q3-breakdown.csv — 18 行 6 列',
        status: 'ok',
        verdict: 'allowed',
        durationMs: 96,
        resultPreview: '按「环比」列降序取前三'
      }
    ]
  },
  {
    id: 'msg-4',
    role: 'agent',
    authorId: 'ag-yantai',
    mentions: [],
    text: '结论：推理算力是这一季的主要增量，占新增成本的 61%。直接原因是 8 月起把两个长文本任务从批量档挪到了在线档。',
    createdAt: now - 84 * MIN,
    state: 'done',
    verification: {
      id: 'vf-1',
      extractedQuestion: '用户想知道 Q3 成本拆分表中环比涨幅最大的模块是哪一个。',
      cleanAnswer:
        '按表中「环比」列降序，涨幅最大的是「推理算力」，+38.4%。注意该列口径为 7 月对 6 月，单位万元。',
      agreement: 'agree',
      adopted: true,
      latencyMs: 2140,
      createdAt: now - 83 * MIN
    }
  },
  {
    id: 'msg-5',
    role: 'system',
    authorId: 'system',
    mentions: [],
    text: '上下文已达压缩阈值，记忆 Agent 已整理 4 条核心记忆并落盘',
    createdAt: now - 40 * MIN,
    state: 'done',
    systemKind: 'memory-saved'
  }
]
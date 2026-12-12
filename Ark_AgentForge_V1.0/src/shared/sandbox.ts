import type { PolicyLevel, SandboxPolicy } from './types'

/* ─────────────────────────── 裁决模型 ─────────────────────────── */

export type Verdict = 'allowed' | 'needs-approval' | 'denied'

/** 命中了一条规则。severity 决定它能不能被策略放宽。 */
export interface GuardFinding {
  /** 规则名，稳定字符串，方便日志和测试断言 */
  rule: string
  /** 给人看的一句话 */
  detail: string
  /**
   * info 只提示，guard 交给策略裁决，critical 是硬拦截——
   * 开了 blockDestructive 就没有任何策略能把它放开。
   */
  severity: 'info' | 'guard' | 'critical'
}

export interface GuardDecision {
  verdict: Verdict
  findings: GuardFinding[]
  /** 规范化之后的路径或命令，UI 展开时显示的就是它 */
  subject: string
}

/** 所有要过闸的动作。工具执行必须走这里，别自己判。 */
export type GuardAction =
  | { kind: 'fs.read'; path: string }
  | { kind: 'fs.write'; path: string }
  | { kind: 'shell'; command: string }
  | { kind: 'net.fetch'; url: string }
  | { kind: 'process.kill'; pid: number }

/* ─────────────────────────── 路径 ─────────────────────────── */

/** 无论工作区设成哪，这些位置都不给碰。是兜底，不是替代包含判定。 */
const ALWAYS_FORBIDDEN: RegExp[] = [
  /^c:\\windows(\\|$)/i,
  /^c:\\program files( \(x86\))?(\\|$)/i,
  /^c:\\programdata\\microsoft\\windows\\\\/i,
  /[\\/]\.ssh([\\/]|$)/i,
  /[\\/]\.aws([\\/]|$)/i,
  /[\\/]\.kube([\\/]|$)/i,
  /[\\/]\.gnupg([\\/]|$)/i,
  /[\\/]AppData[\\/]Local[\\/]Google[\\/]Chrome[\\/]User Data([\\/]|$)/i,
  /[\\/]AppData[\\/]Local[\\/]Microsoft[\\/]Edge[\\/]User Data([\\/]|$)/i
]

/** 家目录下的隐藏目录同样敏感，按名字兜一刀 */
const SENSITIVE_HOME_DIRS = ['.ssh', '.aws', '.kube', '.gnupg', '.azure', '.npmrc', '.git-credentials']

function isAbsolutePath(p: string): boolean {
  return /^([a-zA-Z]:[\\/]|\\\\)/.test(p) || p.startsWith('/')
}

/** 把 ~ 和环境变量展开成能比较的样子。展开不了就原样留着，后面按不可信处理。 */
function expandHome(p: string): string {
  const trimmed = p.trim()
  if (trimmed === '~' || trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const home =
      process.env.USERPROFILE ?? process.env.HOME ?? process.env.APPDATA ?? ''
    if (!home) return trimmed
    return home.replace(/[\\/]+$/, '') + trimmed.slice(1).replace(/^[\\/]/, '\\')
  }
  return trimmed.replace(/^%USERPROFILE%/i, process.env.USERPROFILE ?? '%USERPROFILE%')
}

export interface PathResolution {
  /** 规范化后的绝对路径；解析不出绝对路径时是原样字符串 */
  resolved: string
  /** 是否落在工作区内 */
  inside: boolean
  /** 是否绝对路径 */
  absolute: boolean
  /**
   * 真正的解析失败：空路径、没设工作区、UNC、跨盘。
   * 「只是在工作区外」不算 problem，那是正常结果，由 inside=false 表达。
   */
  problem?: string
}

/**
 * 判断一个路径落在不在工作区里。
 *
 * 故意做得偏保守：解析不出绝对路径、走 UNC、跨盘、`..` 逃逸，一律算在外面。
 * 宁可多问一次，不要放过去。
 */
export function resolvePath(target: string, workspaceRoot: string): PathResolution {
  const raw = expandHome(target)

  if (!raw) return { resolved: '', inside: false, absolute: false, problem: '路径是空的' }

  if (!isAbsolutePath(raw)) {
    if (!workspaceRoot) {
      return { resolved: raw, inside: false, absolute: false, problem: '相对路径但没有工作区根目录' }
    }
    return resolvePath(joinPath(workspaceRoot, raw), workspaceRoot)
  }

  // UNC 和网络路径一律算外面：工作区不该是网络共享
  if (raw.startsWith('\\\\')) {
    return { resolved: raw, inside: false, absolute: true, problem: 'UNC / 网络路径不在工作区里' }
  }

  const resolved = normalize(raw)
  const root = workspaceRoot ? normalize(workspaceRoot) : ''

  if (!root) {
    return { resolved, inside: false, absolute: true, problem: '还没设置工作区根目录' }
  }

  // 跨盘一定在外面
  if (driveOf(resolved) !== driveOf(root)) {
    return { resolved, inside: false, absolute: true, problem: `不在工作区所在的盘（${driveOf(root)}）上` }
  }

  const inside = isUnder(resolved, root)
  return { resolved, inside, absolute: true }
}

function joinPath(base: string, rest: string): string {
  const sep = base.includes('\\') || base.match(/^[a-zA-Z]:/) ? '\\' : '/'
  return `${base.replace(/[\\/]+$/, '')}${sep}${rest.replace(/^[\\/]+/, '')}`
}

function driveOf(p: string): string {
  const m = /^([a-zA-Z]):/.exec(p)
  return m ? m[1].toUpperCase() : ''
}

/**
 * 去掉 . 和 ..，但不动文件系统。
 * 盘符 / UNC 头是栈底，`..` 弹到栈底就停在那儿当标记，
 * 这样 `C:\proj\..\..\Windows` 会留下 `..`，isUnder 自然判成外面。
 */
function normalize(p: string): string {
  const isUnc = p.startsWith('\\\\')
  const parts = p.split(/[\\/]+/).filter((s) => s !== '' && s !== '.')
  const out: string[] = []

  for (const part of parts) {
    if (part === '..') {
      if (out.length <= 1) out.push('..')
      else out.pop()
      continue
    }
    out.push(part)
  }

  if (isUnc) return `\\\\${out.join('\\')}`

  const head = out[0] ?? ''
  const prefix = /^[a-zA-Z]:$/.test(head) ? `${head}\\` : ''
  return prefix + out.slice(prefix ? 1 : 0).join('\\')
}

/** Windows 路径比较不分大小写 */
function isUnder(candidate: string, root: string): boolean {
  const a = candidate.toLowerCase().replace(/[\\/]+$/, '')
  const b = root.toLowerCase().replace(/[\\/]+$/, '')
  if (a === b) return true
  return a.startsWith(b.endsWith('\\') ? b : `${b}\\`)
}

/* ─────────────────────────── 命令 ─────────────────────────── */

interface CommandRule {
  rule: string
  detail: string
  severity: 'guard' | 'critical'
  pattern: RegExp
}

/**
 * 破坏性命令的特征表。
 *
 * 这是**启发式**，不是保证：正则能拦住写得直白的，绕不过刻意伪装的
 * （变量拼接、base64、别名）。真正的边界是工作区包含判定 + 用户确认，
 * 这张表只是把明显的危险在第一道就摁住。
 */
const COMMAND_RULES: CommandRule[] = [
  { rule: 'recursive-force-delete-root', detail: '递归强删根目录或家目录', severity: 'critical', pattern: /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+(~|\/|\$HOME)(\s|$)/i },
  { rule: 'recursive-force-delete-broad', detail: '对宽泛目标递归强删', severity: 'critical', pattern: /\b(rm|Remove-Item|del|rd)\b[^|;&]*(\/s|\/q|-Recurse)[^|;&]*(-Force|\/f|\\?\*|\s\*\s)/i },
  { rule: 'disk-format', detail: '格式化或重建分区表', severity: 'critical', pattern: /\b(format(\.com)?|diskpart|mkfs|new-item\s+.*filesystem)\b/i },
  { rule: 'raw-device-write', detail: '直接写块设备', severity: 'critical', pattern: /\bdd\b[^|;&]*of=\/dev\/|\bCopy-Item\b[^|;&]*\\\\\.\\PHYSICALDRIVE/i },
  { rule: 'registry-write', detail: '改注册表', severity: 'critical', pattern: /\breg\s+(add|delete|import)\b|Set-ItemProperty\b.*HKLM/i },
  { rule: 'power-state', detail: '关机 / 重启 / 注销', severity: 'critical', pattern: /\b(shutdown|Restart-Computer|Stop-Computer|logoff)\b/i },
  { rule: 'kill-processes', detail: '批量杀进程', severity: 'critical', pattern: /\b(taskkill\s+\/(f|im)|Stop-Process\s+-(Name|Force))\b/i },
  { rule: 'permission-wide-open', detail: '把权限开到 777', severity: 'critical', pattern: /\b(chmod|icacls)\b[^|;&]*(777|FullyControl)/i },
  { rule: 'remote-pipe-to-shell', detail: '把远端脚本直接管道给 shell 执行', severity: 'critical', pattern: /\b(curl|wget|iwr|invoke-webrequest)\b[^|;&]*\|\s*(sudo\s+)?(sh|bash|pwsh|powershell|cmd)\b/i },
  { rule: 'credential-read', detail: '读凭据文件', severity: 'critical', pattern: /(\.ssh[\\/]|\.aws[\\/]|\.git-credentials|\/etc\/shadow|NTDS\.dit)/i },
  { rule: 'env-dump', detail: '导出全部环境变量（常用来带出密钥）', severity: 'guard', pattern: /\b(printenv|Get-ChildItem Env:|set\s*$)\b/i },
  { rule: 'force-push', detail: '强制推送，会覆盖远端历史', severity: 'guard', pattern: /\bgit\s+push\b[^|;&]*(--force|-f)\b/i },
  { rule: 'publish', detail: '对外发布产物', severity: 'guard', pattern: /\b(npm\s+publish|docker\s+push|twine\s+upload)\b/i },
  { rule: 'scheduled-persistence', detail: '写计划任务 / 启动项做持久化', severity: 'guard', pattern: /\b(schtasks|Register-ScheduledTask|crontab)\b/i }
]

export interface CommandScan {
  command: string
  findings: GuardFinding[]
}

/** 扫一遍命令行，把命中的规则列出来 */
export function scanCommand(command: string): CommandScan {
  const text = command.trim()
  const findings: GuardFinding[] = []

  for (const rule of COMMAND_RULES) {
    if (rule.pattern.test(text)) {
      findings.push({ rule: rule.rule, detail: rule.detail, severity: rule.severity })
    }
  }

  return { command: text, findings }
}

/* ─────────────────────────── 网络 ─────────────────────────── */

export interface UrlScan {
  url: string
  protocol: string
  host: string
  /** 是不是内网 / 回环地址。模型接入点常常就是内网，所以只提示不拦 */
  private: boolean
  findings: GuardFinding[]
}

const PRIVATE_HOST = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|::1$|172\.(1[6-9]|2\d|3[01])\.)/i

export function scanUrl(url: string): UrlScan {
  const text = url.trim()
  const findings: GuardFinding[] = []

  let protocol = ''
  let host = ''
  try {
    const parsed = new URL(text)
    protocol = parsed.protocol.replace(':', '')
    host = parsed.hostname
  } catch {
    return {
      url: text,
      protocol: '',
      host: '',
      private: false,
      findings: [{ rule: 'url-unparsable', detail: '这个地址解析不了', severity: 'guard' }]
    }
  }

  // 非 http(s) 一律拦：file:// 能读到本地文件，绕过整个工作区边界
  if (protocol !== 'http' && protocol !== 'https') {
    findings.push({
      rule: 'url-scheme',
      detail: `${protocol}:// 不是网页地址，可能直接读到本机文件`,
      severity: 'critical'
    })
    return { url: text, protocol, host, private: false, findings }
  }

  if (PRIVATE_HOST.test(host)) {
    findings.push({
      rule: 'url-private-host',
      detail: `${host} 是内网或回环地址`,
      severity: 'info'
    })
  }

  return { url: text, protocol, host, private: PRIVATE_HOST.test(host), findings }
}

/* ─────────────────────────── 裁决 ─────────────────────────── */

function levelToVerdict(level: PolicyLevel, onBlock: SandboxPolicy['onBlock']): Verdict {
  if (level === 'allow') return 'allowed'
  if (level === 'deny') return 'denied'
  return onBlock === 'reject' ? 'denied' : 'needs-approval'
}

const VERDICT_RANK: Record<Verdict, number> = { allowed: 0, 'needs-approval': 1, denied: 2 }

function worst(a: Verdict, b: Verdict): Verdict {
  return VERDICT_RANK[a] >= VERDICT_RANK[b] ? a : b
}

/**
 * 唯一的裁决入口。工具执行、文件读写、联网都必须走这里。
 *
 * 顺序是：先跑规则扫描，再套策略。critical 命中且开了破坏性拦截就是硬拒，
 * 任何策略都放不开——这条是故意不给「询问」选项的。
 */
export function decide(action: GuardAction, policy: SandboxPolicy): GuardDecision {
  switch (action.kind) {
    case 'fs.read':
    case 'fs.write': {
      const isWrite = action.kind === 'fs.write'
      const res = resolvePath(action.path, policy.workspaceRoot)
      const findings: GuardFinding[] = []

      if (res.problem) {
        findings.push({ rule: 'path-unresolved', detail: res.problem, severity: 'guard' })
      }

      // 这两类位置不管策略怎么设都不放行，所以单独挑出来
      const normalized = normalize(res.resolved)
      let hardStop = false

      for (const forbidden of ALWAYS_FORBIDDEN) {
        if (forbidden.test(normalized)) {
          findings.push({
            rule: 'path-always-forbidden',
            detail: '这个位置无论工作区设成哪都不放行',
            severity: 'critical'
          })
          hardStop = true
          break
        }
      }

      if (!hardStop && SENSITIVE_HOME_DIRS.some((d) => normalized.includes(`\\${d}\\`))) {
        findings.push({
          rule: 'path-sensitive-dir',
          detail: '家目录下的凭据类目录',
          severity: 'critical'
        })
        hardStop = true
      }

      if (hardStop) return { verdict: 'denied', findings, subject: res.resolved }

      if (!res.inside) {
        findings.push({
          rule: isWrite ? 'write-outside-workspace' : 'read-outside-workspace',
          detail: res.problem ?? (isWrite ? '要写到工作区外面' : '要读到工作区外面'),
          severity: 'guard'
        })
      }

      // 读工作区外没有对应的策略开关，一律问一句；写按 writeOutside 走
      const verdict: Verdict = !res.inside
        ? isWrite
          ? levelToVerdict(policy.writeOutside, policy.onBlock)
          : 'needs-approval'
        : 'allowed'

      return { verdict, findings, subject: res.resolved }
    }

    case 'shell': {
      const scan = scanCommand(action.command)
      const verdicts: Verdict[] = []

      for (const f of scan.findings) {
        if (f.severity === 'critical' && policy.blockDestructive) {
          verdicts.push('denied')
        } else if (f.severity === 'critical') {
          verdicts.push('needs-approval')
        }
      }

      // 没有危险特征，就按子进程策略走
      if (verdicts.length === 0) verdicts.push(levelToVerdict(policy.shell, policy.onBlock))

      return {
        verdict: verdicts.reduce(worst, 'allowed' as Verdict),
        findings: scan.findings,
        subject: scan.command
      }
    }

    case 'net.fetch': {
      const scan = scanUrl(action.url)
      const verdict = scan.findings.some((f) => f.severity === 'critical')
        ? 'denied'
        : levelToVerdict(policy.network, policy.onBlock)

      return { verdict, findings: scan.findings, subject: scan.url }
    }

    case 'process.kill': {
      // 杀进程归子进程策略管：能起进程的策略档才有资格谈杀进程。
      // 「只能杀本应用派生的进程」这条约束在工具侧的进程登记表里保证。
      const findings: GuardFinding[] = [
        { rule: 'process-kill', detail: `终止 PID ${action.pid} 的进程`, severity: 'info' }
      ]
      return {
        verdict: levelToVerdict(policy.shell, policy.onBlock),
        findings,
        subject: `pid:${action.pid}`
      }
    }
  }
}

/** 把裁决翻成一句人话，UI 直接显示 */
export function describeDecision(decision: GuardDecision): string {
  if (decision.findings.length === 0) return '没有命中任何规则'
  return decision.findings.map((f) => f.detail).join('；')
}
import { FolderOpen } from 'lucide-react'
import type { PolicyLevel, ThemeMode } from '@shared/types'
import { PERMISSION_PRESETS } from '@shared/commands'
import { useApp } from '@/store/useApp'
import { ViewBody, ViewHeader } from '@/components/shell/ViewHeader'
import { Button } from '@/components/ui/Button'
import { Card, FormRow } from '@/components/ui/FormRow'
import { Segmented } from '@/components/ui/Segmented'
import { Toggle } from '@/components/ui/Toggle'
import { Tag } from '@/components/ui/Tag'
import { CredentialEditor } from '@/components/settings/CredentialEditor'
import { NumberInput } from '@/components/settings/inputs'
import { cn } from '@/lib/cn'

const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' }
]

const POLICY_OPTIONS: Array<{ value: PolicyLevel; label: string }> = [
  { value: 'allow', label: '允许' },
  { value: 'ask', label: '每次询问' },
  { value: 'deny', label: '禁止' }
]

export function SettingsView() {
  const settings = useApp((s) => s.settings)
  const updateSettings = useApp((s) => s.updateSettings)
  const patchSandbox = useApp((s) => s.patchSandbox)
  const pickWorkspaceRoot = useApp((s) => s.pickWorkspaceRoot)
  const applyPermissionPreset = useApp((s) => s.applyPermissionPreset)

  return (
    <>
      <ViewHeader
        title="设置"
        description="接入点、模型、安全边界都在这里改，改完即时生效并落到本机配置。"
      />

      <ViewBody>
        <div className="space-y-4">
          {/* ── 外观 ── */}
          <Card title="外观" description="主题只换配色，不动布局。">
            <FormRow
              label="主题"
              hint="跟随系统时会跟着 Windows 的昼夜设置走。"
              control={
                <Segmented
                  value={settings.theme}
                  options={THEME_OPTIONS}
                  onChange={(theme) => updateSettings({ theme })}
                />
              }
            />
          </Card>

          {/* ── 模型接入：与启动引导共用同一个编辑器 ── */}
          <CredentialEditor />

          {/* ── 安全边界 ── */}
          <Card
            title="安全边界"
            description="工具调用一律先过这里。宁可多问一次，也不要让 AI 动到不该动的地方。"
          >
            <FormRow
              label="权限预设"
              hintBelow
              hint="一次改一整组开关。下面几项单独改过之后，预设就只是上一次点的位置，不再代表当前状态。"
              control={
                <div className="flex items-center gap-1.5">
                  {PERMISSION_PRESETS.map((preset) => {
                    const active = settings.permissionPreset === preset.id
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.description}
                        onClick={() => applyPermissionPreset(preset.id)}
                        className={cn(
                          'flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-[12.5px] font-medium transition-colors',
                          active
                            ? 'border-line-strong bg-sunken text-fg'
                            : 'border-line text-muted hover:border-line-strong hover:text-fg'
                        )}
                      >
                        {preset.label}
                        {preset.dangerous && <Tag tone="danger">放开</Tag>}
                      </button>
                    )
                  })}
                </div>
              }
            />

            <FormRow
              label="当前边界"
              hintBelow
              hint="这几条是无论策略怎么设都不放行的兜底。想实测某个路径或命令会怎么判，在群里输 /sandbox。"
              control={
                <div className="flex flex-wrap justify-end gap-1.5" style={{ maxWidth: 420 }}>
                  {!settings.sandbox.workspaceRoot && <Tag tone="warn">工作区未设置</Tag>}
                  {settings.sandbox.blockDestructive ? (
                    <Tag tone="ok" dot>
                      破坏性命令拦截中
                    </Tag>
                  ) : (
                    <Tag tone="danger" dot>
                      破坏性拦截已关
                    </Tag>
                  )}
                  <Tag tone="neutral">系统目录禁入</Tag>
                  <Tag tone="neutral">凭据目录禁入</Tag>
                </div>
              }
            />

            <FormRow
              label="工作区根目录"
              hint="AI 只能在这里面读写文件，目录外一律拒绝。"
              control={
                <>
                  <span className="max-w-[240px] truncate font-mono text-[11.5px] text-muted">
                    {settings.sandbox.workspaceRoot || '未设置'}
                  </span>
                  <Button size="sm" onClick={() => void pickWorkspaceRoot()}>
                    <FolderOpen size={12} />
                    选择
                  </Button>
                </>
              }
            />

            <FormRow
              label="拦截破坏性命令"
              hint="删除整目录、格式化、覆写系统文件这类操作直接拒掉，不给「问一下」的机会。"
              control={
                <Toggle
                  checked={settings.sandbox.blockDestructive}
                  onChange={(blockDestructive) => patchSandbox({ blockDestructive })}
                  label="拦截破坏性命令"
                />
              }
            />

            <FormRow
              label="出网访问"
              hint="联网检索、抓网页要不要放行。"
              control={
                <Segmented
                  size="sm"
                  value={settings.sandbox.network}
                  options={POLICY_OPTIONS}
                  onChange={(network) => patchSandbox({ network })}
                />
              }
            />

            <FormRow
              label="工作区外写入"
              hint="允许 AI 往工作区外面写文件吗。默认禁止。"
              control={
                <Segmented
                  size="sm"
                  value={settings.sandbox.writeOutside}
                  options={POLICY_OPTIONS}
                  onChange={(writeOutside) => patchSandbox({ writeOutside })}
                />
              }
            />

            <FormRow
              label="起子进程"
              hint="跑构建、跑测试都要经过这里。高危工具关掉时这一项不生效。"
              control={
                <Segmented
                  size="sm"
                  value={settings.sandbox.shell}
                  options={POLICY_OPTIONS}
                  onChange={(shell) => patchSandbox({ shell })}
                />
              }
            />

            <FormRow
              label="单次操作超时"
              hint="超过这个时长直接掐掉，避免一个死循环把机器占满。"
              control={
                <NumberInput
                  value={settings.sandbox.timeoutSec}
                  onChange={(timeoutSec) => patchSandbox({ timeoutSec })}
                  suffix="秒"
                  min={5}
                  max={3600}
                  step={5}
                />
              }
            />

            <FormRow
              label="命中拦截时"
              hint="拒绝还是转成一次确认，问完再决定做不做。"
              control={
                <Segmented
                  size="sm"
                  value={settings.sandbox.onBlock}
                  options={[
                    { value: 'reject', label: '直接拒绝' },
                    { value: 'ask-user', label: '转成确认' }
                  ]}
                  onChange={(onBlock) => patchSandbox({ onBlock })}
                />
              }
            />
          </Card>

          {/* ── 记忆与上下文 ── */}
          <Card
            title="记忆与上下文"
            description="记忆是每个人各存一份的，这里只管什么时候压缩、压缩前怎么保命。"
          >
            <FormRow
              label="压缩阈值"
              hint="上下文涨到这个量就先整理记忆再压缩，不等它撑爆。"
              control={
                <NumberInput
                  value={settings.compactThresholdTokens}
                  onChange={(compactThresholdTokens) => updateSettings({ compactThresholdTokens })}
                  suffix="tokens"
                  min={4000}
                  max={500000}
                  step={1000}
                />
              }
            />

            <FormRow
              label="记忆兜底直存"
              hint="记忆 Agent 没响应时，用算法把 session 要点直接写盘，宁可不精致也不能丢。"
              control={
                <Toggle
                  checked={settings.memoryFallbackEnabled}
                  onChange={(memoryFallbackEnabled) => updateSettings({ memoryFallbackEnabled })}
                  label="记忆兜底直存"
                />
              }
            />

            <FormRow
              label="不 @ 人时由队长应答"
              hint="关掉之后，未指派的消息就没有默认应答者了。"
              control={
                <Toggle
                  checked={settings.captainAnswersByDefault}
                  onChange={(captainAnswersByDefault) => updateSettings({ captainAnswersByDefault })}
                  label="不 @ 人时由队长应答"
                />
              }
            />
          </Card>

          {/* 引导只弹一次，关掉之后得有个地方能重看 */}
          <p className="px-1 text-[11.5px] leading-relaxed text-subtle">
            首次启动的引导只走一次。想重看一遍，
            <button
              type="button"
              onClick={() => useApp.getState().reopenOnboarding()}
              className="ml-0.5 text-accent underline underline-offset-2 hover:opacity-80"
            >
              点这里
            </button>
            。
          </p>
        </div>
      </ViewBody>
    </>
  )
}
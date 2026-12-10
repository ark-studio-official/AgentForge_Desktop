import { useEffect, useState } from 'react'
import { KeyRound, RefreshCw, Trash2 } from 'lucide-react'
import { useApp } from '@/store/useApp'
import { Button } from '@/components/ui/Button'
import { Card, FormRow } from '@/components/ui/FormRow'
import { Select } from '@/components/ui/Select'
import { TextInput } from './inputs'
import { cn } from '@/lib/cn'

export interface CredentialEditorProps {
  /** 放进引导弹窗时标题换成引导口径 */
  variant?: 'settings' | 'onboarding'
}

/**
 * 接入点 + API Key + 默认模型。
 *
 * 设置页和启动引导共用这一个组件——Key 只在一个地方输，
 * 引导里改完设置页立刻一致，不会出现两份表单各存一份的情况。
 */
export function CredentialEditor({ variant = 'settings' }: CredentialEditorProps) {
  const settings = useApp((s) => s.settings)
  const endpoints = useApp((s) => s.endpoints)
  const probe = useApp((s) => s.probe)
  const selectEndpoint = useApp((s) => s.selectEndpoint)
  const setEndpointKey = useApp((s) => s.setEndpointKey)
  const probeModels = useApp((s) => s.probeModels)
  const chooseModel = useApp((s) => s.chooseModel)

  const endpoint = endpoints.find((e) => e.id === settings.endpointId)
  const [keyDraft, setKeyDraft] = useState('')

  // 换接入点时丢掉没保存的草稿，免得把 key 存到别的接入点上
  useEffect(() => setKeyDraft(''), [settings.endpointId])

  const hasProbedModels = probe.status === 'ok' && probe.models.length > 0

  const body = (
    <>
      <FormRow
        label="接入点"
        hint={endpoint ? endpoint.baseUrl : '未选择'}
        control={
          <Select
            value={settings.endpointId}
            onChange={(e) => selectEndpoint(e.target.value)}
            aria-label="选择接入点"
          >
            {endpoints.map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.label}
              </option>
            ))}
          </Select>
        }
      />

      <FormRow
        label="API Key"
        hintBelow
        hint={
          endpoint?.hasKey
            ? '已配置。要换 key 直接填新的再保存，会覆盖旧的。'
            : '还没配置。没有 key 也能保存，但探测模型和对话都跑不起来。'
        }
        control={
          <>
            {endpoint?.hasKey && <span className="text-[11.5px] text-ok">已配置</span>}
            <TextInput
              value={keyDraft}
              onChange={setKeyDraft}
              type="password"
              mono
              placeholder={endpoint?.hasKey ? '填新的覆盖' : '粘贴 API Key'}
              className="w-[190px]"
            />
            <Button
              size="sm"
              variant={keyDraft.trim() ? 'primary' : 'subtle'}
              disabled={!keyDraft.trim()}
              onClick={() => {
                void setEndpointKey(settings.endpointId, keyDraft.trim())
                setKeyDraft('')
              }}
            >
              <KeyRound size={12} />
              保存
            </Button>
            {endpoint?.hasKey && (
              <Button
                size="sm"
                variant="ghost"
                aria-label="清除 API Key"
                onClick={() => void setEndpointKey(settings.endpointId, null)}
              >
                <Trash2 size={12} />
              </Button>
            )}
          </>
        }
      />

      <FormRow
        label="默认模型"
        hintBelow
        hint={
          probe.status === 'loading'
            ? '正在探测…'
            : probe.status === 'error'
              ? probe.error
              : hasProbedModels
                ? `探测到 ${probe.models.length} 个模型，可以直接选。`
                : '可以直接填模型 id，也可以点「探测模型」拉列表。'
        }
        control={
          <>
            {hasProbedModels ? (
              <Select
                value={settings.defaultModel}
                placeholder="选择模型"
                onChange={(e) => chooseModel(e.target.value)}
                aria-label="选择默认模型"
                className="w-[220px]"
              >
                {probe.models.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </Select>
            ) : (
              <TextInput
                value={settings.defaultModel}
                onChange={chooseModel}
                mono
                placeholder="模型 id"
                className="w-[220px]"
              />
            )}
            <Button
              size="sm"
              onClick={() => void probeModels()}
              disabled={probe.status === 'loading' || !endpoint?.hasKey}
              title={endpoint?.hasKey ? undefined : '先配置 API Key'}
            >
              <RefreshCw size={12} className={probe.status === 'loading' ? 'animate-spin' : undefined} />
              探测模型
            </Button>
          </>
        }
      />
    </>
  )

  if (variant === 'onboarding') {
    return (
      <div
        className={cn(
          'overflow-hidden rounded-lg border border-line bg-panel',
          '[&>*+*]:border-t [&>*+*]:border-line'
        )}
      >
        {body}
      </div>
    )
  }

  return (
    <Card
      title="模型接入"
      description="测试期走内网，发布期换正式域名。API Key 只存在本机主进程，界面不会回显。"
    >
      {body}
    </Card>
  )
}
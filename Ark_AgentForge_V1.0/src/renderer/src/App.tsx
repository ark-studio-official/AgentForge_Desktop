import { useEffect, type ComponentType } from 'react'
import { useApp } from '@/store/useApp'
import { applyTheme, onSystemThemeChange, resolveTheme } from '@/lib/theme'
import { TitleBar } from '@/components/shell/TitleBar'
import { Rail } from '@/components/shell/Rail'
import { DetailDrawer } from '@/components/panels/DetailDrawer'
import { OnboardingOverlay } from '@/components/onboarding/OnboardingOverlay'
import { ChatView } from '@/components/views/ChatView'
import { MembersView } from '@/components/views/MembersView'
import { MemoryView } from '@/components/views/MemoryView'
import { ToolsView } from '@/components/views/ToolsView'
import { SettingsView } from '@/components/views/SettingsView'
import type { ViewKey } from '@shared/types'

const VIEW_ORDER: ViewKey[] = ['chat', 'members', 'memory', 'tools', 'settings']

const VIEWS: Record<ViewKey, ComponentType> = {
  chat: ChatView,
  members: MembersView,
  memory: MemoryView,
  tools: ToolsView,
  settings: SettingsView
}

export function App() {
  const view = useApp((s) => s.view)
  const theme = useApp((s) => s.settings.theme)
  const hydrate = useApp((s) => s.hydrate)

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  // 跟随系统时，系统换肤要立刻跟上
  useEffect(() => {
    if (theme !== 'system') return
    return onSystemThemeChange((resolved) => applyTheme(resolved))
  }, [theme])

  // Alt+数字切视图，Esc 收抽屉。Alt 组合不会撞上输入法
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        // 按下 Alt 后 e.key 会随键盘布局变，e.code 才是稳的
        const digit = /^Digit([1-9])$/.exec(e.code)?.[1] ?? (/^[1-9]$/.test(e.key) ? e.key : null)
        const index = digit ? Number(digit) - 1 : -1
        if (index >= 0 && index < VIEW_ORDER.length) {
          e.preventDefault()
          useApp.getState().setView(VIEW_ORDER[index])
          return
        }
      }
      if (e.key === 'Escape' && useApp.getState().drawer) {
        useApp.getState().closeDrawer()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // 首屏先把主题落下去，避免闪一下默认深色
  useEffect(() => {
    applyTheme(resolveTheme(theme))
  }, [theme])

  const View = VIEWS[view]

  return (
    <div className="flex h-full flex-col overflow-hidden bg-bg">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Rail />
        <main className="flex min-w-0 flex-1 flex-col bg-bg">
          <View />
        </main>
        <DetailDrawer />
      </div>
      <OnboardingOverlay />
    </div>
  )
}
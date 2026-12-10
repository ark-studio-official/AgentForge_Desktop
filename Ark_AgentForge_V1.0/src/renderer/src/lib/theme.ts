import type { ResolvedTheme, ThemeMode } from '@shared/types'

const query = (): MediaQueryList => window.matchMedia('(prefers-color-scheme: dark)')

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'system') return query().matches ? 'dark' : 'light'
  return mode
}

/** 把主题落到 DOM，并同步窗口底色 */
export function applyTheme(resolved: ResolvedTheme): void {
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  root.style.colorScheme = resolved
  // 镜像一份给 theme-bootstrap.ts 用，保证下次冷启动不闪
  try {
    localStorage.setItem('agentforge.theme', resolved)
  } catch {
    /* 镜像失败不影响当前主题生效 */
  }
  if (typeof window !== 'undefined' && window.api) window.api.theme.setBackground(resolved)
}

/** 跟随系统时监听变化，返回取消订阅函数 */
export function onSystemThemeChange(cb: (resolved: ResolvedTheme) => void): () => void {
  const mql = query()
  const handler = (): void => cb(mql.matches ? 'dark' : 'light')
  mql.addEventListener('change', handler)
  return () => mql.removeEventListener('change', handler)
}
/**
 * 首屏防闪：在 React 起来之前把上次的主题贴到 <html> 上。
 * 主题真源在主进程的状态文件里，这里只是把解析结果镜像一份到 localStorage，
 * 供这一小段脚本同步读取。
 */
try {
  const stored = localStorage.getItem('agentforge.theme')
  const resolved = stored === 'light' || stored === 'dark' ? stored : 'dark'
  document.documentElement.classList.toggle('dark', resolved === 'dark')
  document.documentElement.style.colorScheme = resolved
} catch {
  // 隐私模式下 localStorage 可能不可用，退回默认深色
  document.documentElement.classList.add('dark')
}

export {}
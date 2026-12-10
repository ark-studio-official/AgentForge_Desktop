let seq = 0

/** 本地 id，够 UI 用即可；接上后端后由服务端 id 覆盖 */
export function uid(prefix = 'id'): string {
  seq += 1
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
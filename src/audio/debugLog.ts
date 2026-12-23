/**
 * Lightweight audio-pipeline debug log.
 *
 * Off by default (zero cost in production). Enable with either:
 *   - URL query:  http://localhost:1420/?debug
 *   - console:    localStorage.setItem('guitarx.debug', '1') then reload
 *
 * In the browser console use `window.guitarxLog.dump()` / `.get()` / `.clear()`.
 */

const ENABLED = (() => {
  try {
    if (new URLSearchParams(window.location.search).has('debug')) return true
    return window.localStorage.getItem('guitarx.debug') === '1'
  } catch {
    return false
  }
})()

export interface LogEntry {
  /** ms since page load (performance.now) */
  t: number
  scope: string
  msg: string
  data?: unknown
}

const MAX_ENTRIES = 500
const history: LogEntry[] = []

export function isAudioDebug(): boolean {
  return ENABLED
}

export function audioLog(scope: string, msg: string, data?: unknown): void {
  if (!ENABLED) return
  const entry: LogEntry = { t: Math.round(performance.now()), scope, msg, data }
  history.push(entry)
  if (history.length > MAX_ENTRIES) history.shift()
  if (data !== undefined) console.debug(`[${entry.t}ms ${scope}] ${msg}`, data)
  else console.debug(`[${entry.t}ms ${scope}] ${msg}`)
}

export function getAudioLog(): readonly LogEntry[] {
  return history
}

export function clearAudioLog(): void {
  history.length = 0
}

export function dumpAudioLog(): void {
  if (!ENABLED) {
    console.info('音频日志未开启：加 ?debug 或 localStorage.setItem("guitarx.debug","1") 后刷新')
    return
  }
  console.table(history.map((e) => ({ t: e.t, scope: e.scope, msg: e.msg, data: e.data })))
}

// 方便在控制台直接调：guitarxLog.dump() / guitarxLog.get() / guitarxLog.clear()
declare global {
  interface Window {
    guitarxLog?: { get: typeof getAudioLog; dump: typeof dumpAudioLog; clear: typeof clearAudioLog }
  }
}

if (ENABLED) {
  window.guitarxLog = { get: getAudioLog, dump: dumpAudioLog, clear: clearAudioLog }
}

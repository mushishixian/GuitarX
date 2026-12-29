import type { EvalReport } from '@/beginner/evaluation'
import type { SpiderPatternId } from '@/beginner/lessons'
import type { SpiderRunRecord, StringScopeId } from '@/spider/diagnostics'

const HISTORY_KEY = 'guitarx.spider.history.v1'
const PREFS_KEY = 'guitarx.spider.prefs.v1'
const REPORTS_KEY = 'guitarx.spider.reports.v1'
const MAX_HISTORY = 120
const MAX_REPORTS = 30

export interface SpiderPrefs {
  pattern: SpiderPatternId
  startFret: number
  subdivision: 'quarter' | 'eighth'
  bpm: number
  stringScope: StringScopeId
  dailyGoal: number
  fullNeck: boolean
  guideExpanded: boolean
  guideDefaultV2?: boolean
}

export const DEFAULT_SPIDER_PREFS: SpiderPrefs = {
  pattern: '1234-up',
  startFret: 5,
  subdivision: 'quarter',
  bpm: 72,
  stringScope: 'all',
  dailyGoal: 3,
  fullNeck: false,
  guideExpanded: true,
  guideDefaultV2: true,
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore quota errors
  }
}

export function loadSpiderHistory(): SpiderRunRecord[] {
  const v = readJson<unknown>(HISTORY_KEY, [])
  return Array.isArray(v) ? (v as SpiderRunRecord[]) : []
}

export function appendSpiderRun(record: SpiderRunRecord): SpiderRunRecord[] {
  const prev = loadSpiderHistory()
  const next = [...prev, record].slice(-MAX_HISTORY)
  writeJson(HISTORY_KEY, next)
  return next
}

export function clearSpiderHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY)
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(REPORTS_KEY)
  } catch {
    // ignore
  }
}

function readReports(): Record<string, EvalReport> {
  const v = readJson<unknown>(REPORTS_KEY, {})
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return {}
  return v as Record<string, EvalReport>
}

function pruneReports(
  reports: Record<string, EvalReport>,
  activeIds: string[] | undefined,
  limit: number,
): Record<string, EvalReport> {
  const keys = Object.keys(reports)
  if (keys.length <= limit && !activeIds) return reports
  let keepOrder: string[]
  if (activeIds && activeIds.length > 0) {
    const keep = new Set(activeIds.slice(-limit))
    keepOrder = activeIds.filter((id) => keep.has(id) && reports[id] !== undefined)
    // Preserve any reports not listed in activeIds only if under the limit.
    const extra = keys.filter((k) => !keepOrder.includes(k))
    if (keepOrder.length < limit) {
      keepOrder = [...keepOrder, ...extra.slice(-(limit - keepOrder.length))]
    }
  } else {
    keepOrder = keys.slice(-limit)
  }
  const next: Record<string, EvalReport> = {}
  for (const id of keepOrder) {
    if (reports[id] !== undefined) next[id] = reports[id]
  }
  return next
}

export function saveSpiderReport(
  runId: string,
  report: EvalReport,
  activeIds?: string[],
): void {
  try {
    const order = activeIds && !activeIds.includes(runId) ? [...activeIds, runId] : activeIds
    const reports = pruneReports({ ...readReports(), [runId]: report }, order, MAX_REPORTS)
    try {
      localStorage.setItem(REPORTS_KEY, JSON.stringify(reports))
    } catch {
      // Quota: keep only the most recent 10 and retry once.
      try {
        const trimmed = pruneReports(reports, order, 10)
        localStorage.setItem(REPORTS_KEY, JSON.stringify(trimmed))
      } catch {
        // ignore quota errors
      }
    }
  } catch {
    // ignore
  }
}

export function loadSpiderReport(runId: string): EvalReport | null {
  try {
    const report = readReports()[runId]
    return report && typeof report === 'object' ? report : null
  } catch {
    return null
  }
}

export function loadSpiderReportIds(): string[] {
  try {
    return Object.keys(readReports())
  } catch {
    return []
  }
}

export function loadLatestSpiderReport(
  history: SpiderRunRecord[],
): { report: EvalReport; record: SpiderRunRecord } | null {
  try {
    for (let i = history.length - 1; i >= 0; i--) {
      const record = history[i]
      const report = loadSpiderReport(record.id)
      if (report) return { report, record }
    }
    return null
  } catch {
    return null
  }
}

export function loadSpiderPrefs(): SpiderPrefs {
  const raw = readJson<Partial<SpiderPrefs>>(PREFS_KEY, {})
  const migratedGuide =
    raw.guideDefaultV2 === true && typeof raw.guideExpanded === 'boolean'
      ? raw.guideExpanded
      : DEFAULT_SPIDER_PREFS.guideExpanded
  return {
    pattern: raw.pattern ?? DEFAULT_SPIDER_PREFS.pattern,
    startFret: typeof raw.startFret === 'number' && raw.startFret >= 1 && raw.startFret <= 12 ? raw.startFret : DEFAULT_SPIDER_PREFS.startFret,
    subdivision: raw.subdivision === 'eighth' ? 'eighth' : 'quarter',
    bpm: typeof raw.bpm === 'number' && raw.bpm >= 40 && raw.bpm <= 160 ? raw.bpm : DEFAULT_SPIDER_PREFS.bpm,
    stringScope: raw.stringScope && raw.stringScope !== 'custom' ? raw.stringScope : 'all',
    dailyGoal: typeof raw.dailyGoal === 'number' && raw.dailyGoal >= 1 && raw.dailyGoal <= 10 ? raw.dailyGoal : DEFAULT_SPIDER_PREFS.dailyGoal,
    fullNeck: raw.fullNeck === true,
    guideExpanded: migratedGuide,
    guideDefaultV2: true,
  }
}

export function saveSpiderPrefs(prefs: Partial<SpiderPrefs>): SpiderPrefs {
  const merged = { ...loadSpiderPrefs(), ...prefs, guideDefaultV2: true }
  writeJson(PREFS_KEY, merged)
  return merged
}

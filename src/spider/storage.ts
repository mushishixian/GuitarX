import type { SpiderPatternId } from '@/beginner/lessons'
import type { SpiderRunRecord, StringScopeId } from '@/spider/diagnostics'

const HISTORY_KEY = 'guitarx.spider.history.v1'
const PREFS_KEY = 'guitarx.spider.prefs.v1'
const MAX_HISTORY = 120

export interface SpiderPrefs {
  pattern: SpiderPatternId
  startFret: number
  subdivision: 'quarter' | 'eighth'
  bpm: number
  stringScope: StringScopeId
  dailyGoal: number
  fullNeck: boolean
  guideExpanded: boolean
}

export const DEFAULT_SPIDER_PREFS: SpiderPrefs = {
  pattern: '1234-up',
  startFret: 5,
  subdivision: 'quarter',
  bpm: 72,
  stringScope: 'all',
  dailyGoal: 3,
  fullNeck: false,
  guideExpanded: false,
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
}

export function loadSpiderPrefs(): SpiderPrefs {
  const raw = readJson<Partial<SpiderPrefs>>(PREFS_KEY, {})
  return {
    pattern: raw.pattern ?? DEFAULT_SPIDER_PREFS.pattern,
    startFret: typeof raw.startFret === 'number' && raw.startFret >= 1 && raw.startFret <= 12 ? raw.startFret : DEFAULT_SPIDER_PREFS.startFret,
    subdivision: raw.subdivision === 'eighth' ? 'eighth' : 'quarter',
    bpm: typeof raw.bpm === 'number' && raw.bpm >= 40 && raw.bpm <= 160 ? raw.bpm : DEFAULT_SPIDER_PREFS.bpm,
    stringScope: raw.stringScope && raw.stringScope !== 'custom' ? raw.stringScope : 'all',
    dailyGoal: typeof raw.dailyGoal === 'number' && raw.dailyGoal >= 1 && raw.dailyGoal <= 10 ? raw.dailyGoal : DEFAULT_SPIDER_PREFS.dailyGoal,
    fullNeck: raw.fullNeck === true,
    guideExpanded: typeof raw.guideExpanded === 'boolean' ? raw.guideExpanded : DEFAULT_SPIDER_PREFS.guideExpanded,
  }
}

export function saveSpiderPrefs(prefs: Partial<SpiderPrefs>): SpiderPrefs {
  const merged = { ...loadSpiderPrefs(), ...prefs }
  writeJson(PREFS_KEY, merged)
  return merged
}

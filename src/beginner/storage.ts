import type { InputChannelMode } from '@/audio/input'
import type { EvalKind } from '@/beginner/lessons'
import type { EvalReport } from '@/beginner/evaluation'

const COMPLETED_KEY = 'guitarx.beginner.completed'
const BPM_KEY = 'guitarx.beginner.bpm'
const DEVICE_KEY = 'guitarx.inputDeviceId'
const CHANNEL_KEY = 'guitarx.inputChannelMode'
const GATE_KEY = 'guitarx.inputNoiseFloor'
const GAIN_KEY = 'guitarx.inputGain'
const LATENCY_KEY = 'guitarx.inputLatencyMs'
const EVAL_HISTORY_KEY = 'guitarx.beginner.evalHistory'
const SWITCH_BEST_KEY = 'guitarx.beginner.switchBest'
const LAST_LESSON_KEY = 'guitarx.beginner.lastLessonId'

export interface EvalHistoryItem {
  key: string // e.g. 'spider:1234-up:quarter' or 'f532132:C-G-Am-Em'
  kind: EvalKind
  score: number
  grade: EvalReport['grade']
  bpm: number
  actualBpm: number | null
  evaluatedAt: number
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
    // ignore storage quota errors
  }
}

export function loadCompleted(): string[] {
  const v = readJson<unknown>(COMPLETED_KEY, [])
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

export function saveCompleted(ids: string[]): void {
  writeJson(COMPLETED_KEY, ids)
}

export function loadBpmMap(): Record<string, number> {
  const v = readJson<unknown>(BPM_KEY, {})
  return v && typeof v === 'object' ? (v as Record<string, number>) : {}
}

export function saveBpmMap(map: Record<string, number>): void {
  writeJson(BPM_KEY, map)
}

export function loadSwitchBest(): Record<string, number> {
  const v = readJson<unknown>(SWITCH_BEST_KEY, {})
  return v && typeof v === 'object' ? (v as Record<string, number>) : {}
}

export function saveSwitchBest(map: Record<string, number>): void {
  writeJson(SWITCH_BEST_KEY, map)
}

export function loadLastLessonId(): string | null {
  try {
    return localStorage.getItem(LAST_LESSON_KEY)
  } catch {
    return null
  }
}

export function saveLastLessonId(id: string): void {
  try {
    localStorage.setItem(LAST_LESSON_KEY, id)
  } catch {
    // ignore
  }
}

export function loadAudioPrefs(): {
  deviceId: string
  channelMode: InputChannelMode
  noiseFloor: number
  gain: number
  latencyOffsetMs: number
} {
  try {
    const deviceId = localStorage.getItem(DEVICE_KEY) ?? ''
    const ch = localStorage.getItem(CHANNEL_KEY)
    const channelMode: InputChannelMode = ch === 'left' || ch === 'right' || ch === 'mix' ? ch : 'mix'
    const nf = Number(localStorage.getItem(GATE_KEY))
    const noiseFloor = Number.isFinite(nf) && nf >= 0.001 && nf <= 0.2 ? nf : 0.008
    const g = Number(localStorage.getItem(GAIN_KEY))
    const gain = Number.isFinite(g) && g >= 0.2 && g <= 6 ? g : 1
    const lat = Number(localStorage.getItem(LATENCY_KEY))
    const latencyOffsetMs = Number.isFinite(lat) && lat >= -150 && lat <= 250 ? Math.round(lat) : 0
    return { deviceId, channelMode, noiseFloor, gain, latencyOffsetMs }
  } catch {
    return { deviceId: '', channelMode: 'mix', noiseFloor: 0.008, gain: 1, latencyOffsetMs: 0 }
  }
}

export function saveAudioPref(
  key: 'device' | 'channel' | 'gate' | 'gain' | 'latency',
  value: string | number,
): void {
  try {
    const map = {
      device: DEVICE_KEY,
      channel: CHANNEL_KEY,
      gate: GATE_KEY,
      gain: GAIN_KEY,
      latency: LATENCY_KEY,
    }
    localStorage.setItem(map[key], String(value))
  } catch {
    // ignore
  }
}

export function loadEvalHistory(): EvalHistoryItem[] {
  const v = readJson<unknown>(EVAL_HISTORY_KEY, [])
  return Array.isArray(v) ? (v as EvalHistoryItem[]) : []
}

export function appendEvalHistory(item: EvalHistoryItem): EvalHistoryItem[] {
  const prev = loadEvalHistory()
  const next = [...prev, item].slice(-60)
  writeJson(EVAL_HISTORY_KEY, next)
  return next
}

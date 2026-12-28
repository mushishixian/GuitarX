import type { InputChannelMode, MonitorToneMode } from '@/audio/input'
import type { EvalKind } from '@/beginner/lessons'
import type { EvalReport } from '@/beginner/evaluation'

export { formatMissingDefaultMicError } from '@/audio/input'

const COMPLETED_KEY = 'guitarx.beginner.completed'
const BPM_KEY = 'guitarx.beginner.bpm'
const DEVICE_KEY = 'guitarx.inputDeviceId'
export const DEFAULT_DEVICE_KEY = 'guitarx.defaultInputDeviceId'
export const DEFAULT_DEVICE_LABEL_KEY = 'guitarx.defaultInputDeviceLabel'
const OUTPUT_DEVICE_KEY = 'guitarx.outputDeviceId'
const CHANNEL_KEY = 'guitarx.inputChannelMode'
const GATE_KEY = 'guitarx.inputNoiseFloor'
const GAIN_KEY = 'guitarx.inputGain'
const LATENCY_KEY = 'guitarx.inputLatencyMs'
const MONITOR_ON_KEY = 'guitarx.monitorEnabled'
const MONITOR_VOL_KEY = 'guitarx.monitorVolume'
const MONITOR_TONE_KEY = 'guitarx.monitorTone'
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
  defaultDeviceId: string
  defaultDeviceLabel: string
  outputDeviceId: string
  channelMode: InputChannelMode
  noiseFloor: number
  gain: number
  latencyOffsetMs: number
  monitorEnabled: boolean
  monitorVolume: number
  monitorTone: MonitorToneMode
} {
  try {
    const deviceId = localStorage.getItem(DEVICE_KEY) ?? ''
    const defaultDeviceId = localStorage.getItem(DEFAULT_DEVICE_KEY) ?? ''
    const defaultDeviceLabel = localStorage.getItem(DEFAULT_DEVICE_LABEL_KEY) ?? ''
    const outputDeviceId = localStorage.getItem(OUTPUT_DEVICE_KEY) ?? ''
    const ch = localStorage.getItem(CHANNEL_KEY)
    const channelMode: InputChannelMode = ch === 'left' || ch === 'right' || ch === 'mix' ? ch : 'mix'
    const nf = Number(localStorage.getItem(GATE_KEY))
    const noiseFloor = Number.isFinite(nf) && nf >= 0.001 && nf <= 0.2 ? nf : 0.008
    const g = Number(localStorage.getItem(GAIN_KEY))
    const gain = Number.isFinite(g) && g >= 0.2 && g <= 6 ? g : 1
    const lat = Number(localStorage.getItem(LATENCY_KEY))
    const latencyOffsetMs = Number.isFinite(lat) && lat >= -150 && lat <= 250 ? Math.round(lat) : 0
    const monitorEnabled = localStorage.getItem(MONITOR_ON_KEY) === '1'
    const mv = Number(localStorage.getItem(MONITOR_VOL_KEY))
    const monitorVolume = Number.isFinite(mv) && mv >= 0 && mv <= 2.0 ? mv : 1.0
    const mt = localStorage.getItem(MONITOR_TONE_KEY)
    const monitorTone: MonitorToneMode = mt === 'raw' ? 'raw' : 'warm'
    return {
      deviceId,
      defaultDeviceId,
      defaultDeviceLabel,
      outputDeviceId,
      channelMode,
      noiseFloor,
      gain,
      latencyOffsetMs,
      monitorEnabled,
      monitorVolume,
      monitorTone,
    }
  } catch {
    return {
      deviceId: '',
      defaultDeviceId: '',
      defaultDeviceLabel: '',
      outputDeviceId: '',
      channelMode: 'mix',
      noiseFloor: 0.008,
      gain: 1,
      latencyOffsetMs: 0,
      monitorEnabled: false,
      monitorVolume: 1.0,
      monitorTone: 'warm',
    }
  }
}

export function saveDefaultInputDevice(deviceId: string, label: string): void {
  try {
    localStorage.setItem(DEFAULT_DEVICE_KEY, deviceId)
    localStorage.setItem(DEFAULT_DEVICE_LABEL_KEY, label)
  } catch {
    // ignore
  }
}

export function clearDefaultInputDevice(): void {
  try {
    localStorage.removeItem(DEFAULT_DEVICE_KEY)
    localStorage.removeItem(DEFAULT_DEVICE_LABEL_KEY)
  } catch {
    // ignore
  }
}

export function saveAudioPref(
  key:
    | 'device'
    | 'defaultDevice'
    | 'defaultDeviceLabel'
    | 'outputDevice'
    | 'channel'
    | 'gate'
    | 'gain'
    | 'latency'
    | 'monitorEnabled'
    | 'monitorVolume'
    | 'monitorTone',
  value: string | number | boolean,
): void {
  try {
    const map = {
      device: DEVICE_KEY,
      defaultDevice: DEFAULT_DEVICE_KEY,
      defaultDeviceLabel: DEFAULT_DEVICE_LABEL_KEY,
      outputDevice: OUTPUT_DEVICE_KEY,
      channel: CHANNEL_KEY,
      gate: GATE_KEY,
      gain: GAIN_KEY,
      latency: LATENCY_KEY,
      monitorEnabled: MONITOR_ON_KEY,
      monitorVolume: MONITOR_VOL_KEY,
      monitorTone: MONITOR_TONE_KEY,
    }
    const serialized = typeof value === 'boolean' ? (value ? '1' : '0') : String(value)
    localStorage.setItem(map[key], serialized)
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

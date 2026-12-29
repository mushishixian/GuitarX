import type { EvalReport } from '@/beginner/evaluation'
import type { SpiderRunRecord } from '@/spider/diagnostics'
import {
  appendSpiderRun,
  clearSpiderHistory,
  loadLatestSpiderReport,
  loadSpiderHistory,
  loadSpiderReport,
  loadSpiderReportIds,
  saveSpiderReport,
} from '@/spider/storage'
import { encodeWavPcm16 } from '@/audio/wav'
import { isTauriRuntime, tauriInvoke } from './runtime'

export type SpiderDbBackend = 'rust-sqlite' | 'sqlite' | 'localstorage'

export interface SpiderRunsListResult {
  backend: SpiderDbBackend
  runs: SpiderRunRecord[]
  reportIds: string[]
}

export interface SpiderRunSaveResult {
  backend: SpiderDbBackend
  ok: boolean
}

export interface SpiderImportItem {
  record: SpiderRunRecord
  report: EvalReport | null
}

const HISTORY_KEY = 'guitarx.spider.history.v1'
const REPORTS_KEY = 'guitarx.spider.reports.v1'
export const SPIDER_MIGRATED_KEY = 'guitarx.spider.migrated.v1'

interface RustSpiderLatest {
  record: SpiderRunRecord
  report: EvalReport | null
}

function readJsonSafe<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

/** Read legacy localStorage history + reports as import items (for one-time migration). */
export function readLegacySpiderItems(): SpiderImportItem[] {
  if (typeof localStorage === 'undefined') return []
  const historyRaw = readJsonSafe<unknown>(HISTORY_KEY, [])
  const history = Array.isArray(historyRaw) ? (historyRaw as SpiderRunRecord[]) : []
  const reportsRaw = readJsonSafe<unknown>(REPORTS_KEY, {})
  const reports =
    reportsRaw !== null && typeof reportsRaw === 'object' && !Array.isArray(reportsRaw)
      ? (reportsRaw as Record<string, EvalReport>)
      : {}
  return history
    .filter((r) => r && typeof r.id === 'string' && r.id.length > 0)
    .map((record) => ({ record, report: reports[record.id] ?? null }))
}

export async function listSpiderRuns(limit?: number): Promise<SpiderRunsListResult> {
  // 1) Tauri Rust SQLite
  if (isTauriRuntime()) {
    try {
      const data = await tauriInvoke<{ runs: SpiderRunRecord[]; reportIds: string[] }>(
        'spider_runs_list',
        { limit: limit ?? null },
      )
      return {
        backend: 'rust-sqlite',
        runs: Array.isArray(data?.runs) ? data.runs : [],
        reportIds: Array.isArray(data?.reportIds) ? data.reportIds : [],
      }
    } catch {
      // fall through to Vite SQLite / localStorage
    }
  }

  // 2) Vite dev SQLite (browser npm run dev)
  try {
    const qs = limit ? `?limit=${encodeURIComponent(String(limit))}` : ''
    const resp = await fetch(`/api/db/spider/runs${qs}`)
    if (resp.ok) {
      const data = (await resp.json()) as {
        runs?: SpiderRunRecord[]
        reportIds?: string[]
      }
      // A successful response with the spider_runs shape (even empty) means
      // the Vite SQLite backend is live; a 404/static-host response won't reach here.
      return {
        backend: 'sqlite',
        runs: Array.isArray(data.runs) ? data.runs : [],
        reportIds: Array.isArray(data.reportIds) ? data.reportIds : [],
      }
    }
  } catch {
    // fall through
  }

  // 3) localStorage fallback
  return {
    backend: 'localstorage',
    runs: loadSpiderHistory(),
    reportIds: loadSpiderReportIds(),
  }
}

export async function saveSpiderRunWithReport(
  record: SpiderRunRecord,
  report: EvalReport | null,
): Promise<SpiderRunSaveResult> {
  if (isTauriRuntime()) {
    try {
      await tauriInvoke<boolean>('spider_run_save', { record, report })
      return { backend: 'rust-sqlite', ok: true }
    } catch (err) {
      console.warn('[spiderDb] Rust spider_run_save 失败，回退 Vite/localStorage', err)
    }
  }

  try {
    const resp = await fetch('/api/db/spider/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record, report }),
    })
    if (resp.ok) {
      return { backend: 'sqlite', ok: true }
    }
  } catch {
    // fall through
  }

  // localStorage backup/fallback (existing capped storage.ts behaviour)
  appendSpiderRun(record)
  if (report) {
    const ids = loadSpiderHistory().map((r) => r.id)
    saveSpiderReport(record.id, report, ids)
  }
  return { backend: 'localstorage', ok: true }
}

export async function getSpiderReport(runId: string): Promise<EvalReport | null> {
  if (isTauriRuntime()) {
    try {
      const report = await tauriInvoke<EvalReport | null>('spider_report_get', { runId })
      if (report) return report
    } catch {
      // fall through
    }
  }

  try {
    const resp = await fetch(`/api/db/spider/report?id=${encodeURIComponent(runId)}`)
    if (resp.ok) {
      const data = (await resp.json()) as { report?: EvalReport | null }
      if (data.report) return data.report
    }
  } catch {
    // fall through
  }

  return loadSpiderReport(runId)
}

export async function getLatestSpiderReport(): Promise<{
  record: SpiderRunRecord
  report: EvalReport | null
} | null> {
  if (isTauriRuntime()) {
    try {
      const data = await tauriInvoke<RustSpiderLatest | null>('spider_latest_report')
      if (data?.record) return { record: data.record, report: data.report ?? null }
    } catch {
      // fall through
    }
  }

  try {
    const resp = await fetch('/api/db/spider/latest')
    if (resp.ok) {
      const data = (await resp.json()) as {
        record?: SpiderRunRecord | null
        report?: EvalReport | null
      }
      if (data.record) return { record: data.record, report: data.report ?? null }
    }
  } catch {
    // fall through
  }

  const local = loadLatestSpiderReport(loadSpiderHistory())
  return local ? { record: local.record, report: local.report } : null
}

export async function clearSpiderRuns(): Promise<number> {
  if (isTauriRuntime()) {
    try {
      const cleared = await tauriInvoke<number>('spider_runs_clear')
      return Number(cleared ?? 0)
    } catch {
      // fall through
    }
  }

  try {
    const resp = await fetch('/api/db/spider/runs', { method: 'DELETE' })
    if (resp.ok) {
      const data = (await resp.json()) as { cleared?: number }
      return Number(data.cleared ?? 0)
    }
  } catch {
    // fall through
  }

  const count = loadSpiderHistory().length
  clearSpiderHistory()
  return count
}

/** Metadata persisted next to a raw Spider Walk `.wav` take (see offline analyzer). */
export interface SpiderRecordingMeta {
  runId?: string
  savedAt?: number
  mode?: string
  bpm?: number
  actualBpm?: number | null
  score?: number
  grade?: string
  sampleRate?: number
  durationSec?: number
  takeStartAudioSec?: number | null
  latencyOffsetMs?: number
  noiseFloor?: number
  gain?: number
  channelMode?: string
  deviceLabel?: string | null
  config?: unknown
  noteOffsetsSec?: Array<number | null>
  rows?: unknown
  freeEvents?: unknown
  attempts?: unknown
  [key: string]: unknown
}

export interface SpiderRecordingSaveInput {
  runId: string
  samples: Float32Array
  sampleRate: number
  meta?: SpiderRecordingMeta
}

export interface SpiderRecordingSaveResult {
  ok: boolean
  runId?: string
}

/**
 * Best-effort upload of one raw take: binary WAV first, then its JSON
 * metadata companion (server keeps the newest 3 runs + `latest.*`).
 * Never throws into the UI — any network/404/encoding failure resolves
 * to `{ ok: false }` (e.g. static hosting or the Tauri shell, where the
 * Vite `/api/db/` routes do not exist).
 */
export async function saveSpiderRecording(
  input: SpiderRecordingSaveInput,
): Promise<SpiderRecordingSaveResult> {
  const { runId, samples, sampleRate } = input
  if (!runId || !samples || samples.length === 0 || !(sampleRate > 0)) {
    return { ok: false }
  }
  try {
    const wavBytes = encodeWavPcm16(samples, sampleRate)
    const wavResp = await fetch(
      `/api/db/spider/recordings/wav?runId=${encodeURIComponent(runId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: wavBytes,
      },
    )
    if (!wavResp.ok) {
      console.warn(`[spiderDb] 录音 WAV 上传失败 (${wavResp.status})，runId=${runId}`)
      return { ok: false }
    }
  } catch (err) {
    console.warn('[spiderDb] 录音 WAV 上传失败（无录音后端）', err)
    return { ok: false }
  }

  const meta: SpiderRecordingMeta = {
    ...(input.meta ?? {}),
    runId,
    savedAt: input.meta?.savedAt ?? Date.now(),
    sampleRate: input.meta?.sampleRate ?? sampleRate,
    durationSec: input.meta?.durationSec ?? samples.length / sampleRate,
  }
  try {
    const metaResp = await fetch('/api/db/spider/recordings/meta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, meta }),
    })
    if (!metaResp.ok) {
      console.warn(`[spiderDb] 录音元数据上传失败 (${metaResp.status})，runId=${runId}`)
      return { ok: false }
    }
  } catch (err) {
    console.warn('[spiderDb] 录音元数据上传失败（无录音后端）', err)
    return { ok: false }
  }

  return { ok: true, runId }
}

/** Bulk-import legacy localStorage runs/reports. Returns rows actually imported. */
export async function importLegacySpiderRuns(items: SpiderImportItem[]): Promise<number> {
  if (!items.length) return 0

  if (isTauriRuntime()) {
    try {
      const imported = await tauriInvoke<number>('spider_runs_import', { items })
      return Number(imported ?? 0)
    } catch (err) {
      console.warn('[spiderDb] Rust spider_runs_import 失败，回退 Vite/localStorage', err)
    }
  }

  try {
    const resp = await fetch('/api/db/spider/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    })
    if (resp.ok) {
      const data = (await resp.json()) as { imported?: number }
      return Number(data.imported ?? 0)
    }
  } catch {
    // fall through
  }

  // localStorage fallback: dedupe by id
  const existing = new Set(loadSpiderHistory().map((r) => r.id))
  let imported = 0
  for (const item of items) {
    if (!item?.record?.id || existing.has(item.record.id)) continue
    appendSpiderRun(item.record)
    if (item.report) {
      saveSpiderReport(item.record.id, item.report, loadSpiderHistory().map((r) => r.id))
    }
    existing.add(item.record.id)
    imported += 1
  }
  return imported
}

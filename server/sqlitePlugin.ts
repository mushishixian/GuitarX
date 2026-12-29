import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

export type AiProviderId =
  | 'deepseek'
  | 'qwen'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'moonshot'
  | 'zhipu'
  | 'siliconflow'
  | 'custom'

export interface AiSettingsRecord {
  provider: AiProviderId
  apiKey: string
  baseUrl: string
  model: string
  updatedAt: number
}

export interface AiQaRecord {
  id: string
  lessonId: string
  lessonTitle: string
  question: string
  answer: string
  provider: string
  model: string
  createdAt: number
}

export interface AiQaInsertInput {
  id?: string
  lessonId: string
  lessonTitle: string
  question: string
  answer: string
  provider: string
  model: string
  createdAt?: number
}

interface RawSettingsRow {
  provider: string
  api_key: string
  base_url: string
  model: string
  updated_at: number
}

interface RawQaRow {
  id: string
  lesson_id: string
  lesson_title: string
  question: string
  answer: string
  provider: string
  model: string
  created_at: number
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SpiderRunRecordLike = Record<string, any>

export interface SpiderImportItem {
  record: SpiderRunRecordLike
  report?: SpiderRunRecordLike | null
}

function spiderStr(v: unknown): string {
  return typeof v === 'string' ? v : v == null ? '' : String(v)
}
function spiderInt(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.round(n) : fallback
}
function spiderFloat(v: unknown, fallback = 1): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}
function spiderBoolInt(v: unknown): number {
  return v === true || v === 1 || v === '1' ? 1 : 0
}

export const MAX_RECORDINGS = 3
export const MAX_RECORDING_BYTES = 80 * 1024 * 1024

const RUN_ID_PATTERN = /^[A-Za-z0-9_-]+$/

/**
 * A recording runId must be a non-empty `[a-zA-Z0-9_-]` token so it is always
 * a safe single filename (`<runId>.wav` / `<runId>.json`). The reserved word
 * `latest` is rejected because it names the `latest.wav` / `latest.json`
 * copies. Returns the sanitized id, or null when invalid.
 */
export function sanitizeRunId(runId: unknown): string | null {
  if (typeof runId !== 'string') return null
  if (!RUN_ID_PATTERN.test(runId)) return null
  if (runId.toLowerCase() === 'latest') return null
  return runId
}

function hasWavMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // RIFF
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45 // WAVE
  )
}

export interface SpiderRecordingEntry {
  runId: string
  wavFile: string | null
  metaFile: string | null
  wavPath: string | null
  metaPath: string | null
  bytes: number
  mtimeMs: number
  savedAt: number
  meta: Record<string, unknown> | null
}

export interface SpiderRecordingLatest {
  hasWav: boolean
  wavPath: string | null
  meta: Record<string, unknown> | null
}

interface RecordingRunInfo {
  runId: string
  wavPath: string | null
  metaPath: string | null
  wavBytes: number
  mtimeMs: number
  mtimeNs: bigint
}

/**
 * File-backed store for Spider Walk raw recordings. Keeps at most
 * `MAX_RECORDINGS` timestamped `<runId>.wav` / `<runId>.json` pairs (newest
 * first by file mtime) plus always-current `latest.wav` / `latest.json`
 * copies, which never count toward the cap.
 */
export class SpiderRecordingStore {
  readonly recordingsDir: string
  readonly maxRecordings: number

  constructor(recordingsDir: string, maxRecordings = MAX_RECORDINGS) {
    this.recordingsDir = recordingsDir
    this.maxRecordings =
      Number.isFinite(maxRecordings) && maxRecordings > 0
        ? Math.floor(maxRecordings)
        : MAX_RECORDINGS
    fs.mkdirSync(this.recordingsDir, { recursive: true })
  }

  static fromDbPath(dbPath: string): SpiderRecordingStore {
    return new SpiderRecordingStore(path.join(path.dirname(dbPath), 'recordings'))
  }

  private ensureDir(): void {
    fs.mkdirSync(this.recordingsDir, { recursive: true })
  }

  wavPathFor(runId: string): string {
    return path.join(this.recordingsDir, `${runId}.wav`)
  }

  metaPathFor(runId: string): string {
    return path.join(this.recordingsDir, `${runId}.json`)
  }

  latestWavPath(): string {
    return this.wavPathFor('latest')
  }

  latestMetaPath(): string {
    return this.metaPathFor('latest')
  }

  private validatedRunId(runId: unknown): string {
    const id = sanitizeRunId(runId)
    if (!id) {
      throw new Error(`Invalid recording runId: ${String(runId)}`)
    }
    return id
  }

  saveWav(runId: string, bytes: Uint8Array): { runId: string; wavFile: string; wavPath: string; bytes: number } {
    const id = this.validatedRunId(runId)
    this.ensureDir()
    const wavPath = this.wavPathFor(id)
    fs.writeFileSync(wavPath, bytes)
    fs.copyFileSync(wavPath, this.latestWavPath())
    this.prune()
    return { runId: id, wavFile: `${id}.wav`, wavPath, bytes: bytes.length }
  }

  saveMeta(
    runId: string,
    meta: Record<string, unknown>,
  ): { runId: string; metaFile: string; metaPath: string; meta: Record<string, unknown> } {
    const id = this.validatedRunId(runId)
    const savedAt =
      typeof meta.savedAt === 'number' && Number.isFinite(meta.savedAt) ? meta.savedAt : Date.now()
    const stored: Record<string, unknown> = { ...meta, runId: id, savedAt }
    this.ensureDir()
    const metaPath = this.metaPathFor(id)
    fs.writeFileSync(metaPath, `${JSON.stringify(stored, null, 2)}\n`, 'utf8')
    fs.copyFileSync(metaPath, this.latestMetaPath())
    this.prune()
    return { runId: id, metaFile: `${id}.json`, metaPath, meta: stored }
  }

  private readMetaFile(metaPath: string): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as unknown
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }

  private collectRunInfos(): RecordingRunInfo[] {
    this.ensureDir()
    let files: string[]
    try {
      files = fs.readdirSync(this.recordingsDir)
    } catch {
      return []
    }
    const byRunId = new Map<string, RecordingRunInfo>()
    for (const file of files) {
      if (file === 'latest.wav' || file === 'latest.json') continue
      const match = /^([A-Za-z0-9_-]+)\.(wav|json)$/.exec(file)
      if (!match) continue
      const runId = sanitizeRunId(match[1])
      if (!runId) continue
      const fullPath = path.join(this.recordingsDir, file)
      let stat: { mtimeNs: bigint; size: bigint }
      try {
        stat = fs.statSync(fullPath, { bigint: true })
      } catch {
        continue
      }
      const mtimeNs = stat.mtimeNs
      const size = Number(stat.size)
      const info = byRunId.get(runId) ?? {
        runId,
        wavPath: null,
        metaPath: null,
        wavBytes: 0,
        mtimeMs: 0,
        mtimeNs: 0n,
      }
      if (match[2] === 'wav') {
        info.wavPath = fullPath
        info.wavBytes = size
      } else {
        info.metaPath = fullPath
      }
      if (mtimeNs > info.mtimeNs) info.mtimeNs = mtimeNs
      info.mtimeMs = Number(info.mtimeNs) / 1e6
      byRunId.set(runId, info)
    }
    return [...byRunId.values()]
  }

  private newestFirst(infos: RecordingRunInfo[]): RecordingRunInfo[] {
    return infos.sort((a, b) => {
      if (a.mtimeNs !== b.mtimeNs) return a.mtimeNs > b.mtimeNs ? -1 : 1
      return a.runId < b.runId ? 1 : a.runId > b.runId ? -1 : 0
    })
  }

  /** Deletes oldest `<runId>.wav` / `.json` pairs beyond the cap (never `latest.*`). */
  prune(): void {
    const infos = this.newestFirst(this.collectRunInfos())
    if (infos.length <= this.maxRecordings) return
    for (const info of infos.slice(this.maxRecordings)) {
      for (const target of [info.wavPath, info.metaPath]) {
        if (!target) continue
        try {
          fs.unlinkSync(target)
        } catch {
          // already gone
        }
      }
    }
  }

  list(): SpiderRecordingEntry[] {
    return this.newestFirst(this.collectRunInfos()).map((info) => {
      const meta = info.metaPath ? this.readMetaFile(info.metaPath) : null
      const savedAtRaw = meta?.savedAt
      return {
        runId: info.runId,
        wavFile: info.wavPath ? `${info.runId}.wav` : null,
        metaFile: info.metaPath ? `${info.runId}.json` : null,
        wavPath: info.wavPath,
        metaPath: info.metaPath,
        bytes: info.wavBytes,
        mtimeMs: info.mtimeMs,
        savedAt:
          typeof savedAtRaw === 'number' && Number.isFinite(savedAtRaw) ? savedAtRaw : info.mtimeMs,
        meta,
      }
    })
  }

  getLatest(): SpiderRecordingLatest {
    const latestWav = this.latestWavPath()
    const hasWav = fs.existsSync(latestWav)
    const latestMeta = this.latestMetaPath()
    return {
      hasWav,
      wavPath: hasWav ? latestWav : null,
      meta: fs.existsSync(latestMeta) ? this.readMetaFile(latestMeta) : null,
    }
  }

  /** Reads `<runId>.wav`, or `latest.wav` when no (valid) runId is given. */
  readWav(runId?: string | null): Uint8Array | null {
    if (runId) {
      const id = sanitizeRunId(runId)
      if (!id) return null
      const target = this.wavPathFor(id)
      return fs.existsSync(target) ? fs.readFileSync(target) : null
    }
    const latest = this.latestWavPath()
    return fs.existsSync(latest) ? fs.readFileSync(latest) : null
  }
}

async function readBinaryBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  let tooLarge = false
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
    total += buf.length
    if (total > maxBytes) {
      // Keep draining (discarding) so the 413 response reaches the client
      // on a clean socket instead of resetting the connection mid-upload.
      tooLarge = true
      chunks.length = 0
      continue
    }
    if (!tooLarge) chunks.push(buf)
  }
  if (tooLarge) {
    const err = new Error(`Recording body exceeds ${maxBytes} byte limit`)
    ;(err as Error & { statusCode?: number }).statusCode = 413
    throw err
  }
  return Buffer.concat(chunks)
}

export class SqliteAiStore {
  private db: DatabaseSync
  readonly dbPath: string

  constructor(dbPath: string) {
    this.dbPath = dbPath
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new DatabaseSync(dbPath)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ai_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        provider TEXT NOT NULL,
        api_key TEXT NOT NULL,
        base_url TEXT NOT NULL,
        model TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_qa (
        id TEXT PRIMARY KEY,
        lesson_id TEXT NOT NULL,
        lesson_title TEXT NOT NULL,
        question TEXT NOT NULL,
        answer TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ai_qa_lesson_created
        ON ai_qa (lesson_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ai_qa_created
        ON ai_qa (created_at DESC);
      CREATE TABLE IF NOT EXISTS spider_runs (
        id TEXT PRIMARY KEY,
        evaluated_at INTEGER NOT NULL,
        date_key TEXT NOT NULL,
        pattern TEXT NOT NULL,
        start_fret INTEGER NOT NULL,
        subdivision TEXT NOT NULL,
        string_scope TEXT NOT NULL,
        full_neck INTEGER NOT NULL DEFAULT 0,
        mode TEXT NOT NULL,
        bpm INTEGER NOT NULL,
        actual_bpm INTEGER,
        score INTEGER NOT NULL,
        grade TEXT NOT NULL,
        buzz_count INTEGER NOT NULL DEFAULT 0,
        bleed_count INTEGER NOT NULL DEFAULT 0,
        muted_count INTEGER NOT NULL DEFAULT 0,
        wrong_count INTEGER NOT NULL DEFAULT 0,
        clean_note_rate REAL NOT NULL DEFAULT 1.0,
        total_notes INTEGER NOT NULL DEFAULT 0,
        record_json TEXT NOT NULL,
        report_json TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_spider_runs_eval_at
        ON spider_runs (evaluated_at DESC);
      CREATE TABLE IF NOT EXISTS app_prefs (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `)
  }

  getSettings(): AiSettingsRecord | null {
    const stmt = this.db.prepare(
      'SELECT provider, api_key, base_url, model, updated_at FROM ai_settings WHERE id = 1',
    )
    const row = stmt.get() as RawSettingsRow | undefined
    if (!row) return null
    return {
      provider: row.provider as AiProviderId,
      apiKey: row.api_key,
      baseUrl: row.base_url,
      model: row.model,
      updatedAt: Number(row.updated_at),
    }
  }

  saveSettings(input: Omit<AiSettingsRecord, 'updatedAt'> & { updatedAt?: number }): AiSettingsRecord {
    const updatedAt = input.updatedAt ?? Date.now()
    const stmt = this.db.prepare(`
      INSERT INTO ai_settings (id, provider, api_key, base_url, model, updated_at)
      VALUES (1, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        provider = excluded.provider,
        api_key = excluded.api_key,
        base_url = excluded.base_url,
        model = excluded.model,
        updated_at = excluded.updated_at
    `)
    stmt.run(
      input.provider,
      input.apiKey,
      input.baseUrl,
      input.model,
      updatedAt,
    )
    return {
      provider: input.provider,
      apiKey: input.apiKey,
      baseUrl: input.baseUrl,
      model: input.model,
      updatedAt,
    }
  }

  listQa(opts?: { lessonId?: string; query?: string; limit?: number }): AiQaRecord[] {
    const clauses: string[] = []
    const params: Array<string | number> = []

    if (opts?.lessonId && opts.lessonId.trim().length > 0) {
      clauses.push('lesson_id = ?')
      params.push(opts.lessonId.trim())
    }
    if (opts?.query && opts.query.trim().length > 0) {
      const pattern = `%${opts.query.trim()}%`
      clauses.push('(question LIKE ? OR answer LIKE ? OR lesson_title LIKE ?)')
      params.push(pattern, pattern, pattern)
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const limit = Math.max(1, Math.min(500, opts?.limit ?? 100))
    params.push(limit)

    const stmt = this.db.prepare(`
      SELECT id, lesson_id, lesson_title, question, answer, provider, model, created_at
      FROM ai_qa
      ${where}
      ORDER BY created_at DESC
      LIMIT ?
    `)
    const rows = stmt.all(...params) as unknown as RawQaRow[]
    return rows.map((row) => ({
      id: row.id,
      lessonId: row.lesson_id,
      lessonTitle: row.lesson_title,
      question: row.question,
      answer: row.answer,
      provider: row.provider,
      model: row.model,
      createdAt: Number(row.created_at),
    }))
  }

  insertQa(input: AiQaInsertInput): AiQaRecord {
    const id = input.id ?? `qa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const createdAt = input.createdAt ?? Date.now()
    const stmt = this.db.prepare(`
      INSERT INTO ai_qa (id, lesson_id, lesson_title, question, answer, provider, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    stmt.run(
      id,
      input.lessonId,
      input.lessonTitle,
      input.question,
      input.answer,
      input.provider,
      input.model,
      createdAt,
    )
    return {
      id,
      lessonId: input.lessonId,
      lessonTitle: input.lessonTitle,
      question: input.question,
      answer: input.answer,
      provider: input.provider,
      model: input.model,
      createdAt,
    }
  }

  deleteQa(id: string): boolean {
    const stmt = this.db.prepare('DELETE FROM ai_qa WHERE id = ?')
    const info = stmt.run(id)
    return Number(info.changes) > 0
  }

  clearQa(lessonId?: string): number {
    if (lessonId && lessonId.trim().length > 0) {
      const stmt = this.db.prepare('DELETE FROM ai_qa WHERE lesson_id = ?')
      const info = stmt.run(lessonId.trim())
      return Number(info.changes)
    }
    const stmt = this.db.prepare('DELETE FROM ai_qa')
    const info = stmt.run()
    return Number(info.changes)
  }

  countQa(lessonId?: string): number {
    if (lessonId && lessonId.trim().length > 0) {
      const stmt = this.db.prepare('SELECT COUNT(*) AS cnt FROM ai_qa WHERE lesson_id = ?')
      const row = stmt.get(lessonId.trim()) as { cnt: number } | undefined
      return Number(row?.cnt ?? 0)
    }
    const stmt = this.db.prepare('SELECT COUNT(*) AS cnt FROM ai_qa')
    const row = stmt.get() as { cnt: number } | undefined
    return Number(row?.cnt ?? 0)
  }

  private spiderParams(record: SpiderRunRecordLike, report: SpiderRunRecordLike | null | undefined) {
    return [
      spiderStr(record.id),
      spiderInt(record.evaluatedAt),
      spiderStr(record.dateKey),
      spiderStr(record.pattern),
      spiderInt(record.startFret),
      spiderStr(record.subdivision),
      spiderStr(record.stringScope),
      spiderBoolInt(record.fullNeck),
      spiderStr(record.mode),
      spiderInt(record.bpm),
      record.actualBpm == null ? null : spiderInt(record.actualBpm),
      spiderInt(record.score),
      spiderStr(record.grade),
      spiderInt(record.buzzCount),
      spiderInt(record.bleedCount),
      spiderInt(record.mutedCount),
      spiderInt(record.wrongCount),
      spiderFloat(record.cleanNoteRate, 1),
      spiderInt(record.totalNotes),
      JSON.stringify(record),
      report ? JSON.stringify(report) : null,
    ]
  }

  saveSpiderRun(record: SpiderRunRecordLike, report?: SpiderRunRecordLike | null): void {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO spider_runs
        (id, evaluated_at, date_key, pattern, start_fret, subdivision, string_scope,
         full_neck, mode, bpm, actual_bpm, score, grade, buzz_count, bleed_count,
         muted_count, wrong_count, clean_note_rate, total_notes, record_json, report_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    stmt.run(...this.spiderParams(record, report))
  }

  importSpiderRuns(items: SpiderImportItem[]): number {
    let inserted = 0
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const stmt = this.db.prepare(`
        INSERT OR IGNORE INTO spider_runs
          (id, evaluated_at, date_key, pattern, start_fret, subdivision, string_scope,
           full_neck, mode, bpm, actual_bpm, score, grade, buzz_count, bleed_count,
           muted_count, wrong_count, clean_note_rate, total_notes, record_json, report_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const item of items) {
        if (!item?.record || !spiderStr(item.record.id)) continue
        const info = stmt.run(...this.spiderParams(item.record, item.report ?? null))
        inserted += Number(info.changes)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      try { this.db.exec('ROLLBACK') } catch { /* ignore */ }
      throw err
    }
    return inserted
  }

  listSpiderRuns(opts?: { limit?: number }): { runs: SpiderRunRecordLike[]; reportIds: string[] } {
    const limit = opts?.limit && opts.limit > 0 ? Math.floor(opts.limit) : null
    const sql = `
      SELECT record_json, report_json IS NOT NULL AS has_report
      FROM spider_runs
      ORDER BY evaluated_at ASC, id ASC
      ${limit ? `LIMIT ${limit}` : ''}
    `
    const rows = this.db.prepare(sql).all() as unknown as Array<{
      record_json: string
      has_report: number
    }>
    const runs: SpiderRunRecordLike[] = []
    const reportIds: string[] = []
    for (const row of rows) {
      try {
        const record = JSON.parse(row.record_json) as SpiderRunRecordLike
        runs.push(record)
        if (Number(row.has_report) === 1 && typeof record.id === 'string') {
          reportIds.push(record.id)
        }
      } catch {
        // skip corrupt row
      }
    }
    return { runs, reportIds }
  }

  getSpiderReport(runId: string): SpiderRunRecordLike | null {
    const row = this.db
      .prepare('SELECT report_json FROM spider_runs WHERE id = ?')
      .get(runId) as { report_json: string | null } | undefined
    if (!row || !row.report_json) return null
    try {
      return JSON.parse(row.report_json) as SpiderRunRecordLike
    } catch {
      return null
    }
  }

  getLatestSpiderReport(): { record: SpiderRunRecordLike; report: SpiderRunRecordLike | null } | null {
    const row = (this.db.prepare(`
        SELECT record_json, report_json FROM spider_runs
        WHERE report_json IS NOT NULL
        ORDER BY evaluated_at DESC, id DESC LIMIT 1
      `).get() ??
      this.db.prepare(`
        SELECT record_json, report_json FROM spider_runs
        ORDER BY evaluated_at DESC, id DESC LIMIT 1
      `).get()) as { record_json: string; report_json: string | null } | undefined
    if (!row) return null
    let record: SpiderRunRecordLike = {}
    let report: SpiderRunRecordLike | null = null
    try { record = JSON.parse(row.record_json) as SpiderRunRecordLike } catch { /* keep {} */ }
    if (row.report_json) {
      try { report = JSON.parse(row.report_json) as SpiderRunRecordLike } catch { report = null }
    }
    return { record, report }
  }

  clearSpiderRuns(): number {
    const info = this.db.prepare('DELETE FROM spider_runs').run()
    return Number(info.changes)
  }

  countSpiderRuns(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM spider_runs').get() as
      | { cnt: number }
      | undefined
    return Number(row?.cnt ?? 0)
  }

  prefGet(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_prefs WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  prefSet(key: string, value: string): void {
    this.db.prepare(`
      INSERT INTO app_prefs (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, value, Date.now())
  }

  prefDelete(key: string): boolean {
    const info = this.db.prepare('DELETE FROM app_prefs WHERE key = ?').run(key)
    return Number(info.changes) > 0
  }

  getPref(key: string): string | null {
    return this.prefGet(key)
  }

  setPref(key: string, value: string): void {
    this.prefSet(key, value)
  }

  deletePref(key: string): boolean {
    return this.prefDelete(key)
  }

  close(): void {
    this.db.close()
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw) as Record<string, unknown>
}

interface ChatMessagePayload {
  role: 'user' | 'assistant'
  content: string
}

async function forwardAiChat(body: Record<string, unknown>): Promise<{ answer: string; model: string; provider: string }> {
  const provider = String(body.provider ?? 'deepseek')
  const apiKey = String(body.apiKey ?? '').trim()
  const baseUrl = String(body.baseUrl ?? '').trim().replace(/\/+$/, '')
  const model = String(body.model ?? '').trim()
  const systemPrompt = String(body.systemPrompt ?? '').trim()
  const rawMessages = Array.isArray(body.messages) ? body.messages : []
  const messages: ChatMessagePayload[] = rawMessages
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m): ChatMessagePayload => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content ?? ''),
    }))
    .filter((m) => m.content.trim().length > 0)

  if (!apiKey) {
    throw new Error('请先在设置页面配置 AI API Key')
  }
  if (!baseUrl || !model) {
    throw new Error('请填写完整的 Base URL 和模型名称')
  }

  if (provider === 'anthropic') {
    const endpoint = baseUrl.endsWith('/messages')
      ? baseUrl
      : baseUrl.endsWith('/v1')
        ? `${baseUrl}/messages`
        : `${baseUrl}/v1/messages`

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1536,
        system: systemPrompt || undefined,
        messages,
      }),
    })
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
    if (!resp.ok) {
      const errObj = data.error as Record<string, unknown> | undefined
      throw new Error(String(errObj?.message ?? `Anthropic API 错误 (${resp.status})`))
    }
    const contentArr = Array.isArray(data.content) ? data.content : []
    const text = contentArr
      .map((part) => (part && typeof part === 'object' ? String((part as Record<string, unknown>).text ?? '') : ''))
      .join('\n')
      .trim()
    if (!text) throw new Error('模型返回了空内容')
    return { answer: text, model, provider }
  }

  if (provider === 'gemini') {
    const root = baseUrl.includes('/models') ? baseUrl : `${baseUrl}/models`
    const endpoint = `${root}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }))
    const payload: Record<string, unknown> = { contents }
    if (systemPrompt) {
      payload.systemInstruction = { parts: [{ text: systemPrompt }] }
    }
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
    if (!resp.ok) {
      const errObj = data.error as Record<string, unknown> | undefined
      throw new Error(String(errObj?.message ?? `Gemini API 错误 (${resp.status})`))
    }
    const candidates = Array.isArray(data.candidates) ? data.candidates : []
    const first = candidates[0] as Record<string, unknown> | undefined
    const content = first?.content as Record<string, unknown> | undefined
    const parts = Array.isArray(content?.parts) ? content.parts : []
    const text = parts
      .map((p) => (p && typeof p === 'object' ? String((p as Record<string, unknown>).text ?? '') : ''))
      .join('\n')
      .trim()
    if (!text) throw new Error('模型返回了空内容')
    return { answer: text, model, provider }
  }

  const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`
  const openAiMessages = [
    ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
    ...messages,
  ]
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: openAiMessages,
      temperature: 0.5,
    }),
  })
  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>
  if (!resp.ok) {
    const errObj = data.error as Record<string, unknown> | undefined
    throw new Error(String(errObj?.message ?? `AI API 错误 (${resp.status})`))
  }
  const choices = Array.isArray(data.choices) ? data.choices : []
  const first = choices[0] as Record<string, unknown> | undefined
  const message = first?.message as Record<string, unknown> | undefined
  const text = String(message?.content ?? '').trim()
  if (!text) throw new Error('模型返回了空内容')
  return { answer: text, model, provider }
}

export function guitarxAiDbPlugin(
  dbPath = path.resolve(process.cwd(), 'data', 'guitarx.db'),
): Plugin {
  let store: SqliteAiStore | null = null
  let recordingStore: SpiderRecordingStore | null = null

  const getStore = (): SqliteAiStore => {
    if (!store) {
      store = new SqliteAiStore(dbPath)
    }
    return store
  }

  const getRecordingStore = (): SpiderRecordingStore => {
    if (!recordingStore) {
      recordingStore = SpiderRecordingStore.fromDbPath(dbPath)
    }
    return recordingStore
  }

  return {
    name: 'guitarx-ai-sqlite-plugin',
    configureServer(server) {
      const dbStore = getStore()
      server.httpServer?.once('close', () => {
        store?.close()
        store = null
      })

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url ?? ''
        if (!rawUrl.startsWith('/api/db/') && !rawUrl.startsWith('/api/ai/')) {
          next()
          return
        }

        const parsedUrl = new URL(rawUrl, 'http://localhost')
        const pathname = parsedUrl.pathname
        const method = (req.method ?? 'GET').toUpperCase()

        try {
          if (pathname === '/api/db/status' && method === 'GET') {
            sendJson(res, 200, {
              ok: true,
              backend: 'sqlite',
              dbPath: dbStore.dbPath,
              qaCount: dbStore.countQa(),
              spiderRunCount: dbStore.countSpiderRuns(),
            })
            return
          }

          if (pathname === '/api/db/settings' && method === 'GET') {
            sendJson(res, 200, { settings: dbStore.getSettings() })
            return
          }

          if (pathname === '/api/db/settings' && method === 'PUT') {
            const body = await readJsonBody(req)
            const settings = dbStore.saveSettings({
              provider: String(body.provider ?? 'deepseek') as AiProviderId,
              apiKey: String(body.apiKey ?? ''),
              baseUrl: String(body.baseUrl ?? ''),
              model: String(body.model ?? ''),
            })
            sendJson(res, 200, { settings })
            return
          }

          if (pathname === '/api/db/prefs' && method === 'GET') {
            const key = parsedUrl.searchParams.get('key')
            if (!key) {
              sendJson(res, 400, { error: 'key is required' })
              return
            }
            sendJson(res, 200, { key, value: dbStore.getPref(key) })
            return
          }

          if (pathname === '/api/db/prefs' && method === 'PUT') {
            const body = await readJsonBody(req)
            const key = typeof body.key === 'string' ? body.key : ''
            if (!key) {
              sendJson(res, 400, { error: 'key is required' })
              return
            }
            dbStore.setPref(key, String(body.value ?? ''))
            sendJson(res, 200, { ok: true })
            return
          }

          if (pathname === '/api/db/prefs' && method === 'DELETE') {
            const key = parsedUrl.searchParams.get('key')
            if (!key) {
              sendJson(res, 400, { error: 'key is required' })
              return
            }
            sendJson(res, 200, { ok: dbStore.deletePref(key) })
            return
          }

          if (pathname === '/api/db/qa' && method === 'GET') {
            const lessonId = parsedUrl.searchParams.get('lessonId') ?? undefined
            const query = parsedUrl.searchParams.get('q') ?? undefined
            const limitParam = parsedUrl.searchParams.get('limit')
            const limit = limitParam ? Number(limitParam) : undefined
            const items = dbStore.listQa({ lessonId, query, limit })
            const total = dbStore.countQa(lessonId)
            sendJson(res, 200, { items, total })
            return
          }

          if (pathname === '/api/db/qa' && method === 'POST') {
            const body = await readJsonBody(req)
            const question = String(body.question ?? '').trim()
            const answer = String(body.answer ?? '').trim()
            if (!question || !answer) {
              sendJson(res, 400, { error: 'question and answer are required' })
              return
            }
            const item = dbStore.insertQa({
              id: typeof body.id === 'string' ? body.id : undefined,
              lessonId: String(body.lessonId ?? 'general'),
              lessonTitle: String(body.lessonTitle ?? '通用吉他学习'),
              question,
              answer,
              provider: String(body.provider ?? ''),
              model: String(body.model ?? ''),
              createdAt: typeof body.createdAt === 'number' ? body.createdAt : undefined,
            })
            sendJson(res, 201, { item })
            return
          }

          if (pathname.startsWith('/api/db/qa/') && method === 'DELETE') {
            const id = decodeURIComponent(pathname.slice('/api/db/qa/'.length))
            const deleted = dbStore.deleteQa(id)
            sendJson(res, 200, { ok: deleted })
            return
          }

          if (pathname === '/api/db/qa' && method === 'DELETE') {
            const id = parsedUrl.searchParams.get('id')
            if (id) {
              const deleted = dbStore.deleteQa(id)
              sendJson(res, 200, { ok: deleted })
              return
            }
            const lessonId = parsedUrl.searchParams.get('lessonId') ?? undefined
            const count = dbStore.clearQa(lessonId)
            sendJson(res, 200, { ok: true, cleared: count })
            return
          }

          if (pathname === '/api/db/spider/runs' && method === 'GET') {
            const limitParam = parsedUrl.searchParams.get('limit')
            const limit = limitParam ? Number(limitParam) : undefined
            const { runs, reportIds } = dbStore.listSpiderRuns({ limit })
            sendJson(res, 200, { runs, reportIds })
            return
          }

          if (pathname === '/api/db/spider/runs' && method === 'POST') {
            const body = await readJsonBody(req)
            const record = body.record as SpiderRunRecordLike | undefined
            if (!record || typeof record !== 'object' || typeof record.id !== 'string' || !record.id) {
              sendJson(res, 400, { error: 'record with id is required' })
              return
            }
            const report = (body.report ?? null) as SpiderRunRecordLike | null
            dbStore.saveSpiderRun(record, report)
            sendJson(res, 200, { ok: true })
            return
          }

          if (pathname === '/api/db/spider/runs' && method === 'DELETE') {
            const cleared = dbStore.clearSpiderRuns()
            sendJson(res, 200, { ok: true, cleared })
            return
          }

          if (pathname === '/api/db/spider/import' && method === 'POST') {
            const body = await readJsonBody(req)
            const rawItems = Array.isArray(body.items)
              ? body.items
              : Array.isArray(body)
                ? (body as unknown[])
                : []
            const items = rawItems.filter(
              (it): it is SpiderImportItem =>
                Boolean(it && typeof it === 'object' && (it as SpiderImportItem).record),
            )
            const imported = dbStore.importSpiderRuns(items)
            sendJson(res, 200, { ok: true, imported })
            return
          }

          if (pathname === '/api/db/spider/report' && method === 'GET') {
            const id = parsedUrl.searchParams.get('id') ?? ''
            const report = id ? dbStore.getSpiderReport(id) : null
            sendJson(res, 200, { report })
            return
          }

          if (pathname === '/api/db/spider/latest' && method === 'GET') {
            const latest = dbStore.getLatestSpiderReport()
            sendJson(res, 200, {
              record: latest?.record ?? null,
              report: latest?.report ?? null,
            })
            return
          }

          if (pathname === '/api/db/spider/recordings/wav' && method === 'POST') {
            const recordings = getRecordingStore()
            const runId = sanitizeRunId(parsedUrl.searchParams.get('runId'))
            if (!runId) {
              sendJson(res, 400, { error: 'Invalid runId (allowed: [a-zA-Z0-9_-]+)' })
              return
            }
            let bytes: Buffer
            try {
              bytes = await readBinaryBody(req, MAX_RECORDING_BYTES)
            } catch (err) {
              if ((err as Error & { statusCode?: number }).statusCode === 413) {
                sendJson(res, 413, { error: 'Recording exceeds 40 MB limit' })
                return
              }
              throw err
            }
            if (bytes.length === 0) {
              sendJson(res, 400, { error: 'Empty recording body' })
              return
            }
            if (!hasWavMagic(bytes)) {
              sendJson(res, 400, { error: 'Invalid WAV: missing RIFF/WAVE magic header' })
              return
            }
            const saved = recordings.saveWav(runId, bytes)
            sendJson(res, 200, { ok: true, runId: saved.runId, wavFile: saved.wavFile, bytes: saved.bytes })
            return
          }

          if (pathname === '/api/db/spider/recordings/meta' && method === 'POST') {
            const recordings = getRecordingStore()
            const body = await readJsonBody(req)
            const runId = sanitizeRunId(body.runId)
            if (!runId) {
              sendJson(res, 400, { error: 'Invalid runId (allowed: [a-zA-Z0-9_-]+)' })
              return
            }
            const meta = body.meta
            if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
              sendJson(res, 400, { error: 'meta object is required' })
              return
            }
            const saved = recordings.saveMeta(runId, meta as Record<string, unknown>)
            sendJson(res, 200, { ok: true, runId: saved.runId, metaFile: saved.metaFile })
            return
          }

          if (pathname === '/api/db/spider/recordings' && method === 'GET') {
            sendJson(res, 200, { recordings: getRecordingStore().list() })
            return
          }

          if (pathname === '/api/db/spider/recordings/latest' && method === 'GET') {
            sendJson(res, 200, getRecordingStore().getLatest())
            return
          }

          if (pathname === '/api/db/spider/recordings/wav' && method === 'GET') {
            const recordings = getRecordingStore()
            const runIdParam = parsedUrl.searchParams.get('runId')
            let wavPath: string
            if (runIdParam) {
              const runId = sanitizeRunId(runIdParam)
              if (!runId) {
                sendJson(res, 400, { error: 'Invalid runId (allowed: [a-zA-Z0-9_-]+)' })
                return
              }
              wavPath = recordings.wavPathFor(runId)
            } else {
              // `?latest=1` (or a bare request) serves the newest recording.
              wavPath = recordings.latestWavPath()
            }
            if (!fs.existsSync(wavPath)) {
              sendJson(res, 404, { error: 'Recording not found' })
              return
            }
            const bytes = fs.readFileSync(wavPath)
            res.statusCode = 200
            res.setHeader('Content-Type', 'audio/wav')
            res.setHeader('Content-Length', bytes.length)
            res.setHeader('Content-Disposition', `inline; filename="${path.basename(wavPath)}"`)
            res.end(bytes)
            return
          }

          if (pathname === '/api/ai/chat' && method === 'POST') {
            const body = await readJsonBody(req)
            const result = await forwardAiChat(body)
            sendJson(res, 200, result)
            return
          }

          sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` })
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          sendJson(res, 500, { error: message })
        }
      })
    },
  }
}

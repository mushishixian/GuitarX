import { isTauriRuntime, tauriInvoke } from './runtime'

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

export interface AiSettings {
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
  lessonId: string
  lessonTitle: string
  question: string
  answer: string
  provider: string
  model: string
}

export interface DbStatusInfo {
  backend: 'sqlite' | 'rust-sqlite' | 'indexeddb'
  location: string
  qaCount: number
  spiderRunCount: number
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: 'deepseek',
  apiKey: '',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  updatedAt: 0,
}

const IDB_NAME = 'guitarx_db'
const IDB_VERSION = 1
const STORE_SETTINGS = 'ai_settings'
const STORE_QA = 'ai_qa'

let sqliteAvailablePromise: Promise<DbStatusInfo | null> | null = null
let tauriAvailablePromise: Promise<boolean> | null = null

interface RustDbStatus {
  ok?: boolean
  backend?: string
  dbPath?: string
  qaCount?: number
  spiderRunCount?: number
}

async function probeTauriBackend(): Promise<DbStatusInfo | null> {
  if (!isTauriRuntime()) return null
  try {
    const data = await tauriInvoke<RustDbStatus>('db_status')
    if (!data.ok) return null
    return {
      backend: 'rust-sqlite',
      location: data.dbPath ?? 'guitarx.db',
      qaCount: Number(data.qaCount ?? 0),
      spiderRunCount: Number(data.spiderRunCount ?? 0),
    }
  } catch {
    return null
  }
}

async function isTauriBackendAvailable(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  if (!tauriAvailablePromise) {
    tauriAvailablePromise = probeTauriBackend().then((info) => info !== null)
  }
  return tauriAvailablePromise
}

async function probeSqliteBackend(): Promise<DbStatusInfo | null> {
  const tauriInfo = await probeTauriBackend()
  if (tauriInfo) return tauriInfo
  if (typeof window === 'undefined') return null
  try {
    const resp = await fetch('/api/db/status', { method: 'GET' })
    if (!resp.ok) return null
    const data = (await resp.json()) as {
      ok?: boolean
      backend?: string
      dbPath?: string
      qaCount?: number
      spiderRunCount?: number
    }
    if (!data.ok || data.backend !== 'sqlite') return null
    return {
      backend: 'sqlite',
      location: data.dbPath ?? 'data/guitarx.db',
      qaCount: Number(data.qaCount ?? 0),
      spiderRunCount: Number(data.spiderRunCount ?? 0),
    }
  } catch {
    return null
  }
}

async function isSqliteAvailable(): Promise<boolean> {
  if (!sqliteAvailablePromise) {
    sqliteAvailablePromise = probeSqliteBackend()
  }
  const info = await sqliteAvailablePromise
  return info !== null
}

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORE_QA)) {
        const qaStore = db.createObjectStore(STORE_QA, { keyPath: 'id' })
        qaStore.createIndex('by_lesson', 'lessonId', { unique: false })
        qaStore.createIndex('by_created', 'createdAt', { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('无法打开浏览器数据库'))
  })
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB 操作失败'))
  })
}

async function idbGetSettings(): Promise<AiSettings | null> {
  const db = await openIndexedDb()
  try {
    const tx = db.transaction(STORE_SETTINGS, 'readonly')
    const store = tx.objectStore(STORE_SETTINGS)
    const row = (await idbRequest(store.get('default'))) as (AiSettings & { id: string }) | undefined
    if (!row) return null
    return {
      provider: row.provider,
      apiKey: row.apiKey,
      baseUrl: row.baseUrl,
      model: row.model,
      updatedAt: row.updatedAt,
    }
  } finally {
    db.close()
  }
}

async function idbSaveSettings(settings: AiSettings): Promise<AiSettings> {
  const db = await openIndexedDb()
  try {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite')
    const store = tx.objectStore(STORE_SETTINGS)
    await idbRequest(store.put({ id: 'default', ...settings }))
    return settings
  } finally {
    db.close()
  }
}

async function idbListQa(opts?: { lessonId?: string; query?: string; limit?: number }): Promise<AiQaRecord[]> {
  const db = await openIndexedDb()
  try {
    const tx = db.transaction(STORE_QA, 'readonly')
    const store = tx.objectStore(STORE_QA)
    const all = (await idbRequest(store.getAll())) as AiQaRecord[]
    const lessonId = opts?.lessonId?.trim()
    const q = opts?.query?.trim().toLowerCase()
    const filtered = all.filter((item) => {
      if (lessonId && item.lessonId !== lessonId) return false
      if (q) {
        const hay = `${item.question}\n${item.answer}\n${item.lessonTitle}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    filtered.sort((a, b) => b.createdAt - a.createdAt)
    const limit = opts?.limit ?? 100
    return filtered.slice(0, limit)
  } finally {
    db.close()
  }
}

async function idbInsertQa(record: AiQaRecord): Promise<AiQaRecord> {
  const db = await openIndexedDb()
  try {
    const tx = db.transaction(STORE_QA, 'readwrite')
    const store = tx.objectStore(STORE_QA)
    await idbRequest(store.put(record))
    return record
  } finally {
    db.close()
  }
}

async function idbDeleteQa(id: string): Promise<boolean> {
  const db = await openIndexedDb()
  try {
    const tx = db.transaction(STORE_QA, 'readwrite')
    const store = tx.objectStore(STORE_QA)
    await idbRequest(store.delete(id))
    return true
  } finally {
    db.close()
  }
}

async function idbClearQa(lessonId?: string): Promise<number> {
  const db = await openIndexedDb()
  try {
    const tx = db.transaction(STORE_QA, 'readwrite')
    const store = tx.objectStore(STORE_QA)
    if (!lessonId) {
      const count = await idbRequest(store.count())
      await idbRequest(store.clear())
      return count
    }
    const all = (await idbRequest(store.getAll())) as AiQaRecord[]
    let removed = 0
    for (const item of all) {
      if (item.lessonId === lessonId) {
        await idbRequest(store.delete(item.id))
        removed += 1
      }
    }
    return removed
  } finally {
    db.close()
  }
}

export async function getDbInfo(): Promise<DbStatusInfo> {
  const sqlite = await probeSqliteBackend()
  if (sqlite) return sqlite
  const items = await idbListQa({ limit: 500 })
  return {
    backend: 'indexeddb',
    location: `浏览器 IndexedDB (${IDB_NAME})`,
    qaCount: items.length,
    spiderRunCount: 0,
  }
}

export async function loadAiSettings(): Promise<AiSettings> {
  if (await isTauriBackendAvailable()) {
    try {
      const settings = await tauriInvoke<AiSettings | null>('ai_settings_get')
      return settings ?? { ...DEFAULT_AI_SETTINGS }
    } catch {
      // fall through to Vite SQLite / IndexedDB
    }
  }
  if (await isSqliteAvailable()) {
    const resp = await fetch('/api/db/settings')
    if (resp.ok) {
      const data = (await resp.json()) as { settings: AiSettings | null }
      if (data.settings) return data.settings
    }
    return { ...DEFAULT_AI_SETTINGS }
  }
  const saved = await idbGetSettings()
  return saved ?? { ...DEFAULT_AI_SETTINGS }
}

export async function saveAiSettings(
  input: Omit<AiSettings, 'updatedAt'>,
): Promise<AiSettings> {
  const payload: AiSettings = {
    ...input,
    apiKey: input.apiKey.trim(),
    baseUrl: input.baseUrl.trim().replace(/\/+$/, ''),
    model: input.model.trim(),
    updatedAt: Date.now(),
  }

  if (await isTauriBackendAvailable()) {
    try {
      return await tauriInvoke<AiSettings>('ai_settings_save', { settings: payload })
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : '保存设置到 Rust SQLite 失败')
    }
  }

  if (await isSqliteAvailable()) {
    const resp = await fetch('/api/db/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!resp.ok) {
      const err = (await resp.json().catch(() => ({}))) as { error?: string }
      throw new Error(err.error ?? '保存设置到数据库失败')
    }
    const data = (await resp.json()) as { settings: AiSettings }
    return data.settings
  }

  return idbSaveSettings(payload)
}

export async function listQaRecords(opts?: {
  lessonId?: string
  query?: string
  limit?: number
}): Promise<AiQaRecord[]> {
  if (await isTauriBackendAvailable()) {
    try {
      const items = await tauriInvoke<AiQaRecord[]>('ai_qa_list', {
        lessonId: opts?.lessonId ?? null,
        query: opts?.query ?? null,
        limit: opts?.limit ?? null,
      })
      return items ?? []
    } catch {
      // fall through
    }
  }
  if (await isSqliteAvailable()) {
    const params = new URLSearchParams()
    if (opts?.lessonId) params.set('lessonId', opts.lessonId)
    if (opts?.query) params.set('q', opts.query)
    if (opts?.limit) params.set('limit', String(opts.limit))
    const qs = params.toString()
    const resp = await fetch(`/api/db/qa${qs ? `?${qs}` : ''}`)
    if (!resp.ok) {
      throw new Error('读取问答记录失败')
    }
    const data = (await resp.json()) as { items: AiQaRecord[] }
    return data.items ?? []
  }

  return idbListQa(opts)
}

export async function saveQaRecord(input: AiQaInsertInput): Promise<AiQaRecord> {
  const record: AiQaRecord = {
    id: `qa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    lessonId: input.lessonId,
    lessonTitle: input.lessonTitle,
    question: input.question,
    answer: input.answer,
    provider: input.provider,
    model: input.model,
    createdAt: Date.now(),
  }

  if (await isTauriBackendAvailable()) {
    try {
      return await tauriInvoke<AiQaRecord>('ai_qa_insert', { input: record })
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : '保存问答记录到 Rust SQLite 失败')
    }
  }

  if (await isSqliteAvailable()) {
    const resp = await fetch('/api/db/qa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    })
    if (!resp.ok) {
      const err = (await resp.json().catch(() => ({}))) as { error?: string }
      throw new Error(err.error ?? '保存问答记录到数据库失败')
    }
    const data = (await resp.json()) as { item: AiQaRecord }
    return data.item
  }

  return idbInsertQa(record)
}

export async function deleteQaRecord(id: string): Promise<void> {
  if (await isTauriBackendAvailable()) {
    try {
      await tauriInvoke<boolean>('ai_qa_delete', { id })
      return
    } catch {
      // fall through
    }
  }
  if (await isSqliteAvailable()) {
    const resp = await fetch(`/api/db/qa/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    if (!resp.ok) throw new Error('删除问答记录失败')
    return
  }
  await idbDeleteQa(id)
}

export async function clearQaRecords(lessonId?: string): Promise<number> {
  if (await isTauriBackendAvailable()) {
    try {
      const cleared = await tauriInvoke<number>('ai_qa_clear', {
        lessonId: lessonId ?? null,
      })
      return Number(cleared ?? 0)
    } catch {
      // fall through
    }
  }
  if (await isSqliteAvailable()) {
    const qs = lessonId ? `?lessonId=${encodeURIComponent(lessonId)}` : ''
    const resp = await fetch(`/api/db/qa${qs}`, { method: 'DELETE' })
    if (!resp.ok) throw new Error('清空问答记录失败')
    const data = (await resp.json()) as { cleared?: number }
    return Number(data.cleared ?? 0)
  }
  return idbClearQa(lessonId)
}

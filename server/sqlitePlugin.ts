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

  const getStore = (): SqliteAiStore => {
    if (!store) {
      store = new SqliteAiStore(dbPath)
    }
    return store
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

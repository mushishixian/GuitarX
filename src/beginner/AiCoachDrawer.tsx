import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlertCircle,
  Loader2,
  MessageSquareText,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'

import { askGuitarAi } from '@/ai/client'
import type { Lesson } from '@/beginner/lessons'
import {
  deleteQaRecord,
  listQaRecords,
  loadAiSettings,
  saveQaRecord,
  type AiQaRecord,
  type AiSettings,
} from '@/db/aiDb'

interface AiCoachDrawerProps {
  open: boolean
  lesson: Lesson
  onClose: () => void
  onOpenSettings: () => void
  onLessonQaCountChange?: (count: number) => void
}

function renderInlineFormatting(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--text)]">
          {token.slice(2, -2)}
        </strong>
      )
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[var(--sunken)] px-1 py-0.5 font-mono text-[11px] text-[rgb(var(--acc))]"
        >
          {token.slice(1, -1)}
        </code>
      )
    }
    return <Fragment key={idx}>{token}</Fragment>
  })
}

function SafeAnswerBody({ text }: { text: string }) {
  const lines = text.split(/\r?\n/)
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-[var(--muted)]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim()
        if (!line) return <div key={idx} className="h-1" />
        if (line.startsWith('### ') || line.startsWith('## ') || line.startsWith('# ')) {
          const clean = line.replace(/^#{1,3}\s+/, '')
          return (
            <div key={idx} className="pt-1 font-semibold text-[var(--text)]">
              {renderInlineFormatting(clean)}
            </div>
          )
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} className="flex gap-1.5 pl-1">
              <span className="text-[rgb(var(--acc))]">•</span>
              <span className="flex-1">{renderInlineFormatting(line.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          )
        }
        const numMatch = line.match(/^(\d+[.)])\s+(.*)$/)
        if (numMatch) {
          return (
            <div key={idx} className="flex gap-1.5 pl-1">
              <span className="font-semibold tabular-nums text-[rgb(var(--acc))]">
                {numMatch[1]}
              </span>
              <span className="flex-1">{renderInlineFormatting(numMatch[2])}</span>
            </div>
          )
        }
        return <p key={idx}>{renderInlineFormatting(line)}</p>
      })}
    </div>
  )
}

export default function AiCoachDrawer({
  open,
  lesson,
  onClose,
  onOpenSettings,
  onLessonQaCountChange,
}: AiCoachDrawerProps) {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [scope, setScope] = useState<'lesson' | 'all'>('lesson')
  const [searchQuery, setSearchQuery] = useState('')
  const [records, setRecords] = useState<AiQaRecord[]>([])
  const [loadingList, setLoadingList] = useState(false)
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let active = true
    void Promise.all([
      loadAiSettings(),
      listQaRecords({ query: searchQuery, limit: 200 }),
      listQaRecords({ lessonId: lesson.id, query: searchQuery, limit: 200 }),
    ])
      .then(([loadedSettings, allItems, lessonItems]) => {
        if (!active) return
        setSettings(loadedSettings)
        setRecords(scope === 'lesson' ? lessonItems : allItems)
        if (!searchQuery.trim() && onLessonQaCountChange) {
          onLessonQaCountChange(lessonItems.length)
        }
      })
      .catch((err) => {
        if (!active) return
        setErrorText(err instanceof Error ? err.message : '加载问答记录失败')
      })
      .finally(() => {
        if (active) setLoadingList(false)
      })
    return () => {
      active = false
    }
  }, [lesson.id, onLessonQaCountChange, open, scope, searchQuery])

  // Also keep badge count updated when switching lessons even while closed
  useEffect(() => {
    let active = true
    void listQaRecords({ lessonId: lesson.id, limit: 200 })
      .then((items) => {
        if (active && onLessonQaCountChange) {
          onLessonQaCountChange(items.length)
        }
      })
      .catch(() => {
        // ignore background count errors
      })
    return () => {
      active = false
    }
  }, [lesson.id, onLessonQaCountChange])

  const quickQuestions = useMemo(() => {
    const firstMistake = lesson.guide.commonMistakes[0]
    return [
      `「${lesson.title}」最核心的手型和发力要点是什么？`,
      firstMistake
        ? `我练这一课时经常“${firstMistake.slice(0, 20)}”，怎么针对性纠正？`
        : `弹这一课时总是出现打品或闷音，该怎么排查手型？`,
      `怎么用节拍器从慢速稳步练到 ${lesson.targetBpm} BPM 过关？`,
    ]
  }, [lesson])

  const handleAsk = async (rawQuestion?: string) => {
    const q = (rawQuestion ?? question).trim()
    if (!q || asking) return
    setErrorText(null)
    setAsking(true)
    try {
      const currentSettings = settings ?? (await loadAiSettings())
      if (!currentSettings.apiKey.trim()) {
        throw new Error('尚未配置 AI API Key，请先点击右上角“配置 Key”完成设置')
      }
      const lessonHistory = await listQaRecords({ lessonId: lesson.id, limit: 6 })
      const res = await askGuitarAi({
        settings: currentSettings,
        lesson,
        question: q,
        history: lessonHistory,
      })
      const saved = await saveQaRecord({
        lessonId: lesson.id,
        lessonTitle: lesson.title,
        question: q,
        answer: res.answer,
        provider: res.provider,
        model: res.model,
      })
      setQuestion('')
      setRecords((prev) => [saved, ...prev])
      if (onLessonQaCountChange) {
        const latestLessonItems = await listQaRecords({ lessonId: lesson.id, limit: 200 })
        onLessonQaCountChange(latestLessonItems.length)
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '提问失败，请检查网络与 API Key')
    } finally {
      setAsking(false)
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await deleteQaRecord(id)
      setRecords((prev) => prev.filter((r) => r.id !== id))
      if (onLessonQaCountChange) {
        const latestLessonItems = await listQaRecords({ lessonId: lesson.id, limit: 200 })
        onLessonQaCountChange(latestLessonItems.length)
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '删除失败')
    }
  }

  if (!open) return null

  const hasApiKey = Boolean(settings?.apiKey.trim())

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="关闭 AI 助教"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-bold">
              <Sparkles className="size-4 text-[rgb(var(--acc))]" aria-hidden />
              AI 吉他助教
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-[var(--faint)]">
              当前课程：{lesson.title} · 自动存入本地数据库
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
              className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--track)]"
            >
              <Settings className="size-3.5" aria-hidden />
              配置 Key
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Missing Key Banner */}
        {settings && !hasApiKey && (
          <div className="mx-4 mt-3 flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-600 dark:text-amber-300">
            <span>尚未配置 AI API Key，请先在设置中填写。</span>
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenSettings()
              }}
              className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-600"
            >
              去配置
            </button>
          </div>
        )}

        {/* Quick Questions & Input Box */}
        <div className="border-b border-[var(--border)] px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {quickQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={asking}
                onClick={() => void handleAsk(q)}
                className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/80 px-2.5 py-1 text-left text-[11px] text-[var(--muted)] transition-colors hover:border-[rgb(var(--acc)/0.5)] hover:text-[var(--text)] disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex flex-col gap-2">
            <textarea
              rows={2}
              value={question}
              disabled={asking}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void handleAsk()
                }
              }}
              placeholder="针对当前练习提问（Enter 发送，Shift+Enter 换行）..."
              className="w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[rgb(var(--acc))] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11px] text-[var(--faint)]">
                {settings?.model ? `模型：${settings.model}` : '自动携带本课教学目标与常见错误'}
              </span>
              <button
                type="button"
                disabled={asking || !question.trim()}
                onClick={() => void handleAsk()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[rgb(var(--acc))] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:opacity-90 disabled:opacity-45"
              >
                {asking ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />
                ) : (
                  <Send className="size-3.5" aria-hidden />
                )}
                {asking ? '思考中...' : '发送提问'}
              </button>
            </div>
          </div>

          {errorText && (
            <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-500">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        {/* History Filter & Search */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sunken)]/40 px-4 py-2">
          <div className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScope('lesson')}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                scope === 'lesson'
                  ? 'bg-[rgb(var(--acc)/0.14)] font-semibold text-[rgb(var(--acc))]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              本课问答
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                scope === 'all'
                  ? 'bg-[rgb(var(--acc)/0.14)] font-semibold text-[rgb(var(--acc))]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              全部历史
            </button>
          </div>

          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--faint)]"
              aria-hidden
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索历史问答..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] py-1 pl-8 pr-2.5 text-xs text-[var(--text)] placeholder:text-[var(--faint)] focus:border-[rgb(var(--acc))] focus:outline-none"
            />
          </div>
        </div>

        {/* Saved Q&A List */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {loadingList ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--faint)]">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              正在从数据库读取问答记录...
            </div>
          ) : records.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border)] py-12 text-center">
              <MessageSquareText className="size-7 text-[var(--faint)]" aria-hidden />
              <div className="text-xs font-medium text-[var(--muted)]">
                {searchQuery.trim()
                  ? '没有找到匹配的问答记录'
                  : scope === 'lesson'
                    ? '本课还没有提问记录，试试点击上方快捷问题'
                    : '暂无历史问答记录'}
              </div>
            </div>
          ) : (
            records.map((item) => (
              <article
                key={item.id}
                className="rounded-2xl border border-[var(--border)] bg-[var(--sunken)]/45 p-3.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--faint)]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate rounded-md bg-[var(--panel)] px-1.5 py-0.5 font-medium text-[var(--muted)]">
                      {item.lessonTitle}
                    </span>
                    {item.model && <span className="truncate font-mono">{item.model}</span>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span>{new Date(item.createdAt).toLocaleString()}</span>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label="删除此条问答"
                      className="rounded p-1 text-[var(--faint)] hover:bg-[var(--track)] hover:text-rose-500"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 rounded-xl bg-[rgb(var(--acc)/0.1)] px-3 py-2 text-xs font-semibold text-[var(--text)]">
                  <span className="mr-1.5 text-[rgb(var(--acc))]">Q:</span>
                  {item.question}
                </div>

                <div className="mt-2.5 px-1">
                  <SafeAnswerBody text={item.answer} />
                </div>
              </article>
            ))
          )}
        </div>
      </aside>
    </div>
  )
}

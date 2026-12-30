import { ArrowRight, Check, Grid3x3, X } from 'lucide-react'

import {
  LESSONS,
  STAGES,
  getNextRecommendedLesson,
  type Lesson,
  type LessonKind,
} from '@/beginner/lessons'
import { computeDailyStats } from '@/spider/diagnostics'
import { loadSpiderHistory, loadSpiderPrefs } from '@/spider/storage'

interface CourseDrawerProps {
  open: boolean
  onClose: () => void
  selectedLessonId: string
  completedLessons: string[]
  bpmByLesson: Record<string, number>
  switchBestMap: Record<string, number>
  onSelectLesson: (lesson: Lesson) => void
  onOpenSpider?: () => void
}

const KIND_BADGE: Record<LessonKind, string> = {
  single_note: '单音',
  chord_check: '验音',
  chord_switch: '换和弦',
  arpeggio: '分解',
  strum: '扫弦',
}

export default function CourseDrawer({
  open,
  onClose,
  selectedLessonId,
  completedLessons,
  bpmByLesson,
  switchBestMap,
  onSelectLesson,
  onOpenSpider,
}: CourseDrawerProps) {
  if (!open) return null

  const mainline = LESSONS.filter((l) => l.module <= 3)
  const doneCount = mainline.filter((l) => completedLessons.includes(l.id)).length
  const pct = Math.round((doneCount / Math.max(1, mainline.length)) * 100)
  const nextRec = getNextRecommendedLesson(completedLessons)
  const spiderStats = computeDailyStats(loadSpiderHistory(), loadSpiderPrefs().dailyGoal)

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="关闭课程目录"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />

      {/* Drawer panel */}
      <aside className="relative z-10 flex h-full w-[min(88vw,360px)] flex-col border-r border-[var(--border)] bg-[var(--panel)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5">
          <div>
            <h2 className="text-base font-bold">现代指弹入门路线图</h2>
            <p className="text-xs text-[var(--faint)]">Stage 0–3 指弹主线 · Stage 4 选修扩展</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg p-1.5 text-[var(--faint)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Mainline progress */}
        <div className="border-b border-[var(--border)] bg-[var(--sunken)]/50 px-4 py-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">指弹主线进度（Stage 0–3）</span>
            <span className="font-bold tabular-nums text-[rgb(var(--acc))]">
              {doneCount}/{mainline.length}（{pct}%）
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--track)]">
            <div
              className="h-full rounded-full bg-[rgb(var(--acc))] transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          {nextRec.id !== selectedLessonId && (
            <button
              type="button"
              onClick={() => {
                onSelectLesson(nextRec)
                onClose()
              }}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[rgb(var(--acc))] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
            >
              继续下一推荐课：{nextRec.title}
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
          )}
          {onOpenSpider && (
            <button
              type="button"
              onClick={() => {
                onOpenSpider()
                onClose()
              }}
              className="mt-2 flex w-full items-center justify-between rounded-xl border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.08)] px-3 py-2 text-left transition-colors hover:bg-[rgb(var(--acc)/0.14)]"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--acc))]">
                <Grid3x3 className="size-4" aria-hidden />
                每日必修 · 爬格子专项与评估
              </span>
              <span className="rounded-full bg-[var(--panel)] px-2 py-0.5 text-[10px] font-bold tabular-nums text-[var(--muted)]">
                今日 {spiderStats.todayRuns}/{spiderStats.dailyGoal}
              </span>
            </button>
          )}
        </div>

        {/* Stages & lessons */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 [scrollbar-width:thin]">
          {STAGES.map((stage, si) => {
            const items = LESSONS.filter((l) => l.module === si)
            const stageDone = items.filter((l) => completedLessons.includes(l.id)).length
            return (
              <section key={stage.title}>
                <div className="mb-1.5 flex items-baseline justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
                    <span>
                      Stage {si} · {stage.title}
                    </span>
                    {si === 4 && (
                      <span className="rounded-full bg-[var(--sunken)] px-1.5 py-px text-[10px] font-medium text-[var(--muted)]">
                        选修
                      </span>
                    )}
                  </h3>
                  <span className="text-[11px] tabular-nums text-[var(--faint)]">
                    {stageDone}/{items.length}
                  </span>
                </div>
                <p className="mb-2 text-[11px] text-[var(--faint)]">{stage.goal}</p>

                <div className="space-y-1.5">
                  {items.map((l) => {
                    const active = l.id === selectedLessonId
                    const done = completedLessons.includes(l.id)
                    const bestBpm = bpmByLesson[l.id]
                    const bestSwitch = switchBestMap[l.id]
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          onSelectLesson(l)
                          onClose()
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.1)]'
                            : 'border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--sunken)]'
                        }`}
                      >
                        <span
                          className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
                            done
                              ? 'bg-emerald-500/15 text-emerald-500'
                              : active
                                ? 'bg-[rgb(var(--acc))] text-white'
                                : 'bg-[var(--sunken)] text-[var(--ghost)]'
                          }`}
                        >
                          {done ? (
                            <Check className="size-3.5" aria-hidden />
                          ) : (
                            <span className="size-1.5 rounded-full bg-current" />
                          )}
                        </span>

                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-xs ${
                              active ? 'font-bold text-[rgb(var(--acc))]' : 'font-medium text-[var(--text)]'
                            }`}
                          >
                            {l.title}
                          </span>
                          {(bestBpm !== undefined || bestSwitch !== undefined) && (
                            <span className="block text-[10px] text-[var(--faint)] tabular-nums">
                              {bestSwitch !== undefined
                                ? `最佳 ${bestSwitch} 次/分`
                                : `最高 ${bestBpm} BPM`}
                            </span>
                          )}
                        </span>

                        <span className="shrink-0 rounded-md bg-[var(--sunken)] px-1.5 py-0.5 text-[10px] text-[var(--muted)]">
                          {l.evalKind ? '体检' : KIND_BADGE[l.kind]}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      </aside>
    </div>
  )
}

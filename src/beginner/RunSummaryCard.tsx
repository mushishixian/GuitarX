import { ArrowRight, CheckCircle2, Play, Repeat, RotateCcw, Square, X } from 'lucide-react'

import type { SimpleRunSummary } from '@/beginner/evaluation'

interface RunSummaryCardProps {
  summary: SimpleRunSummary
  onRetry: () => void
  onLoopBar?: (barIdx: number) => void
  onNextLesson?: () => void
  onClose?: () => void
  canReplayTake?: boolean
  replayingTake?: boolean
  onToggleReplayTake?: () => void
}

export default function RunSummaryCard({
  summary,
  onRetry,
  onLoopBar,
  onNextLesson,
  onClose,
  canReplayTake = false,
  replayingTake = false,
  onToggleReplayTake,
}: RunSummaryCardProps) {
  const firstWeakBar = summary.accuracy.weakBars[0] ?? summary.rhythm.slowBoundaryBar

  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border2)] bg-[var(--panel)] shadow-2xl">
      <div className={`h-1.5 w-full ${summary.passed ? 'bg-emerald-500' : 'bg-amber-500'}`} />
      <div className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                summary.passed
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : 'bg-amber-500/15 text-amber-500'
              }`}
            >
              <CheckCircle2 className="size-6" aria-hidden />
            </span>
            <div>
              <h3 className="text-base font-bold text-[var(--text)]">{summary.headline}</h3>
              <p className="mt-0.5 text-xs text-[var(--faint)]">{summary.nextTip}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canReplayTake && onToggleReplayTake && (
              <button
                type="button"
                onClick={onToggleReplayTake}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  replayingTake
                    ? 'border-red-500/40 bg-red-500/12 text-red-500'
                    : 'border-[var(--border2)] bg-[var(--sunken)] text-[var(--text)] hover:bg-[var(--track)]'
                }`}
              >
                {replayingTake ? (
                  <Square className="size-3 fill-current" aria-hidden />
                ) : (
                  <Play className="size-3 fill-current" aria-hidden />
                )}
                <span>{replayingTake ? '停止回放' : '回放刚才的弹奏'}</span>
              </button>
            )}
            {firstWeakBar !== null && firstWeakBar !== undefined && onLoopBar && (
              <button
                type="button"
                onClick={() => onLoopBar(firstWeakBar)}
                className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/12 px-2.5 py-1.5 text-xs font-medium text-amber-600 hover:bg-amber-500/20 dark:text-amber-300"
              >
                <Repeat className="size-3.5" aria-hidden />
                只循环第 {firstWeakBar + 1} 小节
              </button>
            )}
            <button
              type="button"
              onClick={onRetry}
              className="flex items-center gap-1 rounded-lg border border-[var(--border2)] bg-[var(--sunken)] px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--track)]"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              再来一轮
            </button>
            {summary.passed && onNextLesson && (
              <button
                type="button"
                onClick={onNextLesson}
                className="flex items-center gap-1 rounded-lg bg-[rgb(var(--acc))] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                下一课
                <ArrowRight className="size-3.5" aria-hidden />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭总结"
                className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--faint)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3.5 py-2.5">
            <span className="block text-[11px] text-[var(--faint)]">1. 准不准</span>
            <span className="mt-0.5 block text-xs font-semibold text-[var(--text)]">
              {summary.accuracy.label}
            </span>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3.5 py-2.5">
            <span className="block text-[11px] text-[var(--faint)]">2. 稳不稳</span>
            <span className="mt-0.5 block text-xs font-semibold text-[var(--text)]">
              {summary.rhythm.label}
            </span>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-3.5 py-2.5">
            <span className="block text-[11px] text-[var(--faint)]">3. 响不响</span>
            <span className="mt-0.5 block text-xs font-semibold text-[var(--text)]">
              {summary.clarity.label}
            </span>
          </div>
        </div>
      </div>
    </section>
  )
}

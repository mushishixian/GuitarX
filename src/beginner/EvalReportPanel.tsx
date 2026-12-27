import { useState } from 'react'
import { ArrowRight, ChevronDown, ChevronUp, Play, Repeat, RotateCcw, Square, TrendingDown, TrendingUp, X } from 'lucide-react'

import type { EvalReport, GradeLetter } from '@/beginner/evaluation'
import type { EvalHistoryItem } from '@/beginner/storage'

interface EvalReportPanelProps {
  report: EvalReport
  history: EvalHistoryItem[]
  onRetry: () => void
  onAdjustBpm: (delta: number) => void
  onLoopBar?: (barIdx: number) => void
  onNextLesson?: () => void
  onClose?: () => void
  canReplayTake?: boolean
  replayingTake?: boolean
  onToggleReplayTake?: () => void
}

const GRADE_STYLE: Record<GradeLetter, string> = {
  S: 'border-amber-400/50 bg-amber-400/15 text-amber-600 dark:text-amber-300',
  A: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  B: 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300',
  C: 'border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-300',
  D: 'border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300',
}

function scoreBarColor(score: number): string {
  if (score >= 85) return 'bg-emerald-500'
  if (score >= 70) return 'bg-sky-500'
  if (score >= 55) return 'bg-amber-500'
  return 'bg-red-500'
}

export default function EvalReportPanel({
  report,
  history,
  onRetry,
  onAdjustBpm,
  onLoopBar,
  onNextLesson,
  onClose,
  canReplayTake = false,
  replayingTake = false,
  onToggleReplayTake,
}: EvalReportPanelProps) {
  const [showDetails, setShowDetails] = useState(false)
  const bestScore = history.length ? Math.max(...history.map((h) => h.score), report.overallScore) : report.overallScore
  const recent = history.slice(-10)

  const maxAbsTiming = Math.max(
    40,
    ...report.rows.map((r) => (r.timingOffsetMs !== null ? Math.abs(r.timingOffsetMs) : 0)),
  )

  const firstWeakBar = report.weakBars[0]

  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--border2)] bg-[var(--panel)] shadow-2xl">
      <div className={`h-1.5 w-full ${scoreBarColor(report.overallScore)}`} />
      <div className="p-5">
        {/* Header summary */}
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={`flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl border-2 ${GRADE_STYLE[report.grade]}`}
        >
          <span className="text-2xl font-extrabold leading-none">{report.grade}</span>
          <span className="mt-0.5 text-xs font-semibold tabular-nums">{report.overallScore}分</span>
        </div>

        <div className="min-w-48 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">
              {report.kind === 'spider' ? '爬格子质量评估报告' : '532132 分解质量评估报告'}
            </h3>
            <span className="rounded-full bg-[var(--sunken)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
              {report.mode === 'speed' ? '稳拍验收' : '跟弹评估'} · 目标 {report.bpm} BPM
              {report.actualBpm ? ` / 实测 ${report.actualBpm} BPM` : ''}
            </span>
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300">
              历史最高 {bestScore} 分
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--faint)]">
            共 {report.totalNotes} 音：命中 <span className="font-medium text-emerald-500">{report.correctNotes}</span>
            {' · '}错音 <span className="font-medium text-red-500">{report.wrongPitchNotes}</span>
            {' · '}闷音/不清晰 <span className="font-medium text-amber-500">{report.mutedNotes}</span>
            {' · '}漏弹 {report.missedNotes}
          </p>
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
              <span>{replayingTake ? '停止回放' : '回放刚才'}</span>
            </button>
          )}
          {firstWeakBar !== undefined && onLoopBar && (
            <button
              type="button"
              onClick={() => onLoopBar(firstWeakBar)}
              className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-600 hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Repeat className="size-3.5" aria-hidden />
              复练第 {firstWeakBar + 1} 小节
            </button>
          )}
          <button
            type="button"
            onClick={() => onAdjustBpm(-10)}
            className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2 py-1.5 text-xs hover:bg-[var(--track)]"
          >
            <TrendingDown className="size-3.5" aria-hidden />
            -10
          </button>
          <button
            type="button"
            onClick={() => onAdjustBpm(5)}
            className="flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2 py-1.5 text-xs hover:bg-[var(--track)]"
          >
            <TrendingUp className="size-3.5" aria-hidden />
            +5
          </button>
          <button
            type="button"
            onClick={onRetry}
            className="flex items-center gap-1 rounded-lg bg-[rgb(var(--acc))] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            再测一轮
          </button>
          {report.overallScore >= 75 && onNextLesson && (
            <button
              type="button"
              onClick={onNextLesson}
              className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-300"
            >
              下一课
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭报告"
              className="rounded-lg p-1.5 text-[var(--faint)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      {/* Coaching tips (always visible) */}
      <div className="mt-3 rounded-lg border border-[rgb(var(--acc)/0.3)] bg-[rgb(var(--acc)/0.07)] px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-[rgb(var(--acc))]">教练诊断与改进建议</h4>
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--text)]"
          >
            {showDetails ? '收起专业声学数据' : '展开专业声学体检数据'}
            {showDetails ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          </button>
        </div>
        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text)]">
          {report.coaching.map((tip, i) => (
            <li key={i}>{tip}</li>
          ))}
        </ul>
      </div>

      {showDetails && (
        <>
          {/* 5-dimension bars */}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {report.dimensions.map((d) => (
              <div key={d.key} className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/60 p-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium">{d.label}</span>
                  <span className="text-sm font-bold tabular-nums">{d.score}</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track)]">
                  <div
                    className={`h-full rounded-full ${scoreBarColor(d.score)}`}
                    style={{ width: `${d.score}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-[var(--faint)]">{d.detail}</p>
              </div>
            ))}
          </div>

          {/* Per-finger diagnostic cards */}
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold text-[var(--muted)]">
                {report.kind === 'spider' ? '左手指独立性诊断（1–4指）' : '右手指平衡诊断（p–i–m–a）'}
              </h4>
              {report.metrics.kind === 'f532132' && report.metrics.iConsistencyDb !== null && (
                <span className="text-[11px] text-[var(--faint)]">
                  重复弦一致性：3弦(i) 差 {report.metrics.iConsistencyDb}dB
                  {report.metrics.mConsistencyDb !== null ? ` · 2弦(m) 差 ${report.metrics.mConsistencyDb}dB` : ''}
                </span>
              )}
              {report.metrics.kind === 'spider' && report.metrics.sameStringIoiMs !== null && (
                <span className="text-[11px] text-[var(--faint)]">
                  同弦中位间隔 {report.metrics.sameStringIoiMs}ms
                  {report.metrics.crossStringIoiMs !== null ? ` · 跨弦 ${report.metrics.crossStringIoiMs}ms` : ''}
                </span>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {report.fingerStats.map((f) => {
                const weak = f.relDb !== null && f.relDb < -2.2
                const late = f.avgTimingOffsetMs !== null && Math.abs(f.avgTimingOffsetMs) > 25
                return (
                  <div
                    key={f.finger}
                    className={`rounded-lg border px-3 py-2 text-xs ${
                      weak || late
                        ? 'border-amber-500/40 bg-amber-500/5'
                        : 'border-[var(--border)] bg-[var(--panel)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{f.label}</span>
                      <span className="tabular-nums text-[var(--faint)]">
                        命中 {Math.round(f.hitRate * 100)}%
                      </span>
                    </div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 text-[11px] text-[var(--faint)] tabular-nums">
                      <div>
                        <span className="block text-[10px]">相对音量</span>
                        <span className={`font-medium ${weak ? 'text-amber-500' : 'text-[var(--text)]'}`}>
                          {f.relDb !== null ? `${f.relDb > 0 ? '+' : ''}${f.relDb}dB` : '--'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px]">节奏偏移</span>
                        <span className={`font-medium ${late ? 'text-amber-500' : 'text-[var(--text)]'}`}>
                          {f.avgTimingOffsetMs !== null
                            ? `${f.avgTimingOffsetMs > 0 ? '+' : ''}${f.avgTimingOffsetMs}ms`
                            : '--'}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px]">清晰度</span>
                        <span className="font-medium text-[var(--text)]">
                          {f.avgClarity !== null ? `${Math.round(f.avgClarity * 100)}%` : '--'}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Per-note timing & dynamics trace + history */}
          <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--faint)]">
                <span className="font-semibold text-[var(--muted)]">逐音节奏偏差图（上=偏慢，下=抢拍，虚线=跨弦/换和弦）</span>
                <span>峰值 ±{Math.round(maxAbsTiming)}ms</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 p-2">
                <div className="relative flex h-24 min-w-max items-center gap-1.5 px-2">
                  <span className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-[var(--border2)]" />
                  {report.rows.map((r) => {
                    const offset = r.timingOffsetMs ?? 0
                    const pct = Math.max(-42, Math.min(42, (offset / maxAbsTiming) * 42))
                    const color =
                      r.status === 'correct'
                        ? 'bg-emerald-500'
                        : r.status === 'muted'
                          ? 'bg-amber-500'
                          : r.status === 'wrong_pitch'
                            ? 'bg-red-500'
                            : 'bg-[var(--ghost)]'
                    return (
                      <div
                        key={r.idx}
                        className={`relative flex h-full w-6 shrink-0 flex-col items-center justify-end ${
                          r.isBoundary ? 'border-l border-dashed border-[rgb(var(--acc)/0.55)] pl-1' : ''
                        }`}
                        title={`#${r.idx + 1} ${r.finger} · ${r.status} · 偏差 ${r.timingOffsetMs ?? '--'}ms · 音量 ${r.relDb ?? '--'}dB · 延音 ${r.sustainMs ?? '--'}ms`}
                      >
                        <span
                          className={`absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${color}`}
                          style={{ top: `${50 - pct}%` }}
                        />
                        <span className="text-[9px] text-[var(--faint)] tabular-nums">
                          {r.label}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/50 px-3 py-2.5">
              <h4 className="text-xs font-semibold text-[var(--muted)]">近期分数曲线</h4>
              {recent.length > 0 ? (
                <div className="mt-2 flex h-16 items-end gap-1.5">
                  {recent.map((h, i) => (
                    <div
                      key={`${h.evaluatedAt}-${i}`}
                      className="flex flex-1 flex-col items-center gap-0.5"
                      title={`${h.score}分 (${h.grade}) · ${h.bpm} BPM`}
                    >
                      <span
                        className={`w-full max-w-5 rounded-t ${scoreBarColor(h.score)}`}
                        style={{ height: `${Math.max(12, Math.round((h.score / 100) * 44))}px` }}
                      />
                      <span className="text-[9px] tabular-nums text-[var(--faint)]">{h.score}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-[var(--faint)]">完成本轮后自动记录历史曲线</p>
              )}
            </div>
          </div>
        </>
      )}
      </div>
    </section>
  )
}

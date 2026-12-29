import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  Square,
  Target,
  TrendingDown,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react'

import type { EvalReport, GradeLetter } from '@/beginner/evaluation'
import { midiToNoteName, type SpiderPatternId } from '@/beginner/lessons'
import {
  buildSpiderRecommendations,
  type DrillAcceptanceCriteria,
  type DrillEvaluationResult,
  type SpiderRunRecord,
  type WeakAreaRecommendation,
} from '@/spider/diagnostics'
import FretboardHeatmap from '@/spider/FretboardHeatmap'

interface SpiderReportPanelProps {
  report: EvalReport
  config: { pattern: SpiderPatternId; startFret: number; bpm: number; fullNeck?: boolean }
  history: SpiderRunRecord[]
  onRetry: () => void
  onAdjustBpm: (delta: number) => void
  onApplyDrill: (rec: WeakAreaRecommendation) => void
  onDrillString: (stringIdx: number) => void
  onClose?: () => void
  canReplayTake?: boolean
  replayingTake?: boolean
  onToggleReplayTake?: () => void
  /** Per-note offset (sec) inside the buffered take, indexed by row `idx`; null = no audio. */
  noteAudioOffsetsSec?: Array<number | null>
  replayingRowIdx?: number | null
  onPlayNoteSlice?: (rowIdx: number, offsetSec: number) => void
  recordingSaved?: boolean
  inline?: boolean
  activeDrill?: { criteria: DrillAcceptanceCriteria; result?: DrillEvaluationResult | null } | null
  onExitDrill?: () => void
  onGoTodayReview?: () => void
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

export default function SpiderReportPanel({
  report,
  config,
  history,
  onRetry,
  onAdjustBpm,
  onApplyDrill,
  onDrillString,
  onClose,
  canReplayTake = false,
  replayingTake = false,
  onToggleReplayTake,
  noteAudioOffsetsSec,
  replayingRowIdx = null,
  onPlayNoteSlice,
  recordingSaved = false,
  inline = false,
  activeDrill,
  onExitDrill,
  onGoTodayReview,
}: SpiderReportPanelProps) {
  const [showMetrics, setShowMetrics] = useState(true)

  const spiderMetrics = report.metrics.kind === 'spider' ? report.metrics : null
  const buzzCount = spiderMetrics?.buzzCount ?? 0
  const bleedCount = spiderMetrics?.bleedCount ?? 0
  const cleanNoteRate = spiderMetrics?.cleanNoteRate ?? 1
  const totalNoiseIssues = buzzCount + bleedCount + report.mutedNotes

  const recommendations = useMemo(
    () => buildSpiderRecommendations(report, config),
    [report, config],
  )

  const buzzRows = useMemo(
    () => report.rows.filter((r) => r.noiseFlag === 'buzz'),
    [report.rows],
  )
  const bleedRows = useMemo(
    () => report.rows.filter((r) => r.noiseFlag === 'bleed'),
    [report.rows],
  )
  const mutedRows = useMemo(
    () => report.rows.filter((r) => r.noiseFlag === 'muted'),
    [report.rows],
  )

  // Compact per-note audio chip: clickable slice playback when the buffered
  // take covers this report and the row has an offset, static pill otherwise.
  const renderNoteChip = (r: EvalReport['rows'][number], extra?: string) => {
    const label =
      r.stringIdx !== undefined && r.fret !== undefined
        ? `${6 - r.stringIdx}弦${r.fret}品${extra ?? ''}`
        : `${r.label}${extra ?? ''}`
    const offset = noteAudioOffsetsSec?.[r.idx]
    const playable = canReplayTake && onPlayNoteSlice && offset != null
    const playing = replayingRowIdx === r.idx
    const chipCls =
      'inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium tabular-nums'
    if (!playable) {
      return (
        <span
          key={r.idx}
          className={`${chipCls} border-[var(--border)] bg-[var(--sunken)] text-[var(--faint)]`}
        >
          {label}
        </span>
      )
    }
    return (
      <button
        key={r.idx}
        type="button"
        onClick={() => onPlayNoteSlice(r.idx, offset)}
        title={`试听这一音：${label}`}
        className={`${chipCls} transition-colors ${
          playing
            ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.15)] text-[rgb(var(--acc))]'
            : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)] hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))]'
        }`}
      >
        {playing ? '■' : '▶'} {label}
      </button>
    )
  }

  const bestScore = history.length
    ? Math.max(...history.map((h) => h.score), report.overallScore)
    : report.overallScore
  const recent = history.slice(-10)

  const maxAbsTiming = Math.max(
    40,
    ...report.rows.map((r) => (r.timingOffsetMs !== null ? Math.abs(r.timingOffsetMs) : 0)),
  )

  const noiseVerdict =
    totalNoiseIssues === 0
      ? {
          cls: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
          icon: CheckCircle2,
          text: '干净无杂音',
        }
      : totalNoiseIssues <= 2
        ? {
            cls: 'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300',
            icon: AlertTriangle,
            text: `轻微杂音（${totalNoiseIssues}处）`,
          }
        : {
            cls: 'border-red-500/40 bg-red-500/12 text-red-600 dark:text-red-300',
            icon: AlertTriangle,
            text: `明显杂音/打品（${totalNoiseIssues}处）`,
          }

  const NoiseIcon = noiseVerdict.icon

  return (
    <section
      className={`overflow-hidden rounded-2xl border bg-[var(--panel)] ${
        inline ? 'border-[var(--border)] shadow-sm' : 'border-[var(--border2)] shadow-2xl'
      }`}
    >
      <div className={`h-1.5 w-full ${scoreBarColor(report.overallScore)}`} />
      <div className="space-y-5 p-5 sm:p-6">
        {/* 1. Header summary */}
        <div className="flex flex-wrap items-center gap-5">
          <div
            className={`flex size-20 shrink-0 flex-col items-center justify-center rounded-2xl border-2 sm:size-22 ${GRADE_STYLE[report.grade]}`}
          >
            <span className="text-3xl font-extrabold leading-none sm:text-4xl">{report.grade}</span>
            <span className="mt-1 text-sm font-bold tabular-nums">{report.overallScore}分</span>
          </div>

          <div className="min-w-48 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold sm:text-xl">爬格子专项评估报告</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold ${noiseVerdict.cls}`}
              >
                <NoiseIcon className="size-4" aria-hidden />
                {noiseVerdict.text}
              </span>
              <span className="rounded-full bg-[var(--sunken)] px-3 py-1 text-xs text-[var(--muted)] tabular-nums">
                {report.mode === 'free' ? '自由爬诊断' : report.mode === 'speed' ? '稳拍评估' : '跟弹体检'} · 目标 {report.bpm} BPM
                {report.actualBpm ? ` / 实测 ${report.actualBpm} BPM` : ''}
              </span>
              <span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-600 dark:text-amber-300 tabular-nums">
                最高 {bestScore} 分
              </span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--faint)] tabular-nums">
              共 {report.totalNotes} 音：命中 <span className="font-semibold text-emerald-500">{report.correctNotes}</span>
              {' · '}打品 <span className="font-semibold text-amber-500">{buzzCount}</span>
              {' · '}串弦 <span className="font-semibold text-amber-500">{bleedCount}</span>
              {' · '}闷音 <span className="font-semibold text-orange-500">{report.mutedNotes}</span>
              {' · '}错音 <span className="font-semibold text-red-500">{report.wrongPitchNotes}</span>
              {' · '}漏弹 {report.missedNotes}
            </p>
            {report.mode === 'free' && (
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--faint)] sm:text-[13px]">
                自由爬弦品按相邻把位自动推断（等音异弦仅供参考），重点看打品/闷音/串弦与卡顿位置。
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canReplayTake && onToggleReplayTake && (
              <>
              <button
                type="button"
                onClick={onToggleReplayTake}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${
                  replayingTake
                    ? 'border-red-500/40 bg-red-500/12 text-red-500'
                    : 'border-[var(--border2)] bg-[var(--sunken)] text-[var(--text)] hover:bg-[var(--track)]'
                }`}
              >
                {replayingTake ? (
                  <Square className="size-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="size-3.5 fill-current" aria-hidden />
                )}
                <span>{replayingTake ? '停止回放' : '回放刚才'}</span>
              </button>
              {recordingSaved && (
                <span
                  className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-300"
                  title="本轮原始录音已自动保存（data/recordings/latest.wav）"
                >
                  已存 .wav
                </span>
              )}
              </>
            )}
            <button
              type="button"
              onClick={() => onAdjustBpm(-10)}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-2 text-xs hover:bg-[var(--track)] sm:text-sm"
            >
              <TrendingDown className="size-4" aria-hidden />
              -10
            </button>
            <button
              type="button"
              onClick={() => onAdjustBpm(5)}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-2 text-xs hover:bg-[var(--track)] sm:text-sm"
            >
              <TrendingUp className="size-4" aria-hidden />
              +5
            </button>
            <button
              type="button"
              onClick={onRetry}
              className="flex items-center gap-1.5 rounded-lg bg-[rgb(var(--acc))] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 sm:text-sm"
            >
              <RotateCcw className="size-4" aria-hidden />
              再测一轮
            </button>
            {!inline && onGoTodayReview && (
              <button
                type="button"
                onClick={onGoTodayReview}
                className="flex items-center gap-1.5 rounded-lg border border-[rgb(var(--acc)/0.5)] bg-[rgb(var(--acc)/0.12)] px-3 py-2 text-xs font-semibold text-[rgb(var(--acc))] hover:bg-[rgb(var(--acc)/0.22)] sm:text-sm"
              >
                今日回顾
              </button>
            )}
            {onClose && !inline && (
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭报告"
                className="rounded-lg p-2 text-[var(--faint)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
              >
                <X className="size-5" />
              </button>
            )}
          </div>
        </div>

        {!inline && (
          <p className="text-xs leading-relaxed text-[var(--faint)] sm:text-sm">
            关闭后可随时在「练习台 → 上次报告」或「今日回顾与评估」重看今天每轮记录。
          </p>
        )}

        {activeDrill?.result && (
          <div
            className={`rounded-xl border p-4 sm:p-5 ${
              activeDrill.result.graduated
                ? 'border-emerald-500/50 bg-emerald-500/10'
                : activeDrill.result.passed
                  ? 'border-[rgb(var(--acc)/0.45)] bg-[rgb(var(--acc)/0.08)]'
                  : 'border-amber-500/45 bg-amber-500/8'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-[var(--text)] sm:text-base">专项验收结果</h4>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold sm:text-sm ${
                  activeDrill.result.graduated
                    ? 'bg-emerald-500 text-white'
                    : activeDrill.result.passed
                      ? 'bg-[rgb(var(--acc))] text-white'
                      : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                }`}
              >
                {activeDrill.result.graduated
                  ? '已过关'
                  : activeDrill.result.passed
                    ? `本轮达标 ${activeDrill.result.consecutivePasses}/${activeDrill.result.requiredPasses}`
                    : '未达标'}
              </span>
              <span className="text-xs font-medium text-[var(--muted)] sm:text-sm">
                {activeDrill.criteria.label}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)] sm:text-sm">
              {activeDrill.result.summary}
            </p>
            <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
              {activeDrill.result.checks.map((check) => (
                <li
                  key={check.key}
                  className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)]/80 px-2.5 py-1.5 text-xs sm:text-sm"
                >
                  {check.passed ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" aria-hidden />
                  ) : (
                    <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-[11px] font-bold text-red-500" aria-hidden>
                      ✗
                    </span>
                  )}
                  <span className="tabular-nums">
                    <span className="font-semibold">{check.label}</span>：目标 {check.targetText}
                    <span className="text-[var(--faint)]"> · 实测 {check.actualText}</span>
                    <span className={check.passed ? 'ml-1 font-bold text-emerald-500' : 'ml-1 font-bold text-red-500'}>
                      {check.passed ? '✓' : '✗'}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {activeDrill.result.graduated && (onExitDrill || onGoTodayReview) && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    onExitDrill?.()
                    onGoTodayReview?.()
                  }}
                  className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-500 sm:text-sm"
                >
                  {onGoTodayReview ? '结束专项，去今日回顾' : '结束专项'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 2. Noise & Cleanliness Dedicated Card */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-sm font-bold text-[var(--text)] sm:text-base">
              <Volume2 className="size-4 text-[rgb(var(--acc))]" aria-hidden />
              杂音与洁净度检测
            </h4>
            <span className="text-sm font-semibold tabular-nums text-[var(--muted)]">
              洁净音占比 <span className={cleanNoteRate >= 0.85 ? 'text-emerald-500' : 'text-amber-500'}>{Math.round(cleanNoteRate * 100)}%</span>
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-xs">
              <span className="block text-xs text-[var(--faint)]">打品/高频杂音</span>
              <span className={`mt-1 block text-xl font-extrabold tabular-nums ${buzzCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                {buzzCount} 处
              </span>
              {buzzRows.length > 0 && (
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {buzzRows.slice(0, 6).map((r) => renderNoteChip(r))}
                </span>
              )}
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-xs">
              <span className="block text-xs text-[var(--faint)]">串弦/邻弦余音</span>
              <span className={`mt-1 block text-xl font-extrabold tabular-nums ${bleedCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                {bleedCount} 处
              </span>
              {bleedRows.length > 0 && (
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {bleedRows
                    .slice(0, 6)
                    .map((r) =>
                      renderNoteChip(r, `(${r.bleedMidi ? midiToNoteName(r.bleedMidi) : '余音'})`),
                    )}
                </span>
              )}
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-xs">
              <span className="block text-xs text-[var(--faint)]">闷音/死音</span>
              <span className={`mt-1 block text-xl font-extrabold tabular-nums ${report.mutedNotes > 0 ? 'text-orange-500' : 'text-emerald-500'}`}>
                {report.mutedNotes} 处
              </span>
              <span className="mt-1 block text-xs text-[var(--faint)]">
                平均杂音比 {Math.round((spiderMetrics?.avgBuzzRatio ?? 0) * 100)}%
              </span>
              {mutedRows.length > 0 && (
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {mutedRows.slice(0, 6).map((r) => renderNoteChip(r))}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 3. Actionable Weak Areas to Strengthen */}
        {recommendations.length > 0 && (
          <div>
            <h4 className="mb-2.5 flex items-center gap-1.5 text-sm font-bold text-[var(--text)] sm:text-base">
              <Target className="size-4 text-[rgb(var(--acc))]" aria-hidden />
              需要加强练习的区域
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              {recommendations.map((rec) => {
                const badgeCls =
                  rec.severity === 'high'
                    ? 'bg-red-500/12 text-red-600 dark:text-red-300'
                    : rec.severity === 'medium'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                return (
                  <div
                    key={rec.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 p-4"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded px-2 py-1 text-xs font-semibold ${badgeCls}`}>
                          {rec.severity === 'high' ? '优先' : rec.severity === 'medium' ? '建议' : '进阶'}
                        </span>
                        <span className="text-sm font-bold text-[var(--text)]">{rec.title}</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--faint)] sm:text-sm">{rec.reason}</p>
                    </div>
                    <div className="rounded-lg border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.08)] px-3 py-2 text-xs leading-relaxed text-[var(--text)] sm:text-sm">
                      <span className="font-bold text-[rgb(var(--acc))]">验收标准：</span>
                      {rec.acceptance.summary}
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyDrill(rec)}
                      className="self-start rounded-lg bg-[rgb(var(--acc))] px-3 py-2 text-xs font-semibold text-white hover:opacity-90 sm:text-sm"
                    >
                      立即强化：{rec.actionLabel}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* 4. Fretboard Weak-Zone Heatmap */}
        <FretboardHeatmap
          report={report}
          startFret={config.startFret}
          onDrillString={onDrillString}
          fullNeck={config.fullNeck}
        />

        {/* 5. Coaching Summary + Collapsible Detailed Metrics */}
        <div className="rounded-xl border border-[rgb(var(--acc)/0.3)] bg-[rgb(var(--acc)/0.07)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[rgb(var(--acc))] sm:text-base">教练诊断总结</h4>
            <button
              type="button"
              onClick={() => setShowMetrics((v) => !v)}
              className="flex items-center gap-1 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] sm:text-sm"
            >
              {showMetrics ? '收起详细数据' : '展开 6 维与逐音数据'}
              {showMetrics ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
            </button>
          </div>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-[var(--text)] sm:text-sm">
            {report.coaching.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>

        {showMetrics && (
          <>
            {/* 6-dimension bars */}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {report.dimensions.map((d) => (
                <div key={d.key} className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/55 p-3.5 sm:p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-medium">{d.label}</span>
                    <span className="text-base font-extrabold tabular-nums sm:text-lg">{d.score}</span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--track)] sm:h-2.5">
                    <div className={`h-full rounded-full ${scoreBarColor(d.score)}`} style={{ width: `${d.score}%` }} />
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--faint)] sm:text-sm">{d.detail}</p>
                </div>
              ))}
            </div>

            {/* Per-finger diagnostic cards */}
            <div>
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[var(--muted)]">左手指独立性诊断（1–4指）</h4>
                {spiderMetrics?.sameStringIoiMs !== null && spiderMetrics?.sameStringIoiMs !== undefined && (
                  <span className="text-xs text-[var(--faint)] tabular-nums sm:text-sm">
                    同弦中位间隔 {spiderMetrics.sameStringIoiMs}ms
                    {spiderMetrics.crossStringIoiMs !== null ? ` · 跨弦 ${spiderMetrics.crossStringIoiMs}ms` : ''}
                  </span>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {report.fingerStats.map((f) => {
                  const weak = f.relDb !== null && f.relDb < -2.2
                  const late = f.avgTimingOffsetMs !== null && Math.abs(f.avgTimingOffsetMs) > 25
                  const noisy = (f.buzzCount ?? 0) > 0 || (f.bleedCount ?? 0) > 0
                  return (
                    <div
                      key={f.finger}
                      className={`rounded-lg border px-3.5 py-3 text-xs leading-relaxed sm:text-sm ${
                        weak || late || noisy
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
                      <div className="mt-2 grid grid-cols-3 gap-1.5 text-xs text-[var(--faint)] tabular-nums sm:text-sm">
                        <div>
                          <span className="block text-xs">相对音量</span>
                          <span className={`font-medium ${weak ? 'text-amber-500' : 'text-[var(--text)]'}`}>
                            {f.relDb !== null ? `${f.relDb > 0 ? '+' : ''}${f.relDb}dB` : '--'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-xs">节奏偏移</span>
                          <span className={`font-medium ${late ? 'text-amber-500' : 'text-[var(--text)]'}`}>
                            {f.avgTimingOffsetMs !== null
                              ? `${f.avgTimingOffsetMs > 0 ? '+' : ''}${f.avgTimingOffsetMs}ms`
                              : '--'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-xs">杂音</span>
                          <span className={`font-medium ${noisy ? 'text-amber-500' : 'text-emerald-500'}`}>
                            {(f.buzzCount ?? 0) + (f.bleedCount ?? 0)}次
                          </span>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Crossing penalty pills */}
            {spiderMetrics && spiderMetrics.crossingStats.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-[var(--muted)]">各组跨弦衔接耗时</h4>
                <div className="flex flex-wrap gap-2">
                  {spiderMetrics.crossingStats.map((c) => {
                    const slow = c.penaltyMs > 45
                    return (
                      <span
                        key={c.label}
                        className={`rounded-lg border px-3 py-1.5 text-xs tabular-nums sm:text-sm ${
                          slow
                            ? 'border-amber-500/40 bg-amber-500/10 font-medium text-amber-700 dark:text-amber-300'
                            : 'border-[var(--border)] bg-[var(--sunken)]/50 text-[var(--muted)]'
                        }`}
                      >
                        {c.label}：{c.penaltyMs > 0 ? `+${c.penaltyMs}` : c.penaltyMs}ms
                      </span>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Per-note timing & history */}
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--faint)] sm:text-sm">
                  <span className="font-semibold text-[var(--muted)]">逐音偏差与杂音图（上=偏慢，下=抢拍，黄=杂音，红=错音）</span>
                  <span className="tabular-nums">峰值 ±{Math.round(maxAbsTiming)}ms</span>
                </div>
                <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 p-3">
                  <div className="relative flex h-28 min-w-max items-center gap-2 px-2 sm:h-32">
                    <span className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-[var(--border2)]" />
                    {report.rows.map((r) => {
                      const offset = r.timingOffsetMs ?? 0
                      const pct = Math.max(-42, Math.min(42, (offset / maxAbsTiming) * 42))
                      const color =
                        r.noiseFlag === 'wrong'
                          ? 'bg-red-500'
                          : r.noiseFlag === 'muted'
                            ? 'bg-orange-500'
                            : r.noiseFlag === 'buzz' || r.noiseFlag === 'bleed'
                              ? 'bg-amber-500'
                              : r.noiseFlag === 'clean'
                                ? 'bg-emerald-500'
                                : 'bg-[var(--ghost)]'
                      const sliceOffset = noteAudioOffsetsSec?.[r.idx]
                      const playable =
                        canReplayTake && onPlayNoteSlice && sliceOffset != null
                      const playing = replayingRowIdx === r.idx
                      return (
                        <div
                          key={r.idx}
                          onClick={
                            playable
                              ? () => onPlayNoteSlice(r.idx, sliceOffset)
                              : undefined
                          }
                          className={`relative flex h-full w-7 shrink-0 flex-col items-center justify-end sm:w-8 ${
                            r.isBoundary ? 'border-l border-dashed border-[rgb(var(--acc)/0.55)] pl-1' : ''
                          } ${playable ? 'cursor-pointer' : ''}`}
                          title={`#${r.idx + 1} ${6 - (r.stringIdx ?? 0)}弦${r.fret ?? ''}品 (${r.finger}) · ${r.noiseFlag} · 偏差 ${r.timingOffsetMs ?? '--'}ms · 音量 ${r.relDb ?? '--'}dB${playable ? ' · 点击试听这一音' : ''}`}
                        >
                          <span
                            className={`absolute left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform ${color} ${
                              playing ? 'ring-2 ring-[rgb(var(--acc))] scale-125' : ''
                            } ${playable && !playing ? 'hover:scale-125' : ''}`}
                            style={{ top: `${50 - pct}%` }}
                          />
                          <span className="text-xs text-[var(--faint)] tabular-nums">{r.label}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/50 px-4 py-3.5">
                <h4 className="text-sm font-semibold text-[var(--muted)] sm:text-base">近期分数曲线</h4>
                {recent.length > 0 ? (
                  <div className="mt-3 flex h-20 items-end gap-2">
                    {recent.map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-1 flex-col items-center gap-0.5"
                        title={`${h.dateKey} · ${h.score}分 (${h.grade}) · ${h.bpm} BPM · 杂音 ${h.buzzCount + h.bleedCount}`}
                      >
                        <span
                          className={`w-full max-w-6 rounded-t ${scoreBarColor(h.score)}`}
                          style={{ height: `${Math.max(16, Math.round((h.score / 100) * 56))}px` }}
                        />
                        <span className="text-xs tabular-nums text-[var(--faint)]">{h.score}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm leading-relaxed text-[var(--faint)]">完成本轮后自动记录每日曲线</p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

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
  inline?: boolean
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
  inline = false,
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
      <div className="space-y-4 p-4 sm:p-5">
        {/* 1. Header summary */}
        <div className="flex flex-wrap items-center gap-4">
          <div
            className={`flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl border-2 ${GRADE_STYLE[report.grade]}`}
          >
            <span className="text-2xl font-extrabold leading-none">{report.grade}</span>
            <span className="mt-0.5 text-xs font-semibold tabular-nums">{report.overallScore}分</span>
          </div>

          <div className="min-w-48 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold">爬格子专项评估报告</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${noiseVerdict.cls}`}
              >
                <NoiseIcon className="size-3.5" aria-hidden />
                {noiseVerdict.text}
              </span>
              <span className="rounded-full bg-[var(--sunken)] px-2 py-0.5 text-[11px] text-[var(--muted)] tabular-nums">
                {report.mode === 'free' ? '自由爬诊断' : report.mode === 'speed' ? '稳拍评估' : '跟弹体检'} · 目标 {report.bpm} BPM
                {report.actualBpm ? ` / 实测 ${report.actualBpm} BPM` : ''}
              </span>
              <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-300 tabular-nums">
                最高 {bestScore} 分
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--faint)] tabular-nums">
              共 {report.totalNotes} 音：命中 <span className="font-semibold text-emerald-500">{report.correctNotes}</span>
              {' · '}打品 <span className="font-semibold text-amber-500">{buzzCount}</span>
              {' · '}串弦 <span className="font-semibold text-amber-500">{bleedCount}</span>
              {' · '}闷音 <span className="font-semibold text-orange-500">{report.mutedNotes}</span>
              {' · '}错音 <span className="font-semibold text-red-500">{report.wrongPitchNotes}</span>
              {' · '}漏弹 {report.missedNotes}
            </p>
            {report.mode === 'free' && (
              <p className="mt-1 text-[11px] text-[var(--faint)]">
                自由爬弦品按相邻把位自动推断（等音异弦仅供参考），重点看打品/闷音/串弦与卡顿位置。
              </p>
            )}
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
              className="flex items-center gap-1 rounded-lg bg-[rgb(var(--acc))] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
            >
              <RotateCcw className="size-3.5" aria-hidden />
              再测一轮
            </button>
            {onClose && !inline && (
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

        {/* 2. Noise & Cleanliness Dedicated Card */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
              <Volume2 className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
              杂音与洁净度检测
            </h4>
            <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
              洁净音占比 <span className={cleanNoteRate >= 0.85 ? 'text-emerald-500' : 'text-amber-500'}>{Math.round(cleanNoteRate * 100)}%</span>
            </span>
          </div>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs">
              <span className="block text-[10px] text-[var(--faint)]">打品/高频杂音</span>
              <span className={`mt-0.5 block text-sm font-bold tabular-nums ${buzzCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                {buzzCount} 处
              </span>
              {buzzRows.length > 0 && (
                <span className="mt-0.5 block truncate text-[10px] text-[var(--faint)]">
                  {buzzRows.slice(0, 4).map((r) => `${6 - (r.stringIdx ?? 0)}弦${r.fret ?? ''}品`).join('、')}
                </span>
              )}
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs">
              <span className="block text-[10px] text-[var(--faint)]">串弦/邻弦余音</span>
              <span className={`mt-0.5 block text-sm font-bold tabular-nums ${bleedCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                {bleedCount} 处
              </span>
              {bleedRows.length > 0 && (
                <span className="mt-0.5 block truncate text-[10px] text-[var(--faint)]">
                  {bleedRows
                    .slice(0, 3)
                    .map((r) => `${6 - (r.stringIdx ?? 0)}弦${r.fret ?? ''}品(${r.bleedMidi ? midiToNoteName(r.bleedMidi) : '余音'})`)
                    .join('、')}
                </span>
              )}
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs">
              <span className="block text-[10px] text-[var(--faint)]">闷音/死音</span>
              <span className={`mt-0.5 block text-sm font-bold tabular-nums ${report.mutedNotes > 0 ? 'text-orange-500' : 'text-emerald-500'}`}>
                {report.mutedNotes} 处
              </span>
              <span className="mt-0.5 block text-[10px] text-[var(--faint)]">
                平均杂音比 {Math.round((spiderMetrics?.avgBuzzRatio ?? 0) * 100)}%
              </span>
            </div>
          </div>
        </div>

        {/* 3. Actionable Weak Areas to Strengthen */}
        {recommendations.length > 0 && (
          <div>
            <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
              <Target className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
              需要加强练习的区域
            </h4>
            <div className="grid gap-2.5 sm:grid-cols-2">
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
                    className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 p-3"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badgeCls}`}>
                          {rec.severity === 'high' ? '优先' : rec.severity === 'medium' ? '建议' : '进阶'}
                        </span>
                        <span className="text-xs font-bold text-[var(--text)]">{rec.title}</span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[var(--faint)]">{rec.reason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyDrill(rec)}
                      className="self-start rounded-lg bg-[rgb(var(--acc))] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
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
        <div className="rounded-xl border border-[rgb(var(--acc)/0.3)] bg-[rgb(var(--acc)/0.07)] px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[rgb(var(--acc))]">教练诊断总结</h4>
            <button
              type="button"
              onClick={() => setShowMetrics((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--text)]"
            >
              {showMetrics ? '收起详细数据' : '展开 6 维与逐音数据'}
              {showMetrics ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
            </button>
          </div>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text)]">
            {report.coaching.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
        </div>

        {showMetrics && (
          <>
            {/* 6-dimension bars */}
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {report.dimensions.map((d) => (
                <div key={d.key} className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/55 p-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium">{d.label}</span>
                    <span className="text-sm font-bold tabular-nums">{d.score}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track)]">
                    <div className={`h-full rounded-full ${scoreBarColor(d.score)}`} style={{ width: `${d.score}%` }} />
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--faint)]">{d.detail}</p>
                </div>
              ))}
            </div>

            {/* Per-finger diagnostic cards */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[var(--muted)]">左手指独立性诊断（1–4指）</h4>
                {spiderMetrics?.sameStringIoiMs !== null && spiderMetrics?.sameStringIoiMs !== undefined && (
                  <span className="text-[11px] text-[var(--faint)] tabular-nums">
                    同弦中位间隔 {spiderMetrics.sameStringIoiMs}ms
                    {spiderMetrics.crossStringIoiMs !== null ? ` · 跨弦 ${spiderMetrics.crossStringIoiMs}ms` : ''}
                  </span>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {report.fingerStats.map((f) => {
                  const weak = f.relDb !== null && f.relDb < -2.2
                  const late = f.avgTimingOffsetMs !== null && Math.abs(f.avgTimingOffsetMs) > 25
                  const noisy = (f.buzzCount ?? 0) > 0 || (f.bleedCount ?? 0) > 0
                  return (
                    <div
                      key={f.finger}
                      className={`rounded-lg border px-3 py-2 text-xs ${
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
                          <span className="block text-[10px]">杂音</span>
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
                <h4 className="mb-1.5 text-xs font-semibold text-[var(--muted)]">各组跨弦衔接耗时</h4>
                <div className="flex flex-wrap gap-1.5">
                  {spiderMetrics.crossingStats.map((c) => {
                    const slow = c.penaltyMs > 45
                    return (
                      <span
                        key={c.label}
                        className={`rounded-lg border px-2 py-1 text-[11px] tabular-nums ${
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
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--faint)]">
                  <span className="font-semibold text-[var(--muted)]">逐音偏差与杂音图（上=偏慢，下=抢拍，黄=杂音，红=错音）</span>
                  <span className="tabular-nums">峰值 ±{Math.round(maxAbsTiming)}ms</span>
                </div>
                <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--sunken)]/40 p-2">
                  <div className="relative flex h-24 min-w-max items-center gap-1.5 px-2">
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
                      return (
                        <div
                          key={r.idx}
                          className={`relative flex h-full w-6 shrink-0 flex-col items-center justify-end ${
                            r.isBoundary ? 'border-l border-dashed border-[rgb(var(--acc)/0.55)] pl-1' : ''
                          }`}
                          title={`#${r.idx + 1} ${6 - (r.stringIdx ?? 0)}弦${r.fret ?? ''}品 (${r.finger}) · ${r.noiseFlag} · 偏差 ${r.timingOffsetMs ?? '--'}ms · 音量 ${r.relDb ?? '--'}dB`}
                        >
                          <span
                            className={`absolute left-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${color}`}
                            style={{ top: `${50 - pct}%` }}
                          />
                          <span className="text-[9px] text-[var(--faint)] tabular-nums">{r.label}</span>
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
                    {recent.map((h) => (
                      <div
                        key={h.id}
                        className="flex flex-1 flex-col items-center gap-0.5"
                        title={`${h.dateKey} · ${h.score}分 (${h.grade}) · ${h.bpm} BPM · 杂音 ${h.buzzCount + h.bleedCount}`}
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
                  <p className="mt-2 text-xs text-[var(--faint)]">完成本轮后自动记录每日曲线</p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

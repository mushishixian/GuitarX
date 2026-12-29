import { Crosshair } from 'lucide-react'

import type { EvalReport, NoteEvalRow } from '@/beginner/evaluation'
import { midiToNoteName } from '@/beginner/lessons'

interface FretboardHeatmapProps {
  report: EvalReport
  startFret: number
  onDrillString?: (stringIdx: number) => void
  fullNeck?: boolean
}

const STRING_ORDER = [5, 4, 3, 2, 1, 0] as const // top 1弦 (e) -> bottom 6弦 (E)
const STRING_TAG = ['E', 'A', 'D', 'G', 'B', 'e'] as const
const FINGERS = ['1指', '2指', '3指', '4指'] as const

function cellStyle(rows: NoteEvalRow[]): { cls: string; label: string; sub: string } {
  if (rows.length === 0) {
    return {
      cls: 'border-[var(--border)] bg-[var(--sunken)]/35 text-[var(--ghost)]',
      label: '—',
      sub: '未练',
    }
  }
  const hasMissed = rows.some((r) => r.noiseFlag === 'missed')
  const hasWrong = rows.some((r) => r.noiseFlag === 'wrong')
  const hasMuted = rows.some((r) => r.noiseFlag === 'muted')
  const hasBuzz = rows.some((r) => r.noiseFlag === 'buzz')
  const hasBleed = rows.some((r) => r.noiseFlag === 'bleed')

  if (hasWrong) {
    return {
      cls: 'border-red-500/50 bg-red-500/15 text-red-600 dark:text-red-300',
      label: '错音',
      sub: `${rows[0].fret ?? ''}品`,
    }
  }
  if (hasMissed) {
    return {
      cls: 'border-red-500/40 bg-red-500/10 text-red-500',
      label: '漏弹',
      sub: `${rows[0].fret ?? ''}品`,
    }
  }
  if (hasMuted) {
    return {
      cls: 'border-orange-500/50 bg-orange-500/15 text-orange-600 dark:text-orange-300',
      label: '闷音',
      sub: `${rows[0].fret ?? ''}品`,
    }
  }
  if (hasBuzz) {
    return {
      cls: 'border-amber-500/60 bg-amber-500/20 text-amber-700 dark:text-amber-300',
      label: '打品',
      sub: `${Math.round(Math.max(...rows.map((r) => (r.buzzRatio ?? 0) * 100)))}%`,
    }
  }
  if (hasBleed) {
    const offender = rows.find((r) => r.bleedMidi !== null && r.bleedMidi !== undefined)?.bleedMidi
    return {
      cls: 'border-amber-400/60 bg-amber-400/15 text-amber-700 dark:text-amber-200',
      label: '串弦',
      sub: offender !== undefined && offender !== null ? midiToNoteName(offender) : '余音',
    }
  }
  const avgClarity = rows.reduce((a, r) => a + (r.clarity ?? 0), 0) / rows.length
  return {
    cls: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    label: '干净',
    sub: avgClarity > 0 ? `${Math.round(avgClarity * 100)}%` : 'OK',
  }
}

function stringScoreBadge(score: number): string {
  if (score >= 85) return 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/12'
  if (score >= 70) return 'text-sky-600 dark:text-sky-300 bg-sky-500/12'
  if (score >= 55) return 'text-amber-600 dark:text-amber-300 bg-amber-500/15'
  return 'text-red-600 dark:text-red-300 bg-red-500/15'
}

export default function FretboardHeatmap({
  report,
  startFret,
  onDrillString,
  fullNeck,
}: FretboardHeatmapProps) {
  const stringStats = report.metrics.kind === 'spider' ? report.metrics.stringStats : []
  const statByString = new Map(stringStats.map((s) => [s.stringIdx, s]))
  const rowFrets = report.rows
    .map((r) => r.fret)
    .filter((f): f is number => typeof f === 'number')
  const fretSpan = rowFrets.length ? Math.max(...rowFrets) - Math.min(...rowFrets) + 1 : 0
  const isFullNeck = Boolean(fullNeck) || fretSpan > 4

  if (isFullNeck) {
    const allFrets = Array.from({ length: 12 }, (_, i) => i + 1)
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/35 p-4 sm:p-5">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-[var(--text)] sm:text-base">指板薄弱区热力图（全指板 1弦→6弦 × 1–12品）</h4>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--faint)] sm:text-sm">一眼定位哪根弦、哪个品格容易打品、串弦或闷音</p>
            <span className="mt-1.5 inline-flex rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">← 琴头（低品） · 琴体（高品）→</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--faint)]">
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-emerald-500/70" />干净</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-amber-500/80" />打品/串弦</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-orange-500/80" />闷音</span>
            <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-red-500/80" />错音/漏弹</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[960px] space-y-2">
            <div className="grid grid-cols-[72px_repeat(12,minmax(52px,1fr))_150px] items-center gap-2 px-1.5 text-xs font-semibold text-[var(--faint)]">
              <span>琴弦</span>
              {allFrets.map((f) => (
                <span key={f} className="text-center tabular-nums">{f}品</span>
              ))}
              <span className="text-right">健康分 / 单练</span>
            </div>

            {STRING_ORDER.map((sIdx) => {
              const stat = statByString.get(sIdx)
              const hasString = stat !== undefined
              return (
                <div
                  key={sIdx}
                  className={`grid grid-cols-[72px_repeat(12,minmax(52px,1fr))_150px] items-center gap-2 ${
                    hasString ? '' : 'opacity-45'
                  }`}
                >
                  <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-2.5 text-sm font-bold">
                    <span>{6 - sIdx}弦</span>
                    <span className="text-xs font-normal text-[var(--faint)]">{STRING_TAG[sIdx]}</span>
                  </div>

                  {allFrets.map((fret) => {
                    const matched = report.rows.filter((r) => r.stringIdx === sIdx && r.fret === fret)
                    const st = cellStyle(matched)
                    const tooltip = matched.length
                      ? matched
                          .map(
                            (r) =>
                              `${6 - sIdx}弦${r.fret ?? fret}品 (${r.finger}) · ${st.label}` +
                              ` · 清晰度 ${r.clarity !== null ? Math.round(r.clarity * 100) + '%' : '--'}` +
                              ` · 音量 ${r.relDb !== null ? (r.relDb > 0 ? '+' : '') + r.relDb + 'dB' : '--'}` +
                              ` · 偏差 ${r.timingOffsetMs !== null ? (r.timingOffsetMs > 0 ? '+' : '') + r.timingOffsetMs + 'ms' : '--'}` +
                              (r.buzzRatio ? ` · 杂音比 ${Math.round(r.buzzRatio * 100)}%` : ''),
                          )
                          .join('\n')
                      : `${6 - sIdx}弦 ${fret}品 未包含在本轮练习中`
                    return (
                      <div
                        key={fret}
                        title={tooltip}
                        className={`flex flex-col items-center justify-center rounded-lg border px-1.5 py-2 text-center transition-colors sm:py-2.5 ${st.cls} ${fret === 1 ? 'border-l-2 border-l-[var(--nut-fill)]' : ''}`}
                      >
                        <span className="text-xs font-bold leading-tight">{st.label}</span>
                        <span className="mt-1 text-[11px] leading-tight opacity-85 tabular-nums">{st.sub}</span>
                      </div>
                    )
                  })}

                  <div className="flex items-center justify-end gap-2">
                    {stat ? (
                      <>
                        <span className={`rounded-md px-2.5 py-1.5 text-xs font-bold tabular-nums ${stringScoreBadge(stat.score)}`}>
                          {stat.score}分
                        </span>
                        {onDrillString && (
                          <button
                            type="button"
                            onClick={() => onDrillString(sIdx)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))]"
                            title={`单独循环强化 ${6 - sIdx}弦`}
                          >
                            <Crosshair className="size-3.5" aria-hidden />
                            单练
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="text-xs text-[var(--ghost)]">未测</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/35 p-4 sm:p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[var(--text)] sm:text-base">指板薄弱区热力图（1弦→6弦 × 1–4指）</h4>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--faint)] sm:text-sm">一眼定位哪根弦、哪个品格容易打品、串弦或闷音</p>
          <span className="mt-1.5 inline-flex rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">← 琴头（低品） · 琴体（高品）→</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--faint)]">
          <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-emerald-500/70" />干净</span>
          <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-amber-500/80" />打品/串弦</span>
          <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-orange-500/80" />闷音</span>
          <span className="inline-flex items-center gap-1"><span className="size-2.5 rounded-sm bg-red-500/80" />错音/漏弹</span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[560px] space-y-2">
          {/* Header row */}
          <div className="grid grid-cols-[72px_repeat(4,minmax(0,1fr))_150px] items-center gap-2 px-1.5 text-xs font-semibold text-[var(--faint)]">
            <span>琴弦</span>
            {FINGERS.map((f, idx) => (
              <span key={f} className="text-center tabular-nums">
                {f} · {startFret + idx}品
              </span>
            ))}
            <span className="text-right">健康分 / 单练</span>
          </div>

          {/* 6 strings */}
          {STRING_ORDER.map((sIdx) => {
            const stat = statByString.get(sIdx)
            const hasString = stat !== undefined
            return (
              <div
                key={sIdx}
                className={`grid grid-cols-[72px_repeat(4,minmax(0,1fr))_150px] items-center gap-2 ${
                  hasString ? '' : 'opacity-45'
                }`}
              >
                <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-2.5 text-sm font-bold">
                  <span>{6 - sIdx}弦</span>
                  <span className="text-xs font-normal text-[var(--faint)]">{STRING_TAG[sIdx]}</span>
                </div>

                {FINGERS.map((f, idx) => {
                  const matched = report.rows.filter((r) => r.stringIdx === sIdx && r.finger === f)
                  const st = cellStyle(matched)
                  const tooltip = matched.length
                    ? matched
                        .map(
                          (r) =>
                            `${6 - sIdx}弦${r.fret ?? ''}品 (${f}) · ${st.label}` +
                            ` · 清晰度 ${r.clarity !== null ? Math.round(r.clarity * 100) + '%' : '--'}` +
                            ` · 音量 ${r.relDb !== null ? (r.relDb > 0 ? '+' : '') + r.relDb + 'dB' : '--'}` +
                            ` · 偏差 ${r.timingOffsetMs !== null ? (r.timingOffsetMs > 0 ? '+' : '') + r.timingOffsetMs + 'ms' : '--'}` +
                            (r.buzzRatio ? ` · 杂音比 ${Math.round(r.buzzRatio * 100)}%` : ''),
                        )
                        .join('\n')
                    : `${6 - sIdx}弦 ${f} 未包含在本轮练习中`
                  return (
                    <div
                      key={f}
                      title={tooltip}
                      className={`flex flex-col items-center justify-center rounded-lg border px-2 py-3 text-center transition-colors sm:py-3.5 ${st.cls} ${startFret === 1 && idx === 0 ? 'border-l-2 border-l-[var(--nut-fill)]' : ''}`}
                    >
                      <span className="text-xs font-bold leading-tight sm:text-sm">{st.label}</span>
                      <span className="mt-1 text-[11px] leading-tight opacity-85 tabular-nums sm:text-xs">{st.sub}</span>
                    </div>
                  )
                })}

                <div className="flex items-center justify-end gap-2">
                  {stat ? (
                    <>
                      <span className={`rounded-md px-2.5 py-1.5 text-xs font-bold tabular-nums ${stringScoreBadge(stat.score)}`}>
                        {stat.score}分
                      </span>
                      {onDrillString && (
                        <button
                          type="button"
                          onClick={() => onDrillString(sIdx)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))]"
                          title={`单独循环强化 ${6 - sIdx}弦`}
                        >
                          <Crosshair className="size-3.5" aria-hidden />
                          单练
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-[var(--ghost)]">未测</span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

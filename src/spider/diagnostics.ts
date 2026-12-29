/**
 * Pure diagnostics, targeted weak-zone recommendations, and daily check-in
 * statistics for the standalone Spider Walk (每日爬格子) module.
 *
 * Kept free of DOM / localStorage imports so it runs directly in Node tests.
 */
import type { EvalReport, GradeLetter } from '../beginner/evaluation.ts'
import type { SpiderPatternId } from '../beginner/lessons.ts'

export type StringScopeId = 'all' | 'low' | 'mid' | 'high' | 'custom'

export const STRING_SCOPE_PRESETS: Record<Exclude<StringScopeId, 'custom'>, { label: string; strings: number[] }> = {
  all: { label: '全部 6–1弦', strings: [0, 1, 2, 3, 4, 5] },
  low: { label: '低音 6–4弦', strings: [0, 1, 2] },
  mid: { label: '中音 5–2弦', strings: [1, 2, 3, 4] },
  high: { label: '高音 3–1弦', strings: [3, 4, 5] },
}

export interface SpiderDrillConfig {
  pattern: SpiderPatternId
  startFret: number
  subdivision: 'quarter' | 'eighth'
  bpm: number
  stringScope: StringScopeId
  customStrings?: number[]
  enableLoop?: boolean
  fullNeck?: boolean
}

export interface DrillAcceptanceCriteria {
  label: string
  category: WeakAreaRecommendation['category'] | 'manual'
  minScore: number
  minCleanRate: number
  maxBuzz?: number
  maxBleed?: number
  maxMuted?: number
  targetBpm?: number
  maxCrossingPenaltyMs?: number
  maxWeakFingerRelDb?: number
  targetFinger?: string
  requiredPasses: number
  summary: string
}

export interface DrillCriterionCheck {
  key: string
  label: string
  targetText: string
  actualText: string
  passed: boolean
}

export interface DrillEvaluationResult {
  label: string
  passed: boolean
  checks: DrillCriterionCheck[]
  consecutivePasses: number
  requiredPasses: number
  graduated: boolean
  summary: string
}

export interface TodayReviewSummary {
  dateKey: string
  runs: SpiderRunRecord[]
  totalRuns: number
  dailyGoal: number
  goalDone: boolean
  bestScore: number | null
  avgScore: number | null
  avgCleanRate: number | null
  totalBuzz: number
  totalBleed: number
  totalMuted: number
  drillRunsCount: number
  drillPassedCount: number
  drillGraduatedCount: number
  scoreDelta: number | null
}

export interface WeakAreaRecommendation {
  id: string
  severity: 'high' | 'medium' | 'low'
  category: 'buzz' | 'bleed' | 'string' | 'finger' | 'crossing' | 'rhythm'
  title: string
  reason: string
  actionLabel: string
  drill: {
    pattern: SpiderPatternId
    startFret: number
    stringScope: StringScopeId
    customStrings?: number[]
    bpmDelta: number
    enableLoop: boolean
    fullNeck?: boolean
  }
  acceptance: DrillAcceptanceCriteria
}

export interface SpiderRunRecord {
  id: string
  evaluatedAt: number
  dateKey: string // local YYYY-MM-DD
  pattern: SpiderPatternId
  startFret: number
  subdivision: 'quarter' | 'eighth'
  stringScope: StringScopeId
  customStrings?: number[]
  fullNeck?: boolean
  mode: 'follow' | 'speed' | 'free'
  bpm: number
  actualBpm: number | null
  score: number
  grade: GradeLetter
  buzzCount: number
  bleedCount: number
  mutedCount: number
  wrongCount: number
  cleanNoteRate: number
  totalNotes: number
  stringScores: Array<{ stringIdx: number; score: number; buzzCount: number; bleedCount: number }>
  fingerStats: Array<{ finger: string; hitRate: number; relDb: number | null; buzzCount: number }>
  weakestCrossing: { fromStringIdx: number; toStringIdx: number; label: string; penaltyMs: number } | null
  drillLabel?: string
  drillPassed?: boolean
  drillGraduated?: boolean
  drillProgress?: string
  drillChecks?: DrillCriterionCheck[]
}

export interface DailySpiderStats {
  todayKey: string
  todayRuns: number
  dailyGoal: number
  streakDays: number
  todayBestScore: number | null
  todayAvgCleanRate: number | null
  bestCleanBpm: number | null
  last14Days: Array<{ dateKey: string; label: string; count: number; bestScore: number | null; isToday: boolean }>
}

export interface CumulativeWeakSummary {
  runCount: number
  overallCleanRate: number | null
  totalBuzz: number
  totalBleed: number
  strings: Array<{
    stringIdx: number
    label: string
    avgScore: number
    buzzTotal: number
    bleedTotal: number
    samples: number
  }>
  fingers: Array<{
    finger: string
    avgHitRate: number
    avgRelDb: number | null
    buzzTotal: number
    samples: number
  }>
  topWeakStrings: number[]
  weakestFinger: string | null
  recommendedDrill: WeakAreaRecommendation['drill'] | null
  recommendedAcceptance: DrillAcceptanceCriteria | null
  summaryText: string
}

export function todayDateKey(nowMs = Date.now()): string {
  const d = new Date(nowMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + delta)
  return todayDateKey(dt.getTime())
}

function uniqueSorted(arr: number[]): number[] {
  return [...new Set(arr.filter((s) => s >= 0 && s <= 5))].sort((a, b) => a - b)
}

export function formatAcceptanceSummary(c: Omit<DrillAcceptanceCriteria, 'summary'>): string {
  const parts: string[] = [
    `分数 ≥${c.minScore}`,
    `干净率 ≥${Math.round(c.minCleanRate * 100)}%`,
  ]
  if (c.maxBuzz !== undefined) parts.push(c.maxBuzz === 0 ? '打品 =0' : `打品 ≤${c.maxBuzz}`)
  if (c.maxBleed !== undefined) parts.push(c.maxBleed === 0 ? '串弦 =0' : `串弦 ≤${c.maxBleed}`)
  if (c.maxMuted !== undefined) parts.push(c.maxMuted === 0 ? '闷音 =0' : `闷音 ≤${c.maxMuted}`)
  if (c.maxCrossingPenaltyMs !== undefined) parts.push(`慢跨弦 ≤${c.maxCrossingPenaltyMs}ms`)
  if (c.maxWeakFingerRelDb !== undefined) {
    parts.push(`${c.targetFinger ?? '弱指'} ≥${c.maxWeakFingerRelDb}dB`)
  }
  if (c.targetBpm !== undefined) parts.push(`速度 ≥${c.targetBpm} BPM`)
  parts.push(`连过 ${c.requiredPasses} 轮`)
  return parts.join(' · ')
}

function makeAcceptance(
  c: Omit<DrillAcceptanceCriteria, 'summary'>,
): DrillAcceptanceCriteria {
  return { ...c, summary: formatAcceptanceSummary(c) }
}

export function buildStringDrillAcceptance(stringIdx: number, bpm: number): DrillAcceptanceCriteria {
  return makeAcceptance({
    label: `${6 - stringIdx}弦单弦循环强化`,
    category: 'string',
    minScore: 82,
    minCleanRate: 0.9,
    maxBuzz: 0,
    maxMuted: 0,
    targetBpm: bpm,
    requiredPasses: 2,
  })
}

export function evaluateDrillAcceptance(
  report: EvalReport,
  criteria: DrillAcceptanceCriteria,
  prevConsecutivePasses = 0,
): DrillEvaluationResult {
  const spiderMetrics = report.metrics.kind === 'spider' ? report.metrics : null
  const checks: DrillCriterionCheck[] = []

  checks.push({
    key: 'score',
    label: '分数',
    targetText: `≥${criteria.minScore}分`,
    actualText: `${report.overallScore}分`,
    passed: report.overallScore >= criteria.minScore,
  })

  const cleanRate = spiderMetrics?.cleanNoteRate ?? 1
  checks.push({
    key: 'cleanRate',
    label: '干净率',
    targetText: `≥${Math.round(criteria.minCleanRate * 100)}%`,
    actualText: `${Math.round(cleanRate * 100)}%`,
    passed: cleanRate >= criteria.minCleanRate,
  })

  if (criteria.maxBuzz !== undefined) {
    const actual = spiderMetrics?.buzzCount ?? 0
    checks.push({
      key: 'buzz',
      label: '打品',
      targetText: criteria.maxBuzz === 0 ? '=0' : `≤${criteria.maxBuzz}`,
      actualText: `${actual}`,
      passed: actual <= criteria.maxBuzz,
    })
  }

  if (criteria.maxBleed !== undefined) {
    const actual = spiderMetrics?.bleedCount ?? 0
    checks.push({
      key: 'bleed',
      label: '串弦',
      targetText: criteria.maxBleed === 0 ? '=0' : `≤${criteria.maxBleed}`,
      actualText: `${actual}`,
      passed: actual <= criteria.maxBleed,
    })
  }

  if (criteria.maxMuted !== undefined) {
    const actual = report.mutedNotes
    checks.push({
      key: 'muted',
      label: '闷音',
      targetText: criteria.maxMuted === 0 ? '=0' : `≤${criteria.maxMuted}`,
      actualText: `${actual}`,
      passed: actual <= criteria.maxMuted,
    })
  }

  if (criteria.maxCrossingPenaltyMs !== undefined) {
    const actual = spiderMetrics?.worstCrossing?.penaltyMs ?? 0
    checks.push({
      key: 'crossing',
      label: '慢跨弦耗时',
      targetText: `≤${criteria.maxCrossingPenaltyMs}ms`,
      actualText: `${actual}ms`,
      passed: actual <= criteria.maxCrossingPenaltyMs,
    })
  }

  if (criteria.maxWeakFingerRelDb !== undefined) {
    const fingerLabel = criteria.targetFinger ?? '弱指'
    const stat = criteria.targetFinger
      ? report.fingerStats.find((f) => f.finger === criteria.targetFinger)
      : [...report.fingerStats]
          .filter((f) => f.relDb !== null)
          .sort((a, b) => (a.relDb ?? 0) - (b.relDb ?? 0))[0]
    const relDb = stat?.relDb ?? null
    checks.push({
      key: 'weakFinger',
      label: `${fingerLabel}音量`,
      targetText: `≥${criteria.maxWeakFingerRelDb}dB`,
      actualText: relDb !== null ? `${relDb}dB` : '无数据',
      passed: relDb !== null && relDb >= criteria.maxWeakFingerRelDb,
    })
  }

  if (criteria.targetBpm !== undefined) {
    const actualBpm = report.mode === 'free' ? (report.actualBpm ?? report.bpm) : report.bpm
    checks.push({
      key: 'bpm',
      label: '速度',
      targetText: `≥${criteria.targetBpm} BPM`,
      actualText: `${actualBpm} BPM`,
      passed: actualBpm >= criteria.targetBpm,
    })
  }

  const passed = checks.every((c) => c.passed)
  const consecutivePasses = passed ? prevConsecutivePasses + 1 : 0
  const graduated = consecutivePasses >= criteria.requiredPasses
  let summary: string
  if (graduated) {
    summary = `已过关！「${criteria.label}」已连续 ${consecutivePasses}/${criteria.requiredPasses} 轮达标`
  } else if (passed) {
    summary = `本轮达标（${consecutivePasses}/${criteria.requiredPasses}）：「${criteria.label}」还差 ${criteria.requiredPasses - consecutivePasses} 轮连续达标即可过关`
  } else {
    const failedLabels = checks.filter((c) => !c.passed).map((c) => c.label)
    summary = `未达标：${failedLabels.length > 0 ? `${failedLabels.join('、')}未满足` : '未满足验收标准'}，连续达标清零，继续强化「${criteria.label}」`
  }

  return {
    label: criteria.label,
    passed,
    checks,
    consecutivePasses,
    requiredPasses: criteria.requiredPasses,
    graduated,
    summary,
  }
}

export function formatRunTime(evaluatedAt: number): string {
  const d = new Date(evaluatedAt)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function computeTodayReview(
  history: readonly SpiderRunRecord[],
  dailyGoal = 3,
  nowMs = Date.now(),
): TodayReviewSummary {
  const dateKey = todayDateKey(nowMs)
  const goal = Math.max(1, dailyGoal)
  const runs = history
    .filter((r) => r.dateKey === dateKey)
    .sort((a, b) => b.evaluatedAt - a.evaluatedAt)

  const bestScore = runs.length ? Math.max(...runs.map((r) => r.score)) : null
  const avgScore = runs.length
    ? Math.round(runs.reduce((a, r) => a + r.score, 0) / runs.length)
    : null
  const avgCleanRate = runs.length
    ? Math.round((runs.reduce((a, r) => a + r.cleanNoteRate, 0) / runs.length) * 1000) / 1000
    : null
  const scoreDelta =
    runs.length >= 2 ? runs[0].score - runs[runs.length - 1].score : null

  return {
    dateKey,
    runs,
    totalRuns: runs.length,
    dailyGoal: goal,
    goalDone: runs.length >= goal,
    bestScore,
    avgScore,
    avgCleanRate,
    totalBuzz: runs.reduce((a, r) => a + r.buzzCount, 0),
    totalBleed: runs.reduce((a, r) => a + r.bleedCount, 0),
    totalMuted: runs.reduce((a, r) => a + r.mutedCount, 0),
    drillRunsCount: runs.filter(
      (r) =>
        r.drillLabel !== undefined ||
        r.drillPassed !== undefined ||
        r.drillGraduated !== undefined ||
        r.drillProgress !== undefined ||
        r.drillChecks !== undefined,
    ).length,
    drillPassedCount: runs.filter((r) => r.drillPassed === true).length,
    drillGraduatedCount: runs.filter((r) => r.drillGraduated === true).length,
    scoreDelta,
  }
}

export function reportToRunRecord(
  report: EvalReport,
  config: {
    pattern: SpiderPatternId
    startFret: number
    subdivision: 'quarter' | 'eighth'
    stringScope: StringScopeId
    customStrings?: number[]
    fullNeck?: boolean
  },
  drillMeta?: {
    drillLabel?: string
    drillPassed?: boolean
    drillGraduated?: boolean
    drillProgress?: string
    drillChecks?: DrillCriterionCheck[]
  },
): SpiderRunRecord {
  const spiderMetrics = report.metrics.kind === 'spider' ? report.metrics : null
  const dateKey = todayDateKey(report.evaluatedAt)
  return {
    id: `sp_${report.evaluatedAt}_${Math.random().toString(36).slice(2, 7)}`,
    evaluatedAt: report.evaluatedAt,
    dateKey,
    pattern: config.pattern,
    startFret: config.startFret,
    subdivision: config.subdivision,
    stringScope: config.stringScope,
    customStrings: config.customStrings ? [...config.customStrings] : undefined,
    fullNeck: config.fullNeck ? true : undefined,
    mode: report.mode,
    bpm: report.bpm,
    actualBpm: report.actualBpm,
    score: report.overallScore,
    grade: report.grade,
    buzzCount: spiderMetrics?.buzzCount ?? 0,
    bleedCount: spiderMetrics?.bleedCount ?? 0,
    mutedCount: report.mutedNotes,
    wrongCount: report.wrongPitchNotes,
    cleanNoteRate: spiderMetrics?.cleanNoteRate ?? 1,
    totalNotes: report.totalNotes,
    stringScores: (spiderMetrics?.stringStats ?? []).map((s) => ({
      stringIdx: s.stringIdx,
      score: s.score,
      buzzCount: s.buzzCount,
      bleedCount: s.bleedCount,
    })),
    fingerStats: report.fingerStats.map((f) => ({
      finger: f.finger,
      hitRate: f.hitRate,
      relDb: f.relDb,
      buzzCount: f.buzzCount ?? 0,
    })),
    weakestCrossing: spiderMetrics?.worstCrossing
      ? {
          fromStringIdx: spiderMetrics.worstCrossing.fromStringIdx,
          toStringIdx: spiderMetrics.worstCrossing.toStringIdx,
          label: spiderMetrics.worstCrossing.label,
          penaltyMs: spiderMetrics.worstCrossing.penaltyMs,
        }
      : null,
    ...(drillMeta?.drillLabel !== undefined ? { drillLabel: drillMeta.drillLabel } : {}),
    ...(drillMeta?.drillPassed !== undefined ? { drillPassed: drillMeta.drillPassed } : {}),
    ...(drillMeta?.drillGraduated !== undefined ? { drillGraduated: drillMeta.drillGraduated } : {}),
    ...(drillMeta?.drillProgress !== undefined ? { drillProgress: drillMeta.drillProgress } : {}),
    ...(drillMeta?.drillChecks !== undefined
      ? { drillChecks: drillMeta.drillChecks.map((c) => ({ ...c })) }
      : {}),
  }
}

export function buildSpiderRecommendations(
  report: EvalReport,
  currentConfig: { pattern: SpiderPatternId; startFret: number; bpm: number; fullNeck?: boolean },
): WeakAreaRecommendation[] {
  if (report.metrics.kind !== 'spider') return []
  const m = report.metrics
  const recs: WeakAreaRecommendation[] = []
  const isFullNeck = Boolean(currentConfig.fullNeck)
  const neckStartForFret = (fret: number | null | undefined): number => {
    if (fret === null || fret === undefined) return currentConfig.startFret
    if (fret <= 4) return 1
    if (fret <= 8) return 5
    return 9
  }
  const firstProblemFret = (
    flags: Array<NonNullable<EvalReport['rows'][number]['noiseFlag']>>,
    stringIdxs?: number[],
  ): number | undefined => {
    const row = report.rows.find(
      (r) =>
        r.fret !== null &&
        r.fret !== undefined &&
        r.noiseFlag !== undefined &&
        flags.includes(r.noiseFlag) &&
        (stringIdxs === undefined || (r.stringIdx !== undefined && stringIdxs.includes(r.stringIdx))),
    )
    return row?.fret
  }
  const targetedStartFret = (
    flags: Array<NonNullable<EvalReport['rows'][number]['noiseFlag']>>,
    stringIdxs?: number[],
  ): number =>
    isFullNeck ? neckStartForFret(firstProblemFret(flags, stringIdxs) ?? firstProblemFret(flags)) : currentConfig.startFret

  // 1. Fret buzz / mute hotspot strings
  const buzzHotStrings = m.stringStats
    .filter((s) => s.buzzCount > 0 || s.mutedCount > 0)
    .sort((a, b) => (b.buzzCount + b.mutedCount) - (a.buzzCount + a.mutedCount))
  if (buzzHotStrings.length > 0) {
    const targetStrings = uniqueSorted(buzzHotStrings.slice(0, 2).map((s) => s.stringIdx))
    const labels = targetStrings.map((s) => `${6 - s}弦`).join('、')
    recs.push({
      id: 'rec-buzz',
      severity: m.buzzCount >= 3 || report.mutedNotes >= 2 ? 'high' : 'medium',
      category: 'buzz',
      title: `消除打品/闷音：${labels}`,
      reason: `发现 ${m.buzzCount} 处打品杂音、${report.mutedNotes} 处闷音，建议降速单练这两根弦，指尖贴品格右端紧贴靠琴体一侧品丝内侧垂直按实。`,
      actionLabel: `强化 ${labels}`,
      drill: {
        pattern: '1234-up',
        startFret: targetedStartFret(['buzz', 'muted'], targetStrings),
        stringScope: 'custom',
        customStrings: targetStrings,
        bpmDelta: -10,
        enableLoop: true,
        fullNeck: false,
      },
      acceptance: makeAcceptance({
        label: `消除打品/闷音：${labels}`,
        category: 'buzz',
        minScore: 82,
        minCleanRate: 0.9,
        maxBuzz: 0,
        maxMuted: 0,
        requiredPasses: 2,
      }),
    })
  }

  // 2. String bleed / unmuted neighbor strings
  if (m.bleedCount > 0) {
    const bleedStrings = m.stringStats
      .filter((s) => s.bleedCount > 0)
      .sort((a, b) => b.bleedCount - a.bleedCount)
      .slice(0, 2)
      .map((s) => s.stringIdx)
    const pair = bleedStrings.length > 0
      ? uniqueSorted([Math.max(0, bleedStrings[0] - 1), bleedStrings[0], ...(bleedStrings[1] !== undefined ? [bleedStrings[1]] : [])]).slice(0, 2)
      : [0, 1]
    recs.push({
      id: 'rec-bleed',
      severity: m.bleedCount >= 3 ? 'high' : 'medium',
      category: 'bleed',
      title: `加强护弦止音（${m.bleedCount} 处串弦）`,
      reason: '换弦后前一根低音弦或空弦仍在共鸣，建议慢速练习右手掌根轻靠低音弦止音。',
      actionLabel: '止音专项练',
      drill: {
        pattern: currentConfig.pattern,
        startFret: targetedStartFret(['bleed'], pair),
        stringScope: 'custom',
        customStrings: pair,
        bpmDelta: -8,
        enableLoop: true,
        fullNeck: false,
      },
      acceptance: makeAcceptance({
        label: '加强护弦止音',
        category: 'bleed',
        minScore: 80,
        minCleanRate: 0.9,
        maxBleed: 0,
        requiredPasses: 2,
      }),
    })
  }

  // 3. Worst cross-string transition
  if (m.worstCrossing && m.worstCrossing.penaltyMs > 40) {
    const pair = [m.worstCrossing.fromStringIdx, m.worstCrossing.toStringIdx]
    const crossingRow = report.rows.find(
      (r, i) =>
        i > 0 &&
        report.rows[i - 1].stringIdx === m.worstCrossing!.fromStringIdx &&
        r.stringIdx === m.worstCrossing!.toStringIdx,
    )
    recs.push({
      id: 'rec-crossing',
      severity: m.worstCrossing.penaltyMs > 80 ? 'high' : 'medium',
      category: 'crossing',
      title: `打通换弦卡点：${m.worstCrossing.label}`,
      reason: `该处换弦比同弦中位慢了 ${m.worstCrossing.penaltyMs}ms，单开双弦循环可快速消除停顿。`,
      actionLabel: `循环 ${m.worstCrossing.label}`,
      drill: {
        pattern: currentConfig.pattern === '1234-round' ? '1234-up' : currentConfig.pattern,
        startFret: isFullNeck ? neckStartForFret(crossingRow?.fret) : currentConfig.startFret,
        stringScope: 'custom',
        customStrings: pair,
        bpmDelta: -5,
        enableLoop: true,
        fullNeck: false,
      },
      acceptance: makeAcceptance({
        label: `打通换弦卡点：${m.worstCrossing.label}`,
        category: 'crossing',
        minScore: 80,
        minCleanRate: 0.85,
        maxCrossingPenaltyMs: 45,
        requiredPasses: 2,
      }),
    })
  }

  // 4. Weakest left-hand finger drill
  const weakestFingerObj = report.fingerStats.find((f) => f.finger === m.weakestFinger)
  const weakFingerBuzz = [...report.fingerStats]
    .filter((f) => (f.buzzCount ?? 0) > 0)
    .sort((a, b) => (b.buzzCount ?? 0) - (a.buzzCount ?? 0))[0]
  if (weakestFingerObj && (weakestFingerObj.relDb !== null && weakestFingerObj.relDb < -2.0)) {
    const drillPattern: SpiderPatternId =
      weakestFingerObj.finger === '4指'
        ? '1423-pinky'
        : weakestFingerObj.finger === '3指'
          ? '1243-ring-pinky'
          : '1324-cross'
    recs.push({
      id: 'rec-finger',
      severity: weakestFingerObj.relDb < -3.5 ? 'high' : 'medium',
      category: 'finger',
      title: `强化弱指：${weakestFingerObj.label}`,
      reason: `${weakestFingerObj.label}平均音量低于中位数 ${Math.abs(weakestFingerObj.relDb)} dB，建议切到针对性指序降速练颗粒感。`,
      actionLabel: `切到 ${drillPattern.split('-')[0]} 强化`,
      drill: {
        pattern: drillPattern,
        startFret: isFullNeck
          ? neckStartForFret(report.rows.find((r) => r.finger === weakestFingerObj.finger)?.fret)
          : Math.min(7, currentConfig.startFret),
        stringScope: 'all',
        bpmDelta: -10,
        enableLoop: false,
        fullNeck: false,
      },
      acceptance: makeAcceptance({
        label: `强化弱指：${weakestFingerObj.label}`,
        category: 'finger',
        minScore: 80,
        minCleanRate: 0.85,
        maxWeakFingerRelDb: -2.0,
        targetFinger: weakestFingerObj.finger,
        requiredPasses: 2,
      }),
    })
  } else if (weakFingerBuzz && (weakFingerBuzz.buzzCount ?? 0) >= 2) {
    const drillPattern: SpiderPatternId =
      weakFingerBuzz.finger === '4指'
        ? '1423-pinky'
        : weakFingerBuzz.finger === '3指'
          ? '1243-ring-pinky'
          : '1324-cross'
    recs.push({
      id: 'rec-finger-buzz',
      severity: 'medium',
      category: 'finger',
      title: `稳固 ${weakFingerBuzz.label} 按品`,
      reason: `${weakFingerBuzz.label}出现了 ${weakFingerBuzz.buzzCount} 次打品/杂音，切到专项指序刻意把指尖立起贴紧品丝。`,
      actionLabel: '切到弱指专项',
      drill: {
        pattern: drillPattern,
        startFret: isFullNeck
          ? neckStartForFret(
              report.rows.find((r) => r.finger === weakFingerBuzz.finger && r.noiseFlag === 'buzz')?.fret ??
                firstProblemFret(['buzz', 'muted']),
            )
          : currentConfig.startFret,
        stringScope: 'all',
        bpmDelta: -8,
        enableLoop: false,
        fullNeck: false,
      },
      acceptance: makeAcceptance({
        label: `稳固 ${weakFingerBuzz.label} 按品`,
        category: 'finger',
        minScore: 82,
        minCleanRate: 0.9,
        maxBuzz: 0,
        requiredPasses: 2,
      }),
    })
  }

  // 5. Lowest-scoring string area (if not already covered)
  const lowString = [...m.stringStats].sort((a, b) => a.score - b.score)[0]
  if (lowString && lowString.score < 78 && !recs.some((r) => r.category === 'buzz')) {
    const neighbor = lowString.stringIdx < 5 ? lowString.stringIdx + 1 : Math.max(0, lowString.stringIdx - 1)
    const pair = uniqueSorted([lowString.stringIdx, neighbor])
    recs.push({
      id: 'rec-string',
      severity: lowString.score < 60 ? 'high' : 'medium',
      category: 'string',
      title: `薄弱琴弦区域：${pair.map((s) => `${6 - s}弦`).join('–')}`,
      reason: `${lowString.label}综合健康分仅 ${lowString.score} 分，建议锁定该区域循环打磨清晰度与节奏。`,
      actionLabel: `单练 ${pair.map((s) => `${6 - s}弦`).join('–')}`,
      drill: {
        pattern: '1234-up',
        startFret: targetedStartFret(['buzz', 'bleed', 'muted', 'wrong', 'missed'], pair),
        stringScope: 'custom',
        customStrings: pair,
        bpmDelta: -5,
        enableLoop: true,
        fullNeck: false,
      },
      acceptance: makeAcceptance({
        label: `薄弱琴弦区域：${pair.map((s) => `${6 - s}弦`).join('–')}`,
        category: 'string',
        minScore: 80,
        minCleanRate: 0.88,
        maxBuzz: 0,
        maxMuted: 0,
        requiredPasses: 2,
      }),
    })
  }

  // 6. Rhythm / sustain fallback
  if (recs.length === 0 && ((m.ioiCvPct !== null && m.ioiCvPct > 14) || (m.avgSustainRatio !== null && m.avgSustainRatio < 0.55))) {
    recs.push({
      id: 'rec-rhythm',
      severity: 'low',
      category: 'rhythm',
      title: '降速稳拍与保留指连贯训练',
      reason: `当前节奏波动 ${m.ioiCvPct ?? '--'}% / 延音保持 ${m.avgSustainRatio !== null ? Math.round(m.avgSustainRatio * 100) + '%' : '--'}，建议降 10 BPM 开节拍评估。`,
      actionLabel: '降 10 BPM 重练',
      drill: {
        pattern: currentConfig.pattern,
        startFret: currentConfig.startFret,
        stringScope: 'all',
        bpmDelta: -10,
        enableLoop: false,
        fullNeck: isFullNeck,
      },
      acceptance: makeAcceptance({
        label: '降速稳拍与保留指连贯训练',
        category: 'rhythm',
        minScore: 80,
        minCleanRate: 0.85,
        requiredPasses: 2,
      }),
    })
  }

  // Healthy upgrade recommendation when clean & strong
  if (recs.length === 0) {
    recs.push({
      id: 'rec-upgrade',
      severity: 'low',
      category: 'rhythm',
      title: '状态很好，可以提速或进阶指序',
      reason: '音准、杂音控制和四指均衡度都很稳，尝试提速 5 BPM 或切换 1-2-4-3 / 2-3-4-1 拓展耐力。',
      actionLabel: '提速 +5 BPM',
      drill: {
        pattern: currentConfig.pattern === '1234-up' ? '1234-round' : '1243-ring-pinky',
        startFret: currentConfig.startFret,
        stringScope: 'all',
        bpmDelta: 5,
        enableLoop: false,
        fullNeck: isFullNeck,
      },
      acceptance: makeAcceptance({
        label: '提速/进阶指序验收',
        category: 'rhythm',
        minScore: 85,
        minCleanRate: 0.9,
        maxBuzz: 0,
        maxBleed: 1,
        requiredPasses: 1,
      }),
    })
  }

  return recs.slice(0, 4)
}

export function computeDailyStats(
  history: readonly SpiderRunRecord[],
  dailyGoal = 3,
  nowMs = Date.now(),
): DailySpiderStats {
  const todayKey = todayDateKey(nowMs)
  const byDay = new Map<string, SpiderRunRecord[]>()
  for (const r of history) {
    const arr = byDay.get(r.dateKey)
    if (arr) arr.push(r)
    else byDay.set(r.dateKey, [r])
  }

  const todayItems = byDay.get(todayKey) ?? []
  const todayBestScore = todayItems.length ? Math.max(...todayItems.map((r) => r.score)) : null
  const todayAvgCleanRate = todayItems.length
    ? Math.round((todayItems.reduce((a, r) => a + r.cleanNoteRate, 0) / todayItems.length) * 1000) / 1000
    : null

  // Streak ending today, or yesterday if today not practiced yet
  let streakDays = 0
  let cursor = byDay.has(todayKey) ? todayKey : addDays(todayKey, -1)
  while (byDay.has(cursor)) {
    streakDays++
    cursor = addDays(cursor, -1)
  }

  const cleanStrongRuns = history.filter((r) => r.score >= 80 && r.cleanNoteRate >= 0.85)
  const bestCleanBpm = cleanStrongRuns.length ? Math.max(...cleanStrongRuns.map((r) => r.bpm)) : null

  const last14Days = Array.from({ length: 14 }, (_, idx) => {
    const key = addDays(todayKey, idx - 13)
    const list = byDay.get(key) ?? []
    const [, mm, dd] = key.split('-')
    return {
      dateKey: key,
      label: `${Number(mm)}/${Number(dd)}`,
      count: list.length,
      bestScore: list.length ? Math.max(...list.map((r) => r.score)) : null,
      isToday: key === todayKey,
    }
  })

  return {
    todayKey,
    todayRuns: todayItems.length,
    dailyGoal: Math.max(1, dailyGoal),
    streakDays,
    todayBestScore,
    todayAvgCleanRate,
    bestCleanBpm,
    last14Days,
  }
}

export function summarizeCumulativeWeakZones(
  history: readonly SpiderRunRecord[],
  recentLimit = 10,
): CumulativeWeakSummary {
  const recent = history.slice(-recentLimit)
  if (recent.length === 0) {
    return {
      runCount: 0,
      overallCleanRate: null,
      totalBuzz: 0,
      totalBleed: 0,
      strings: [],
      fingers: [],
      topWeakStrings: [],
      weakestFinger: null,
      recommendedDrill: null,
      recommendedAcceptance: null,
      summaryText: '完成一次爬格子评估后，这里会自动汇总你的高频薄弱琴弦、杂音热点与弱指。',
    }
  }

  const totalBuzz = recent.reduce((a, r) => a + r.buzzCount, 0)
  const totalBleed = recent.reduce((a, r) => a + r.bleedCount, 0)
  const overallCleanRate =
    Math.round((recent.reduce((a, r) => a + r.cleanNoteRate, 0) / recent.length) * 1000) / 1000

  const stringAgg = new Map<number, { scoreSum: number; count: number; buzz: number; bleed: number }>()
  const fingerAgg = new Map<string, { hitSum: number; relDbSum: number; relDbCount: number; buzz: number; count: number }>()

  for (const r of recent) {
    for (const s of r.stringScores) {
      const prev = stringAgg.get(s.stringIdx) ?? { scoreSum: 0, count: 0, buzz: 0, bleed: 0 }
      prev.scoreSum += s.score
      prev.count += 1
      prev.buzz += s.buzzCount
      prev.bleed += s.bleedCount
      stringAgg.set(s.stringIdx, prev)
    }
    for (const f of r.fingerStats) {
      const prev = fingerAgg.get(f.finger) ?? { hitSum: 0, relDbSum: 0, relDbCount: 0, buzz: 0, count: 0 }
      prev.hitSum += f.hitRate
      if (f.relDb !== null) {
        prev.relDbSum += f.relDb
        prev.relDbCount += 1
      }
      prev.buzz += f.buzzCount
      prev.count += 1
      fingerAgg.set(f.finger, prev)
    }
  }

  const strings = [...stringAgg.entries()]
    .map(([stringIdx, v]) => ({
      stringIdx,
      label: `${6 - stringIdx}弦`,
      avgScore: Math.round(v.scoreSum / v.count),
      buzzTotal: v.buzz,
      bleedTotal: v.bleed,
      samples: v.count,
    }))
    .sort((a, b) => a.stringIdx - b.stringIdx)

  const fingers = ['1指', '2指', '3指', '4指']
    .map((finger) => {
      const v = fingerAgg.get(finger)
      if (!v) return null
      return {
        finger,
        avgHitRate: Math.round((v.hitSum / v.count) * 1000) / 1000,
        avgRelDb: v.relDbCount > 0 ? Math.round((v.relDbSum / v.relDbCount) * 10) / 10 : null,
        buzzTotal: v.buzz,
        samples: v.count,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)

  const topWeakStrings = strings
    .filter((s) => s.avgScore < 85 || s.buzzTotal > 0 || s.bleedTotal > 0)
    .sort((a, b) => (a.avgScore - a.buzzTotal * 6 - a.bleedTotal * 5) - (b.avgScore - b.buzzTotal * 6 - b.bleedTotal * 5))
    .slice(0, 2)
    .map((s) => s.stringIdx)

  const weakestFingerEntry = [...fingers].sort((a, b) => {
    const aDb = a.avgRelDb ?? 0
    const bDb = b.avgRelDb ?? 0
    return (a.avgHitRate * 100 + aDb * 4 - a.buzzTotal * 3) - (b.avgHitRate * 100 + bDb * 4 - b.buzzTotal * 3)
  })[0]
  const weakestFinger = weakestFingerEntry?.finger ?? null

  const weakLabels = topWeakStrings.map((s) => `${6 - s}弦`).join('、')
  const parts: string[] = []
  if (weakLabels) parts.push(`需重点加强 ${weakLabels}`)
  if (totalBuzz > 0) parts.push(`累计打品 ${totalBuzz} 处`)
  if (totalBleed > 0) parts.push(`串弦 ${totalBleed} 处`)
  if (weakestFinger && (weakestFingerEntry.buzzTotal > 0 || (weakestFingerEntry.avgRelDb ?? 0) < -1.8)) {
    parts.push(`弱指 ${weakestFinger}`)
  }
  const summaryText = parts.length > 0
    ? `近 ${recent.length} 轮统计：${parts.join(' · ')}，平均干净率 ${Math.round(overallCleanRate * 100)}%。`
    : `近 ${recent.length} 轮整体非常扎实！平均干净率 ${Math.round(overallCleanRate * 100)}%，可以稳步提速。`

  const drillPattern: SpiderPatternId =
    weakestFinger === '4指'
      ? '1423-pinky'
      : weakestFinger === '3指'
        ? '1243-ring-pinky'
        : '1234-up'

  const recommendedDrill: WeakAreaRecommendation['drill'] = topWeakStrings.length > 0
    ? {
        pattern: '1234-up',
        startFret: recent[recent.length - 1].startFret,
        stringScope: 'custom',
        customStrings: uniqueSorted(topWeakStrings),
        bpmDelta: -5,
        enableLoop: true,
        fullNeck: false,
      }
    : {
        pattern: drillPattern,
        startFret: recent[recent.length - 1].startFret,
        stringScope: 'all',
        bpmDelta: 0,
        enableLoop: false,
        fullNeck: Boolean(recent[recent.length - 1].fullNeck),
      }

  return {
    runCount: recent.length,
    overallCleanRate,
    totalBuzz,
    totalBleed,
    strings,
    fingers,
    topWeakStrings,
    weakestFinger,
    recommendedDrill,
    recommendedAcceptance:
      topWeakStrings.length > 0
        ? makeAcceptance({
            label: `一键练高频薄弱区：${weakLabels}`,
            category: 'string',
            minScore: 80,
            minCleanRate: 0.88,
            maxBuzz: 0,
            maxMuted: 0,
            targetBpm: Math.max(40, recent[recent.length - 1].bpm + recommendedDrill.bpmDelta),
            requiredPasses: 2,
          })
        : makeAcceptance({
            label: weakestFinger ? `弱指强化：${weakestFinger}` : '指序巩固强化',
            category: 'finger',
            minScore: 80,
            minCleanRate: 0.85,
            ...(weakestFinger
              ? { maxWeakFingerRelDb: -2.0, targetFinger: weakestFinger }
              : {}),
            targetBpm: Math.max(40, recent[recent.length - 1].bpm + recommendedDrill.bpmDelta),
            requiredPasses: 2,
          }),
    summaryText,
  }
}

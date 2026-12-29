/**
 * Free crawl (自由爬) for Spider Walk: infer a plausible fretboard position
 * from detected pitch alone (anchored to the previous position), classify
 * per-note noise (buzz / bleed / muted), and evaluate a whole free-form
 * run into the shared EvalReport shape so SpiderReportPanel and
 * FretboardHeatmap render it without changes.
 *
 * Pure TypeScript (only relative `.ts` type imports, no DOM / localStorage)
 * so it runs directly in Node unit tests.
 */
import type {
  CrossingStat,
  EvalDimension,
  EvalReport,
  FingerStat,
  NoteEvalRow,
  SpiderSpecificMetrics,
  StringAreaStat,
} from '../beginner/evaluation.ts'

export const OPEN_MIDI = [40, 45, 50, 55, 59, 64] as const // 6弦 E2 .. 1弦 E4

export type FreeNoiseFlag = 'clean' | 'buzz' | 'bleed' | 'muted'

export interface FreeCrawlEvent {
  id: number
  onsetTimeSec: number
  midi: number | null
  frequency: number | null
  cents: number | null
  clarity: number
  peakDb: number
  sustainMs: number
  buzzRatio: number
  bleedRatio: number
  bleedMidi: number | null
  minBodyClarity: number
  octaveFolded: boolean
  stringIdx: number | null
  fret: number | null
  ambiguous: boolean
  flag: FreeNoiseFlag
  /** Optional harmonic brightness 0..1 from the realtime tracker; weak Viterbi prior. */
  harmonicRatio?: number | null
  /**
   * True when stringIdx/fret are realtime greedy guesses (inferFretPosition),
   * not ground truth. evaluateFreeSpiderCrawl re-solves those globally;
   * positions without this flag are trusted as explicitly given.
   */
  positionInferred?: boolean
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

function midiToName(midi: number): string {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid]
}

function stdDev(xs: number[]): number | null {
  if (xs.length < 2) return xs.length === 1 ? 0 : null
  const m = mean(xs)!
  const variance = xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length
  return Math.sqrt(variance)
}

function gradeOf(score: number): EvalReport['grade'] {
  if (score >= 92) return 'S'
  if (score >= 82) return 'A'
  if (score >= 70) return 'B'
  if (score >= 55) return 'C'
  return 'D'
}

// Scoring curves mirror evaluateExercise() in beginner/evaluation.ts.
function scoreIoiCv(cvPct: number | null): number {
  if (cvPct === null) return 60
  if (cvPct <= 4) return 100
  if (cvPct <= 10) return Math.round(100 - ((cvPct - 4) / 6) * 15)
  if (cvPct <= 22) return Math.round(85 - ((cvPct - 10) / 12) * 30)
  return Math.round(clamp(55 - ((cvPct - 22) / 18) * 35, 15, 55))
}

function scoreStdDb(stdDb: number | null): number {
  if (stdDb === null) return 60
  if (stdDb <= 1.5) return 100
  if (stdDb <= 3.0) return Math.round(100 - ((stdDb - 1.5) / 1.5) * 15)
  if (stdDb <= 6.0) return Math.round(85 - ((stdDb - 3.0) / 3.0) * 30)
  return Math.round(clamp(55 - ((stdDb - 6.0) / 4.0) * 35, 15, 55))
}

function scoreCents(absCents: number | null): number {
  if (absCents === null) return 50
  if (absCents <= 8) return 100
  if (absCents <= 18) return Math.round(100 - ((absCents - 8) / 10) * 15)
  if (absCents <= 35) return Math.round(85 - ((absCents - 18) / 17) * 25)
  return Math.round(clamp(60 - ((absCents - 35) / 25) * 40, 15, 60))
}

function scoreClarity(avgClarity: number | null): number {
  if (avgClarity === null) return 40
  return Math.round(clamp(((avgClarity - 0.62) / 0.34) * 100, 10, 100))
}

function scoreSustain(avgRatio: number | null): number {
  if (avgRatio === null) return 55
  if (avgRatio >= 0.75) return 100
  if (avgRatio >= 0.55) return Math.round(75 + ((avgRatio - 0.55) / 0.2) * 25)
  return Math.round(clamp((avgRatio / 0.55) * 75, 15, 75))
}

export function inferFretPosition(
  midi: number | null,
  prev?: { stringIdx: number; fret: number } | null,
): { stringIdx: number; fret: number; ambiguous: boolean } | null {
  if (midi === null || !Number.isFinite(midi)) return null
  const candidates: Array<{ stringIdx: number; fret: number }> = []
  for (let s = 0; s < OPEN_MIDI.length; s++) {
    const fret = midi - OPEN_MIDI[s]
    if (fret >= 0 && fret <= 15) candidates.push({ stringIdx: s, fret })
  }
  if (candidates.length === 0) return null
  const ambiguous = candidates.length > 1

  if (!prev) {
    // No anchor: prefer frets 1-5, then 6-12, then open strings, then 13-15.
    const rank = (fret: number) => (fret >= 1 && fret <= 5 ? 0 : fret >= 6 && fret <= 12 ? 1 : fret === 0 ? 2 : 3)
    const sorted = [...candidates].sort(
      (a, b) => rank(a.fret) - rank(b.fret) || a.fret - b.fret || a.stringIdx - b.stringIdx,
    )
    const best = sorted[0]
    return { stringIdx: best.stringIdx, fret: best.fret, ambiguous }
  }

  const baseCost = (c: { stringIdx: number; fret: number }) =>
    Math.abs(c.stringIdx - prev.stringIdx) === 1 &&
    prev.fret >= 1 &&
    c.fret >= 1 &&
    Math.abs(c.fret - prev.fret) <= 3
      ? Math.abs(c.fret - prev.fret) * 0.35 + 0.95
      : Math.abs(c.fret - prev.fret) * 1.4 + Math.abs(c.stringIdx - prev.stringIdx) * 1.1

  // Small penalty for open-string candidates so a fretted note is not casually
  // read as an open string — dropped when prev already sits at frets 0-2 and
  // no fretted candidate is closer than the best open candidate.
  let openPenalty = 0.8
  if (prev.fret <= 2) {
    const openCosts = candidates.filter((c) => c.fret === 0).map(baseCost)
    const bestOpenCost = openCosts.length ? Math.min(...openCosts) : null
    const hasCloserFretted =
      bestOpenCost !== null && candidates.some((c) => c.fret > 0 && baseCost(c) < bestOpenCost)
    if (!hasCloserFretted) openPenalty = 0
  }

  const sorted = [...candidates].sort((a, b) => {
    const ca = baseCost(a) + (a.fret === 0 ? openPenalty : 0)
    const cb = baseCost(b) + (b.fret === 0 ? openPenalty : 0)
    if (Math.abs(ca - cb) > 1e-9) return ca - cb
    const fretDelta = Math.abs(a.fret - prev.fret) - Math.abs(b.fret - prev.fret)
    if (fretDelta !== 0) return fretDelta
    const stringDelta = Math.abs(a.stringIdx - prev.stringIdx) - Math.abs(b.stringIdx - prev.stringIdx)
    if (stringDelta !== 0) return stringDelta
    return a.fret - b.fret || a.stringIdx - b.stringIdx
  })
  const best = sorted[0]
  return { stringIdx: best.stringIdx, fret: best.fret, ambiguous }
}

export interface OptimalFretPosition {
  stringIdx: number
  fret: number
  /** True when another enharmonic candidate is within a near-tie cost margin. */
  ambiguous: boolean
}

interface FretCandidate {
  stringIdx: number
  fret: number
  emission: number
}

// Expected harmonic brightness per string (6弦 wound darkest .. 1弦 plain
// brightest); higher frets trend darker. Used only as a weak emission prior.
const STRING_BRIGHTNESS = [0.3, 0.38, 0.48, 0.58, 0.68, 0.78] as const

function fretZoneCost(fret: number): number {
  if (fret === 0) return 0.5
  if (fret <= 5) return 0
  if (fret <= 12) return 0.45
  return 0.9
}

/**
 * Globally optimal fretboard path for a whole midi sequence (Viterbi DP over
 * every legal (stringIdx, fret) candidate, fret 0..15, standard tuning).
 * Minimises total ergonomic cost: emission = hand-position zone prior +
 * tiny fret drift + optional weak brightness prior (capped at 0.6);
 * transition = |Δfret| / |Δstring| weighted plus an increasing penalty for
 * position jumps over 4 frets and a contextual penalty for reading a note as
 * an open string while the hand sits fretted at fret >= 3. Null midis are
 * transparent (the chain links across them). Returns one entry per input
 * midi (null where the midi is null or has no legal candidate).
 */
export function solveOptimalFretPath(
  midis: Array<number | null>,
  opts?: { brightnesses?: Array<number | null> },
): Array<OptimalFretPosition | null> {
  const brightnesses = opts?.brightnesses
  const result: Array<OptimalFretPosition | null> = midis.map(() => null)

  interface Layer {
    idx: number
    cands: FretCandidate[]
  }
  const layers: Layer[] = []
  midis.forEach((midi, idx) => {
    if (midi === null || !Number.isFinite(midi)) return
    const brightness = brightnesses?.[idx]
    const cands: FretCandidate[] = []
    for (let s = 0; s < OPEN_MIDI.length; s++) {
      const fret = midi - OPEN_MIDI[s]
      if (fret < 0 || fret > 15) continue
      let emission = fretZoneCost(fret) + fret * 0.008
      if (brightness !== null && brightness !== undefined && Number.isFinite(brightness)) {
        const expected = clamp(STRING_BRIGHTNESS[s] - fret * 0.012, 0.15, 0.85)
        emission += Math.min(0.6, Math.abs(brightness - expected) * 2.0)
      }
      cands.push({ stringIdx: s, fret, emission })
    }
    if (cands.length) layers.push({ idx, cands })
  })
  if (!layers.length) return result

  const transitionCost = (prev: FretCandidate, curr: FretCandidate): number => {
    const dFret = Math.abs(curr.fret - prev.fret)
    const dString = Math.abs(curr.stringIdx - prev.stringIdx)
    // Staying on the same string within a 4-fret hand box (e.g. 1弦7品 ->
    // 1弦5品 when sliding a 1-2-3-4 crawl up one fret) is cheaper than
    // crossing strings and jumping several frets.
    if (dString === 0 && prev.fret >= 1 && curr.fret >= 1 && dFret <= 3) {
      return dFret * 0.85
    }
    // Adjacent-string change inside the same 4-fret hand box (e.g. 6弦4品 ->
    // 5弦1品) is not a position shift, so don't charge it as a fret jump.
    if (dString === 1 && prev.fret >= 1 && curr.fret >= 1 && dFret <= 3) {
      return dFret * 0.35 + 0.9
    }
    let cost = dFret * 1.3 + dString * 0.85
    if (dFret > 4) {
      const excess = dFret - 4
      cost += excess * 1.0 + excess * excess * 0.12
    }
    // Reading a note as open while the hand is up the neck fretting is
    // usually wrong during a fretted crawl; penalise it contextually.
    if (curr.fret === 0 && prev.fret >= 3) cost += 1.1
    return cost
  }

  // Forward DP.
  const fwd: number[][] = []
  layers.forEach((layer, li) => {
    if (li === 0) {
      fwd.push(layer.cands.map((c) => c.emission))
      return
    }
    const prevCands = layers[li - 1].cands
    fwd.push(
      layer.cands.map((curr) => {
        let best = Infinity
        prevCands.forEach((prev, pi) => {
          const total = fwd[li - 1][pi] + transitionCost(prev, curr)
          if (total < best) best = total
        })
        return curr.emission + best
      }),
    )
  })

  // Backward DP: bwd[li][ci] = min future cost from layer li candidate ci,
  // excluding that candidate's own emission (already counted in fwd).
  const bwd: number[][] = layers.map(() => [])
  for (let li = layers.length - 1; li >= 0; li--) {
    if (li === layers.length - 1) {
      bwd[li] = layers[li].cands.map(() => 0)
      continue
    }
    const nextCands = layers[li + 1].cands
    bwd[li] = layers[li].cands.map((curr) => {
      let best = Infinity
      nextCands.forEach((next, ni) => {
        const total = transitionCost(curr, next) + next.emission + bwd[li + 1][ni]
        if (total < best) best = total
      })
      return best
    })
  }

  // Backtrack the optimal path from the last layer.
  const chosen: number[] = new Array(layers.length).fill(0)
  let bestLast = Infinity
  layers[layers.length - 1].cands.forEach((_, ci) => {
    if (fwd[layers.length - 1][ci] < bestLast) {
      bestLast = fwd[layers.length - 1][ci]
      chosen[layers.length - 1] = ci
    }
  })
  for (let li = layers.length - 2; li >= 0; li--) {
    const nextCand = layers[li + 1].cands[chosen[li + 1]]
    let best = Infinity
    layers[li].cands.forEach((prev, pi) => {
      const total = fwd[li][pi] + transitionCost(prev, nextCand)
      if (total < best) {
        best = total
        chosen[li] = pi
      }
    })
  }

  // Ambiguity: margin between the chosen candidate's through-cost and the
  // best alternative candidate at the same layer.
  layers.forEach((layer, li) => {
    const through = layer.cands.map((_, ci) => fwd[li][ci] + bwd[li][ci])
    const chosenCost = through[chosen[li]]
    let altCost = Infinity
    through.forEach((cost, ci) => {
      if (ci !== chosen[li] && cost < altCost) altCost = cost
    })
    const cand = layer.cands[chosen[li]]
    result[layer.idx] = {
      stringIdx: cand.stringIdx,
      fret: cand.fret,
      ambiguous: altCost !== Infinity && altCost - chosenCost < 0.75,
    }
  })

  return result
}

export function classifyFreeNoiseFlag(
  ev: Pick<FreeCrawlEvent, 'midi' | 'clarity' | 'sustainMs' | 'buzzRatio' | 'bleedRatio' | 'minBodyClarity'>,
): FreeNoiseFlag {
  if (
    ev.midi === null ||
    ev.clarity < 0.72 ||
    (ev.sustainMs > 0 && ev.sustainMs < 140 && ev.clarity < 0.8)
  ) {
    return 'muted'
  }
  if (ev.buzzRatio >= 0.25 || (ev.minBodyClarity < 0.72 && ev.clarity < 0.84)) return 'buzz'
  if (ev.bleedRatio >= 0.3) return 'bleed'
  return 'clean'
}

function spotOf(r: NoteEvalRow): string {
  if (r.stringIdx !== undefined && r.fret !== undefined) return `${6 - r.stringIdx}弦${r.fret}品`
  return r.label
}

function uniqueSpots(rows: NoteEvalRow[], limit: number): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const r of rows) {
    const s = spotOf(r)
    if (seen.has(s)) continue
    seen.add(s)
    out.push(s)
    if (out.length >= limit) break
  }
  return out.join('、')
}

export function evaluateFreeSpiderCrawl(
  events: FreeCrawlEvent[],
  opts: { targetBpm: number; evaluatedAt?: number },
): EvalReport {
  const targetBpm = Number.isFinite(opts.targetBpm) && opts.targetBpm > 0 ? opts.targetBpm : 72
  const evaluatedAt = opts.evaluatedAt ?? Date.now()

  const dimensionsTemplate: EvalDimension[] = [
    { key: 'cleanliness', label: '干净度与杂音控制', weight: 0.35, score: 0, detail: '' },
    { key: 'clarity', label: '清晰度与延音', weight: 0.25, score: 0, detail: '' },
    { key: 'timing', label: '节奏均匀度', weight: 0.2, score: 0, detail: '' },
    { key: 'pitch', label: '音准', weight: 0.1, score: 0, detail: '' },
    { key: 'dynamics', label: '力度均匀度', weight: 0.1, score: 0, detail: '' },
  ]

  const emptyMetrics: SpiderSpecificMetrics = {
    kind: 'spider',
    ioiCvPct: null,
    meanAbsTimingMs: null,
    timingBiasMs: null,
    meanAbsCents: null,
    avgClarity: null,
    levelStdDb: null,
    avgSustainRatio: null,
    sameStringIoiMs: null,
    crossStringIoiMs: null,
    crossStringPenaltyMs: null,
    weakestFinger: null,
    worstTimingFinger: null,
    buzzCount: 0,
    bleedCount: 0,
    cleanNoteRate: 0,
    avgBuzzRatio: 0,
    stringStats: [],
    crossingStats: [],
    weakestString: null,
    worstCrossing: null,
  }

  if (!events || events.length === 0) {
    return {
      kind: 'spider',
      overallScore: 0,
      grade: 'D',
      bpm: targetBpm,
      mode: 'free',
      totalNotes: 0,
      correctNotes: 0,
      wrongPitchNotes: 0,
      mutedNotes: 0,
      missedNotes: 0,
      actualBpm: null,
      weakBars: [],
      dimensions: dimensionsTemplate,
      rows: [],
      fingerStats: [],
      metrics: emptyMetrics,
      coaching: ['自由爬还没有检测到任何有效音：随意拨响任意弦品，结束时即可生成诊断报告。'],
      evaluatedAt,
    }
  }

  let sorted = [...events].sort((a, b) => a.onsetTimeSec - b.onsetTimeSec)

  // Ambient ghost filter: touches before the take, release thuds mid-run and
  // mouse clicks at the end register 20-30 dB below real plucks (-14..-22 dB)
  // and otherwise poison dynamics, muted counts and IOI statistics. Reference
  // level = median of the loudest 60% (at least 2) of finite peakDb values;
  // drop events >18 dB below it, plus <25ms blips >12 dB below it.
  if (sorted.length >= 4) {
    const dbsDesc = sorted
      .map((ev) => ev.peakDb)
      .filter((d) => Number.isFinite(d) && d > -80)
      .sort((a, b) => b - a)
    const refCount = Math.min(dbsDesc.length, Math.max(2, Math.ceil(dbsDesc.length * 0.6)))
    const refDb = refCount > 0 ? median(dbsDesc.slice(0, refCount)) : null
    if (refDb !== null) {
      const filtered = sorted.filter((ev) => {
        if (Number.isFinite(ev.peakDb) && ev.peakDb < refDb - 18) return false
        if (ev.sustainMs > 0 && ev.sustainMs < 25 && Number.isFinite(ev.peakDb) && ev.peakDb < refDb - 12) {
          return false
        }
        return true
      })
      if (filtered.length > 0) sorted = filtered
    }
  }

  // Resolve positions with the global Viterbi path over the whole midi
  // sequence (pure geometric ergonomics; real piezo/magnetic pickups have
  // varied harmonic-ratio curves across strings, so we do not bias real
  // runs with a fixed synthetic brightness table). Explicitly given
  // positions are trusted as-is.
  const optimalPath = solveOptimalFretPath(sorted.map((ev) => ev.midi))
  let viterbiAppliedCount = 0
  let viterbiAmbiguousCount = 0
  const resolved = sorted.map((ev, evIdx) => {
    let stringIdx = ev.stringIdx
    let fret = ev.fret
    const hasExplicitPos =
      stringIdx !== null && stringIdx !== undefined && fret !== null && fret !== undefined
    const sol = optimalPath[evIdx]
    if (sol && (!hasExplicitPos || ev.positionInferred === true)) {
      stringIdx = sol.stringIdx
      fret = sol.fret
      viterbiAppliedCount++
      if (sol.ambiguous) viterbiAmbiguousCount++
    }
    const pos =
      stringIdx !== null && stringIdx !== undefined && fret !== null && fret !== undefined
        ? { stringIdx, fret }
        : null
    // Effective flag: ratio/clarity conditions always win; an explicit
    // non-clean event flag is also honoured.
    const classified = classifyFreeNoiseFlag(ev)
    const flag: FreeNoiseFlag = classified !== 'clean' ? classified : (ev.flag ?? classified)
    return { ev, stringIdx: pos?.stringIdx ?? null, fret: pos?.fret ?? null, flag }
  })

  const totalNotes = resolved.length

  const rawIoIs: number[] = []
  resolved.forEach((r, i) => {
    if (i === 0) return
    const diffMs = Math.round((r.ev.onsetTimeSec - resolved[i - 1].ev.onsetTimeSec) * 1000)
    if (diffMs > 40 && diffMs < 10000) rawIoIs.push(diffMs)
  })
  const medianIoiMs = median(rawIoIs)
  const actualBpm = medianIoiMs !== null && medianIoiMs > 0 ? Math.round(60000 / medianIoiMs) : null

  // Steady-state CV: exclude stall IOIs (same stall definition as below:
  // ioi > median*1.45 AND ioi-median > 120) so one string-crossing pause does
  // not both explode CV% and take the separate stall penalty (double-count
  // that used to zero the rhythm score). Stalls still surface via
  // stallIdxs / per-row ioiMs / crossingStats. Too-short IOIs (< median*0.4,
  // likely double triggers) are also excluded; with <2 steady intervals,
  // fall back to winsorised raw IOIs clamped to [median*0.4, median*1.6].
  let steadyIoIs = rawIoIs
  if (medianIoiMs !== null && medianIoiMs > 0) {
    const nonStallIoIs = rawIoIs.filter(
      (ioiMs) =>
        (ioiMs <= medianIoiMs * 1.45 || ioiMs - medianIoiMs <= 120) && ioiMs >= medianIoiMs * 0.4,
    )
    steadyIoIs =
      nonStallIoIs.length >= 2
        ? nonStallIoIs
        : rawIoIs.map((ioiMs) => clamp(ioiMs, medianIoiMs * 0.4, medianIoiMs * 1.6))
  }
  const ioiMean = mean(steadyIoIs)
  const ioiStd = stdDev(steadyIoIs)
  const ioiCvPct =
    ioiMean !== null && ioiMean > 0 && ioiStd !== null ? Math.round((ioiStd / ioiMean) * 1000) / 10 : null

  const allDbs = resolved.map((r) => r.ev.peakDb).filter((d) => Number.isFinite(d) && d > -100)
  const medianDb = median(allDbs)
  const levelStdDb = allDbs.length >= 2 ? Math.round(stdDev(allDbs)! * 10) / 10 : null

  // Cap the sustain denominator at 700ms: at slow tempos (e.g. 52 BPM,
  // median IOI ~1150ms) demanding a full-IOI ring per note is unfair.
  const sustainDenomMs = Math.min(medianIoiMs ?? 60000 / Math.max(30, targetBpm), 700)

  let correctNotes = 0
  let mutedNotes = 0
  const rows: NoteEvalRow[] = resolved.map((r, i) => {
    const ev = r.ev
    const prev = i > 0 ? resolved[i - 1] : null
    const ioiMs =
      prev && ev.onsetTimeSec > prev.ev.onsetTimeSec
        ? Math.round((ev.onsetTimeSec - prev.ev.onsetTimeSec) * 1000)
        : null
    const timingOffsetMs = ioiMs !== null && medianIoiMs !== null ? ioiMs - medianIoiMs : null
    const sustainRatio =
      ev.sustainMs > 0 && sustainDenomMs > 0
        ? Math.round(clamp(ev.sustainMs / sustainDenomMs, 0, 1.5) * 100) / 100
        : null
    const isMuted = r.flag === 'muted' || ev.midi === null
    if (isMuted) mutedNotes++
    else correctNotes++

    let label: string
    if (r.stringIdx !== null && r.fret !== null && ev.midi !== null) {
      label = `${6 - r.stringIdx}弦${r.fret}品 ${midiToName(ev.midi)}`
    } else if (r.stringIdx !== null && r.fret !== null) {
      label = `${6 - r.stringIdx}弦${r.fret}品`
    } else if (isMuted) {
      label = '闷音'
    } else if (ev.midi !== null) {
      label = midiToName(ev.midi)
    } else {
      label = '闷音'
    }

    const finger = r.fret !== null && r.fret >= 1 ? `${((r.fret - 1) % 4) + 1}指` : '—'
    const isBoundary =
      prev !== null && prev.stringIdx !== null && r.stringIdx !== null && prev.stringIdx !== r.stringIdx

    return {
      idx: i,
      label,
      finger,
      barIdx: Math.floor(i / 4),
      status: isMuted ? 'muted' : 'correct',
      timingOffsetMs,
      ioiMs,
      peakDb: Number.isFinite(ev.peakDb) ? Math.round(ev.peakDb * 10) / 10 : null,
      relDb:
        medianDb !== null && Number.isFinite(ev.peakDb)
          ? Math.round((ev.peakDb - medianDb) * 10) / 10
          : null,
      clarity: Number.isFinite(ev.clarity) ? Math.round(ev.clarity * 100) / 100 : null,
      cents: ev.cents,
      sustainMs: ev.sustainMs > 0 ? ev.sustainMs : null,
      sustainRatio,
      isBoundary,
      stringIdx: r.stringIdx ?? undefined,
      fret: r.fret ?? undefined,
      buzzRatio: Math.round((ev.buzzRatio ?? 0) * 100) / 100,
      bleedRatio: Math.round((ev.bleedRatio ?? 0) * 100) / 100,
      bleedMidi: ev.bleedMidi ?? null,
      noiseFlag: r.flag,
      onsetTimeSec: ev.onsetTimeSec,
    }
  })

  const buzzRows = rows.filter((r) => r.noiseFlag === 'buzz')
  const bleedRows = rows.filter((r) => r.noiseFlag === 'bleed')
  const mutedRows = rows.filter((r) => r.noiseFlag === 'muted')
  const buzzCount = buzzRows.length
  const bleedCount = bleedRows.length
  const cleanCount = rows.filter((r) => r.noiseFlag === 'clean').length
  const cleanNoteRate = totalNotes > 0 ? Math.round((cleanCount / totalNotes) * 1000) / 1000 : 0
  const avgBuzzRatio = rows.length
    ? Math.round((mean(rows.map((r) => r.buzzRatio ?? 0)) ?? 0) * 1000) / 1000
    : 0

  const clarityList = rows
    .map((r) => r.clarity)
    .filter((x): x is number => x !== null && x > 0)
  const avgClarity = clarityList.length ? Math.round(mean(clarityList)! * 1000) / 1000 : null
  const centsList = rows
    .filter((r) => r.status === 'correct' && r.cents !== null)
    .map((r) => Math.abs(r.cents!))
  const meanAbsCents = centsList.length ? Math.round(mean(centsList)! * 10) / 10 : null
  const maxAbsCents = centsList.length ? Math.max(...centsList) : null
  const sustainRatios = rows
    .map((r) => r.sustainRatio)
    .filter((x): x is number => x !== null)
    .map((x) => Math.min(1, x))
  const avgSustainRatio = sustainRatios.length ? Math.round(mean(sustainRatios)! * 100) / 100 : null
  const timingOffsets = rows
    .map((r) => r.timingOffsetMs)
    .filter((x): x is number => x !== null)
  const meanAbsTimingMs = timingOffsets.length
    ? Math.round(mean(timingOffsets.map(Math.abs))!)
    : null
  const timingBiasMs = timingOffsets.length ? Math.round(mean(timingOffsets)!) : null

  // Stalls: IOI far above the run's own median (never judged vs target BPM).
  const stallIdxs = new Set<number>()
  if (medianIoiMs !== null) {
    rows.forEach((r, i) => {
      if (r.ioiMs !== null && r.ioiMs > medianIoiMs * 1.45 && r.ioiMs - medianIoiMs > 120) {
        stallIdxs.add(i)
      }
    })
  }

  // Per-finger stats for the 1-4指 buckets present in this run.
  const fingerStats: FingerStat[] = (['1指', '2指', '3指', '4指'] as const)
    .map((f): FingerStat | null => {
      const fRows = rows.filter((r) => r.finger === f)
      if (!fRows.length) return null
      const fCorrect = fRows.filter((r) => r.status === 'correct').length
      const fClarity = mean(fRows.map((r) => r.clarity).filter((x): x is number => x !== null))
      const fDb = mean(fRows.map((r) => r.peakDb).filter((x): x is number => x !== null))
      const fTiming = mean(
        fRows.map((r) => r.timingOffsetMs).filter((x): x is number => x !== null),
      )
      const fCents = mean(
        fRows
          .map((r) => r.cents)
          .filter((x): x is number => x !== null)
          .map(Math.abs),
      )
      const fSus = mean(fRows.map((r) => r.sustainRatio).filter((x): x is number => x !== null))
      return {
        finger: f,
        label: f,
        count: fRows.length,
        hitRate: fRows.length ? fCorrect / fRows.length : 0,
        avgClarity: fClarity !== null ? Math.round(fClarity * 100) / 100 : null,
        avgDb: fDb !== null ? Math.round(fDb * 10) / 10 : null,
        relDb: medianDb !== null && fDb !== null ? Math.round((fDb - medianDb) * 10) / 10 : null,
        avgTimingOffsetMs: fTiming !== null ? Math.round(fTiming) : null,
        avgAbsCents: fCents !== null ? Math.round(fCents * 10) / 10 : null,
        avgSustainRatio: fSus !== null ? Math.round(fSus * 100) / 100 : null,
        buzzCount: fRows.filter((r) => r.noiseFlag === 'buzz').length,
        bleedCount: fRows.filter((r) => r.noiseFlag === 'bleed').length,
      } satisfies FingerStat
    })
    .filter((x): x is FingerStat => x !== null)

  // Per-string health for strings actually played.
  const presentStrings = [...new Set(rows.map((r) => r.stringIdx).filter((s): s is number => s !== undefined))].sort(
    (a, b) => a - b,
  )
  const stringStats: StringAreaStat[] = presentStrings.map((sIdx) => {
    const sRows = rows.filter((r) => r.stringIdx === sIdx)
    const sCorrect = sRows.filter((r) => r.status === 'correct').length
    const sBuzz = sRows.filter((r) => r.noiseFlag === 'buzz').length
    const sBleed = sRows.filter((r) => r.noiseFlag === 'bleed').length
    const sMuted = sRows.filter((r) => r.status === 'muted' || r.noiseFlag === 'muted').length
    const sWrong = sRows.filter((r) => r.status === 'wrong_pitch').length
    const sClarity = mean(sRows.map((r) => r.clarity).filter((x): x is number => x !== null))
    const sRelDb = mean(sRows.map((r) => r.relDb).filter((x): x is number => x !== null))
    const sTiming = mean(sRows.map((r) => r.timingOffsetMs).filter((x): x is number => x !== null))
    const sAbsTiming = mean(
      sRows
        .map((r) => r.timingOffsetMs)
        .filter((x): x is number => x !== null)
        .map(Math.abs),
    )
    const sHitRate = sRows.length > 0 ? sCorrect / sRows.length : 0
    const noisePenalty =
      sRows.length > 0 ? (sBuzz * 18 + sBleed * 14 + sMuted * 22 + sWrong * 18) / sRows.length : 0
    const timingPenalty = sAbsTiming !== null ? Math.min(25, Math.max(0, (sAbsTiming - 18) * 0.35)) : 0
    const clarityPart = sClarity !== null ? scoreClarity(sClarity) : 50
    const score = Math.round(clamp(sHitRate * 65 + clarityPart * 0.35 - noisePenalty - timingPenalty, 0, 100))
    return {
      stringIdx: sIdx,
      label: `${6 - sIdx}弦`,
      count: sRows.length,
      hitRate: sHitRate,
      buzzCount: sBuzz,
      bleedCount: sBleed,
      mutedCount: sMuted,
      wrongCount: sWrong,
      avgClarity: sClarity !== null ? Math.round(sClarity * 100) / 100 : null,
      avgRelDb: sRelDb !== null ? Math.round(sRelDb * 10) / 10 : null,
      avgTimingOffsetMs: sTiming !== null ? Math.round(sTiming) : null,
      score,
    }
  })
  const weakestString = stringStats.length
    ? [...stringStats].sort((a, b) => a.score - b.score)[0].stringIdx
    : null

  const sameIois = rows.filter((r, i) => i > 0 && !r.isBoundary && r.ioiMs !== null).map((r) => r.ioiMs!)
  const crossIois = rows.filter((r, i) => i > 0 && r.isBoundary && r.ioiMs !== null).map((r) => r.ioiMs!)
  const sameStringIoiMs = sameIois.length ? Math.round(median(sameIois)!) : null
  const crossStringIoiMs = crossIois.length ? Math.round(median(crossIois)!) : null
  const crossStringPenaltyMs =
    sameStringIoiMs !== null && crossStringIoiMs !== null ? crossStringIoiMs - sameStringIoiMs : null

  const crossingBuckets = new Map<string, { from: number; to: number; iois: number[] }>()
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    const prev = rows[i - 1]
    if (!r.isBoundary || r.ioiMs === null || prev.stringIdx === undefined || r.stringIdx === undefined) continue
    const key = `${prev.stringIdx}->${r.stringIdx}`
    const existing = crossingBuckets.get(key)
    if (existing) existing.iois.push(r.ioiMs)
    else crossingBuckets.set(key, { from: prev.stringIdx, to: r.stringIdx, iois: [r.ioiMs] })
  }
  const crossingStats: CrossingStat[] = [...crossingBuckets.values()]
    .map((b) => {
      const avgIoiMs = Math.round(median(b.iois) ?? 0)
      const penaltyMs = sameStringIoiMs !== null ? avgIoiMs - sameStringIoiMs : 0
      return {
        fromStringIdx: b.from,
        toStringIdx: b.to,
        label: `${6 - b.from}弦→${6 - b.to}弦`,
        avgIoiMs,
        penaltyMs,
      }
    })
    .sort((a, b) => b.penaltyMs - a.penaltyMs)
  const worstCrossing = crossingStats.length > 0 ? crossingStats[0] : null

  const weakestFingerObj = [...fingerStats]
    .filter((f) => f.avgDb !== null)
    .sort((a, b) => a.avgDb! - b.avgDb!)[0]
  const worstTimingFingerObj = [...fingerStats]
    .filter((f) => f.avgTimingOffsetMs !== null)
    .sort((a, b) => Math.abs(b.avgTimingOffsetMs!) - Math.abs(a.avgTimingOffsetMs!))[0]

  // Dimensions (weights sum to 1.0 == 100%).
  const cleanlinessScore = Math.round(
    clamp(
      100 -
        ((buzzCount * 1.0 + bleedCount * 0.85 + mutedNotes * 1.15) / Math.max(1, totalNotes)) * 120 -
        avgBuzzRatio * 35,
      10,
      100,
    ),
  )
  const clarityScore = Math.round(
    clamp(
      scoreClarity(avgClarity) * 0.65 +
        scoreSustain(avgSustainRatio) * 0.35 -
        (totalNotes > 0 ? (mutedNotes / totalNotes) * 25 : 0),
      0,
      100,
    ),
  )
  const rhythmScore = Math.round(
    clamp(scoreIoiCv(ioiCvPct) - Math.min(25, stallIdxs.size * 5), 0, 100),
  )
  const pitchScore = scoreCents(meanAbsCents)
  const dynamicsScore = scoreStdDb(levelStdDb)

  const dimensions: EvalDimension[] = [
    {
      key: 'cleanliness',
      label: '干净度与杂音控制',
      weight: 0.35,
      score: cleanlinessScore,
      detail: `干净率 ${Math.round(cleanNoteRate * 100)}% · 打品 ${buzzCount} · 串弦 ${bleedCount} · 闷音 ${mutedNotes}`,
    },
    {
      key: 'clarity',
      label: '清晰度与延音',
      weight: 0.25,
      score: clarityScore,
      detail: `平均清晰度 ${avgClarity !== null ? Math.round(avgClarity * 100) + '%' : '--'} · 平均延音保持 ${avgSustainRatio !== null ? Math.round(avgSustainRatio * 100) + '%' : '--'}`,
    },
    {
      key: 'timing',
      label: '节奏均匀度',
      weight: 0.2,
      score: rhythmScore,
      detail: `实测约 ${actualBpm ?? '--'} BPM · 间隔变异 ${ioiCvPct ?? '--'}% · 卡顿 ${stallIdxs.size} 处`,
    },
    {
      key: 'pitch',
      label: '音准',
      weight: 0.1,
      score: pitchScore,
      detail: `平均偏差 ±${meanAbsCents ?? '--'} 音分${maxAbsCents !== null ? ` · 最大 ±${maxAbsCents} 音分` : ''}`,
    },
    {
      key: 'dynamics',
      label: '力度均匀度',
      weight: 0.1,
      score: dynamicsScore,
      detail: `音量波动 ±${levelStdDb ?? '--'} dB`,
    },
  ]

  const overallScore = Math.round(clamp(dimensions.reduce((acc, d) => acc + d.score * d.weight, 0), 0, 100))

  const metrics: SpiderSpecificMetrics = {
    kind: 'spider',
    ioiCvPct,
    meanAbsTimingMs,
    timingBiasMs,
    meanAbsCents,
    avgClarity,
    levelStdDb,
    avgSustainRatio,
    sameStringIoiMs,
    crossStringIoiMs,
    crossStringPenaltyMs,
    weakestFinger: weakestFingerObj?.finger ?? null,
    worstTimingFinger: worstTimingFingerObj?.finger ?? null,
    buzzCount,
    bleedCount,
    cleanNoteRate,
    avgBuzzRatio,
    stringStats,
    crossingStats,
    weakestString,
    worstCrossing,
  }

  // Coaching: summary first, then the specific spots that need work.
  const coaching: string[] = [
    `自由爬共 ${totalNotes} 音 · 实测约 ${actualBpm ?? '--'} BPM（目标参考 ${targetBpm} BPM，不强求对齐）· 干净率 ${Math.round(cleanNoteRate * 100)}% · 打品 ${buzzCount} · 串弦 ${bleedCount} · 闷音 ${mutedNotes}`,
  ]
  if (buzzCount > 0) {
    coaching.push(
      `检测到 ${buzzCount} 处打品（${uniqueSpots(buzzRows, 4)}）：指尖尽量贴品格右端紧贴靠琴体一侧品丝内侧垂直按弦，不要按在品格太靠左（靠琴头）的位置。`,
    )
  }
  if (bleedCount > 0) {
    const spots = bleedRows
      .slice(0, 4)
      .map((r) => {
        const offender = r.bleedMidi !== null && r.bleedMidi !== undefined ? `余音${midiToName(r.bleedMidi)}` : '邻弦余音'
        return `${spotOf(r)}(${offender})`
      })
      .join('、')
    coaching.push(
      `检测到 ${bleedCount} 处串弦/余音（${spots}）：换弦时用右手掌根轻靠低音弦，或左手食指轻触邻弦做好止音。`,
    )
  }
  if (mutedNotes > 0) {
    coaching.push(
      `检测到 ${mutedNotes} 处闷音（${uniqueSpots(mutedRows, 4)}）：检查是否指尖未立起、按弦太靠品格中间或延音过短，下一音前保持前指按住。`,
    )
  }
  if (stallIdxs.size > 0) {
    const details: string[] = []
    for (const i of [...stallIdxs].slice(0, 3)) {
      const r = rows[i]
      const prev = rows[i - 1]
      const transition =
        prev && prev.stringIdx !== undefined && r.stringIdx !== undefined
          ? `${6 - prev.stringIdx}弦→${6 - r.stringIdx}弦`
          : spotOf(r)
      const lateBy = medianIoiMs !== null && r.ioiMs !== null ? r.ioiMs - medianIoiMs : 0
      details.push(`第${i + 1}音 ${transition} 间隔 ${r.ioiMs ?? '--'}ms（比中位慢 ${lateBy}ms）`)
    }
    coaching.push(`节奏卡顿 ${stallIdxs.size} 处（${details.join('；')}）：换弦/换把前提前半拍预备落指，动作不要抬高。`)
  } else if (worstCrossing && worstCrossing.penaltyMs > 45) {
    coaching.push(
      `跨弦明显卡顿（${worstCrossing.label} 比同弦慢 ${worstCrossing.penaltyMs}ms）：换弦时提前半拍预备下一根落指，动作不要抬高。`,
    )
  }
  const worstCentsRows = rows
    .filter((r) => r.status === 'correct' && r.cents !== null && Math.abs(r.cents) > 18)
    .sort((a, b) => Math.abs(b.cents!) - Math.abs(a.cents!))
    .slice(0, 4)
  if (worstCentsRows.length) {
    const details = worstCentsRows
      .map((r) => `${r.label} ${r.cents! > 0 ? '+' : ''}${r.cents}c ${r.cents! > 0 ? '偏高' : '偏低'}`)
      .join('、')
    coaching.push(
      `音准偏差较大的音：${details}：检查按弦是否贴近品丝、力度是否让琴弦过度弯曲，慢速重复这几颗音校准手感。`,
    )
  }
  if (meanAbsCents !== null && meanAbsCents > 20) {
    coaching.push(`音准偏差偏大（平均 ±${meanAbsCents} 音分）：检查按弦位置是否贴近品丝、力度是否让琴弦过度弯曲。`)
  }
  const weakDbRows = rows.filter((r) => r.relDb !== null && r.relDb <= -4)
  if (weakDbRows.length > 0) {
    coaching.push(
      `力度偏弱（${uniqueSpots(weakDbRows, 4)} 低于中位数 4dB 以上）：把该处单独慢速重复，靠指根发力把音量推齐。`,
    )
  }
  if (weakestFingerObj && weakestFingerObj.relDb !== null && weakestFingerObj.relDb < -2.2) {
    coaching.push(`${weakestFingerObj.label}力度偏弱（低于中位数 ${Math.abs(weakestFingerObj.relDb)} dB）：建议降速强化该指的颗粒感。`)
  }
  if (avgClarity !== null && avgClarity < 0.8) {
    coaching.push(`部分音清晰度偏低（${Math.round(avgClarity * 100)}%）：检查是否按得离品丝太远或轻微打品。`)
  }
  if (levelStdDb !== null && levelStdDb > 4) {
    coaching.push(`力度波动偏大（±${levelStdDb} dB）：慢速匀速爬格，感受每颗音落指深度一致。`)
  }
  if (ioiCvPct !== null && ioiCvPct > 14) {
    coaching.push(`整体节奏波动偏大（变异系数 ${ioiCvPct}%）：不必卡死目标速度，先把等距颗粒感稳住再提速。`)
  }
  if (viterbiAppliedCount > 0) {
    coaching.push(
      viterbiAmbiguousCount > 0
        ? `弦品定位已结合整段把位轨迹优化推断（仅针对等音异弦）：其中 ${viterbiAmbiguousCount} 音存在近乎同代价的等音候选（存疑），请以实际按弦为准。`
        : '弦品定位已结合整段把位轨迹优化推断（仅针对等音异弦）：报告中的弦品由整段把位轨迹全局优化得到，实时点亮可能与之略有不同。',
    )
  }
  if (coaching.length === 1) {
    coaching.push('非常扎实！没有明显打品、串弦或闷音，节奏与力度也均匀，可以继续全指板自由爬热身或尝试更快的实测速度。')
  }

  const weakBars = [
    ...new Set(
      rows
        .filter((r, i) => r.status !== 'correct' || stallIdxs.has(i))
        .map((r) => r.barIdx),
    ),
  ].sort((a, b) => a - b)

  return {
    kind: 'spider',
    overallScore,
    grade: gradeOf(overallScore),
    bpm: targetBpm,
    mode: 'free',
    totalNotes,
    correctNotes,
    wrongPitchNotes: 0,
    mutedNotes,
    missedNotes: 0,
    actualBpm,
    weakBars,
    dimensions,
    rows,
    fingerStats,
    metrics,
    coaching,
    evaluatedAt,
  }
}

/**
 * Professional quality evaluators for Spider Walk (爬格子) and 532132 fingerpicking.
 * Computes multi-dimensional scores (0-100), per-finger diagnostics, per-note
 * timing/dynamics traces, and actionable Chinese coaching feedback.
 *
 * Pure TypeScript (no DOM / localStorage imports) so it is fully unit-testable.
 */
import type { EvalKind, PracticeNote } from './lessons.ts'

export type GradeLetter = 'S' | 'A' | 'B' | 'C' | 'D'

export type NoteEvalStatus = 'correct' | 'wrong_pitch' | 'muted' | 'missed'

export interface RecordedAttempt {
  /** Expected note index in the exercise sequence. */
  noteIdx: number
  /** Audio-clock timestamp of the pluck onset (seconds). */
  onsetTimeSec: number
  /** Detected MIDI (null if unclear / muted). */
  detectedMidi: number | null
  /** Cents deviation vs expected MIDI (null if wrong pitch or unclear). */
  cents: number | null
  /** Detector pitch clarity (0..1). */
  clarity: number
  /** Peak RMS in dBFS. */
  peakDb: number
  /** Effective ringing duration (ms), updated on finalize. */
  sustainMs: number
  /** Rough fret-buzz / noise ratio (0..1). */
  buzzRatio: number
  /** Max extraneous non-harmonic string energy relative to played fundamental (0..1). */
  bleedRatio?: number
  /** MIDI of loudest unwanted ringing string when bleedRatio >= 0.30, else null. */
  bleedMidi?: number | null
  /** Lowest pitch clarity observed during strong sustain body (0..1). */
  minBodyClarity?: number
  /** Whether this attempt was scored as pitch-correct (within tolerance). */
  pitchOk: boolean
  /** Whether a wound-string 2nd harmonic was octave-folded. */
  octaveFolded: boolean
}

export interface EvalDimension {
  key: string
  label: string
  weight: number
  score: number
  detail: string
}

export interface NoteEvalRow {
  idx: number
  label: string
  finger: string
  chordName?: string
  barIdx: number
  status: NoteEvalStatus
  /** Deviation from metronome grid in ms (metronome mode only), or from linear fit (follow mode). */
  timingOffsetMs: number | null
  /** Inter-onset interval from previous note (ms). */
  ioiMs: number | null
  /** Peak loudness in dBFS. */
  peakDb: number | null
  /** Loudness relative to exercise median (dB). */
  relDb: number | null
  clarity: number | null
  cents: number | null
  sustainMs: number | null
  sustainRatio: number | null
  /** Whether transitioning from previous note crossed a string (spider) or changed chord (532132). */
  isBoundary: boolean
  /** 0 = 6弦 (low E) .. 5 = 1弦 (high E). */
  stringIdx?: number
  fret?: number
  buzzRatio?: number
  bleedRatio?: number
  bleedMidi?: number | null
  noiseFlag?: 'clean' | 'buzz' | 'bleed' | 'muted' | 'wrong' | 'missed'
  /** Audio-clock onset timestamp (seconds) of this note's attempt, when one was captured. */
  onsetTimeSec?: number
}

export interface FingerStat {
  finger: string
  label: string
  count: number
  hitRate: number // 0..1
  avgClarity: number | null // 0..1
  avgDb: number | null
  /** Relative dB compared to strongest/overall median. */
  relDb: number | null
  avgTimingOffsetMs: number | null
  avgAbsCents: number | null
  avgSustainRatio: number | null
  buzzCount: number
  bleedCount: number
}

export interface StringAreaStat {
  stringIdx: number
  label: string
  count: number
  hitRate: number
  buzzCount: number
  bleedCount: number
  mutedCount: number
  wrongCount: number
  avgClarity: number | null
  avgRelDb: number | null
  avgTimingOffsetMs: number | null
  score: number
}

export interface CrossingStat {
  fromStringIdx: number
  toStringIdx: number
  label: string
  avgIoiMs: number
  penaltyMs: number
}

export interface SpiderSpecificMetrics {
  kind: 'spider'
  ioiCvPct: number | null
  meanAbsTimingMs: number | null
  timingBiasMs: number | null
  meanAbsCents: number | null
  avgClarity: number | null
  levelStdDb: number | null
  avgSustainRatio: number | null
  sameStringIoiMs: number | null
  crossStringIoiMs: number | null
  crossStringPenaltyMs: number | null
  weakestFinger: string | null
  worstTimingFinger: string | null
  buzzCount: number
  bleedCount: number
  cleanNoteRate: number
  avgBuzzRatio: number
  stringStats: StringAreaStat[]
  crossingStats: CrossingStat[]
  weakestString: number | null
  worstCrossing: CrossingStat | null
}

export interface F532132SpecificMetrics {
  kind: 'f532132'
  ioiCvPct: number | null
  meanAbsTimingMs: number | null
  timingBiasMs: number | null
  /** Bass (p) average dB minus treble (i/m/a) average dB. */
  bassTrebleDiffDb: number | null
  /** Max - min average dB among i, m, a. */
  imaSpreadDb: number | null
  /** Diff between the two 3弦(i) plucks per bar (abs mean dB). */
  iConsistencyDb: number | null
  /** Diff between the two 2弦(m) plucks per bar (abs mean dB). */
  mConsistencyDb: number | null
  intraBarIoiMs: number | null
  chordChangeIoiMs: number | null
  chordChangePenaltyMs: number | null
  /** 0..100 index of how uneven the 6-slot rhythm is ("跛脚" score). */
  evennessIndex: number | null
  weakestFinger: string | null
}

export interface EvalReport {
  kind: EvalKind
  overallScore: number
  grade: GradeLetter
  bpm: number
  mode: 'follow' | 'speed' | 'free'
  totalNotes: number
  correctNotes: number
  wrongPitchNotes: number
  mutedNotes: number
  missedNotes: number
  /** Observed effective BPM derived from median IOI. */
  actualBpm: number | null
  /** 0-indexed bars that had wrong/muted/missed notes or heavy hesitation. */
  weakBars: number[]
  dimensions: EvalDimension[]
  rows: NoteEvalRow[]
  fingerStats: FingerStat[]
  metrics: SpiderSpecificMetrics | F532132SpecificMetrics
  coaching: string[]
  evaluatedAt: number
}

export interface SimpleRunSummary {
  passed: boolean
  score: number
  accuracy: { hit: number; total: number; label: string; weakBars: number[] }
  rhythm: { label: string; meanAbsMs: number | null; biasMs: number | null; slowBoundaryBar: number | null }
  clarity: { label: string; mutedStrings: string[] }
  headline: string
  nextTip: string
}

export interface StrumAttemptRecord {
  idx: number
  barIdx: number
  chordName: string
  onsetTimeSec: number
  timingOffsetMs: number | null
  passed: boolean
  coverage: number
  mutedBassHit: boolean
  message: string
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

function gradeOf(score: number): GradeLetter {
  if (score >= 92) return 'S'
  if (score >= 82) return 'A'
  if (score >= 70) return 'B'
  if (score >= 55) return 'C'
  return 'D'
}

function linearFitOffsets(points: Array<{ beat: number; timeSec: number }>): {
  offsetsMs: Map<number, number>
  slopeSecPerBeat: number | null
} {
  const offsetsMs = new Map<number, number>()
  if (points.length < 2) return { offsetsMs, slopeSecPerBeat: null }
  const mx = mean(points.map((p) => p.beat))!
  const my = mean(points.map((p) => p.timeSec))!
  let num = 0
  let den = 0
  for (const p of points) {
    const dx = p.beat - mx
    num += dx * (p.timeSec - my)
    den += dx * dx
  }
  if (den <= 1e-9) return { offsetsMs, slopeSecPerBeat: null }
  const slope = num / den
  const intercept = my - slope * mx
  points.forEach((p, idx) => {
    offsetsMs.set(idx, Math.round((p.timeSec - (intercept + slope * p.beat)) * 1000))
  })
  return { offsetsMs, slopeSecPerBeat: slope }
}

function scoreIoiCv(cvPct: number | null): number {
  if (cvPct === null) return 60
  // ≤ 4%: 100 (pro tight), 10%: 85, 20%: 60, ≥ 35%: 25
  if (cvPct <= 4) return 100
  if (cvPct <= 10) return Math.round(100 - ((cvPct - 4) / 6) * 15)
  if (cvPct <= 22) return Math.round(85 - ((cvPct - 10) / 12) * 30)
  return Math.round(clamp(55 - ((cvPct - 22) / 18) * 35, 15, 55))
}

function scoreStdDb(stdDb: number | null): number {
  if (stdDb === null) return 60
  // ≤ 1.5 dB: 100, 3 dB: 85, 5 dB: 65, 8 dB: 35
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
  // Typical DI guitar clarity: 0.93+ crisp, 0.85 good, 0.72 slightly buzzy/weak
  return Math.round(clamp(((avgClarity - 0.62) / 0.34) * 100, 10, 100))
}

function scoreSustain(avgRatio: number | null): number {
  if (avgRatio === null) return 55
  // Ideal: note sustains cleanly >= 70% of beat slot
  if (avgRatio >= 0.75) return 100
  if (avgRatio >= 0.55) return Math.round(75 + ((avgRatio - 0.55) / 0.2) * 25)
  return Math.round(clamp((avgRatio / 0.55) * 75, 15, 75))
}

function scorePenaltyMs(penaltyMs: number | null): number {
  if (penaltyMs === null) return 80
  const absP = Math.max(0, penaltyMs)
  if (absP <= 15) return 100
  if (absP <= 45) return Math.round(100 - ((absP - 15) / 30) * 18)
  if (absP <= 100) return Math.round(82 - ((absP - 45) / 55) * 32)
  return Math.round(clamp(50 - ((absP - 100) / 100) * 35, 15, 50))
}

function scoreTimingAbs(absMs: number | null): number {
  if (absMs === null) return 65
  if (absMs <= 18) return 100
  if (absMs <= 40) return Math.round(100 - ((absMs - 18) / 22) * 16)
  if (absMs <= 80) return Math.round(84 - ((absMs - 40) / 40) * 30)
  return Math.round(clamp(54 - ((absMs - 80) / 70) * 35, 15, 54))
}

export function evaluateExercise(
  kind: EvalKind,
  expected: PracticeNote[],
  attemptsByIdx: Map<number, RecordedAttempt>,
  opts: {
    bpm: number
    mode: 'follow' | 'speed'
    /** AudioContext timestamp of note index 0's beat (metronome mode). */
    gridStartSec?: number | null
  },
): EvalReport {
  const secPerBeat = 60 / Math.max(30, opts.bpm)
  const totalNotes = expected.length

  // Expected beat step between consecutive notes
  const expectedStepBeats = (i: number) => {
    if (i <= 0) return 0.5
    const a = expected[i - 1].beat ?? (i - 1) * 0.5
    const b = expected[i].beat ?? i * 0.5
    return Math.max(0.125, b - a)
  }

  // Build valid onset points for linear-fit timing when in follow mode
  const validPoints: Array<{ beat: number; timeSec: number; noteIdx: number }> = []
  expected.forEach((note, i) => {
    const a = attemptsByIdx.get(i)
    if (a) validPoints.push({ beat: note.beat ?? i * 0.5, timeSec: a.onsetTimeSec, noteIdx: i })
  })
  const fit = linearFitOffsets(validPoints.map((p) => ({ beat: p.beat, timeSec: p.timeSec })))
  const fitByNoteIdx = new Map<number, number>()
  validPoints.forEach((p, k) => {
    const off = fit.offsetsMs.get(k)
    if (off !== undefined) fitByNoteIdx.set(p.noteIdx, off)
  })

  // Median loudness across all captured attempts
  const allDbs = [...attemptsByIdx.values()].map((a) => a.peakDb).filter((d) => Number.isFinite(d) && d > -100)
  const medianDb = median(allDbs)

  // Pre-compute normalized IOIs so follow-mode sustain uses observed tempo instead of nominal slider BPM
  const preNormalizedIoisMs: number[] = []
  expected.forEach((_note, i) => {
    if (i === 0) return
    const att = attemptsByIdx.get(i)
    const prevAtt = attemptsByIdx.get(i - 1)
    if (!att || !prevAtt || att.onsetTimeSec <= prevAtt.onsetTimeSec) return
    const stepBeats = expectedStepBeats(i)
    const ioiMs = (att.onsetTimeSec - prevAtt.onsetTimeSec) * 1000
    if (ioiMs > 40 && ioiMs < stepBeats * secPerBeat * 3500) {
      preNormalizedIoisMs.push(ioiMs / stepBeats)
    }
  })
  const observedBeatMs =
    opts.mode === 'follow' && preNormalizedIoisMs.length >= 2
      ? (median(preNormalizedIoisMs) ?? secPerBeat * 1000)
      : secPerBeat * 1000

  let correctNotes = 0
  let wrongPitchNotes = 0
  let mutedNotes = 0
  let missedNotes = 0

  const normalizedIoisMs: number[] = [] // normalized per 1 expected slot step
  const rawCentsList: number[] = []
  const clarityList: number[] = []
  const timingOffsets: number[] = []
  const sustainRatios: number[] = []

  const rows: NoteEvalRow[] = expected.map((note, i) => {
    const att = attemptsByIdx.get(i)
    const prevNote = i > 0 ? expected[i - 1] : null
    const prevAtt = i > 0 ? attemptsByIdx.get(i - 1) : null
    const finger = kind === 'spider' ? `${note.leftFinger ?? 1}指` : (note.finger ?? 'p')
    const barIdx = note.barIdx ?? 0
    const isBoundary =
      i > 0 &&
      (kind === 'spider'
        ? note.stringIdx !== prevNote!.stringIdx
        : barIdx !== (prevNote!.barIdx ?? 0))

    if (!att) {
      missedNotes++
      return {
        idx: i,
        label: note.slotLabel ?? `${6 - note.stringIdx}弦${note.fret}`,
        finger,
        chordName: note.chordName,
        barIdx,
        status: 'missed',
        timingOffsetMs: null,
        ioiMs: null,
        peakDb: null,
        relDb: null,
        clarity: null,
        cents: null,
        sustainMs: null,
        sustainRatio: null,
        isBoundary,
        stringIdx: note.stringIdx,
        fret: note.fret,
        buzzRatio: 0,
        bleedRatio: 0,
        bleedMidi: null,
        noiseFlag: 'missed',
      }
    }

    let status: NoteEvalStatus = 'correct'
    if (att.detectedMidi === null || att.clarity < 0.65) {
      status = 'muted'
      mutedNotes++
    } else if (!att.pitchOk) {
      status = 'wrong_pitch'
      wrongPitchNotes++
    } else {
      correctNotes++
    }

    const buzzRatio = Math.round((att.buzzRatio ?? 0) * 100) / 100
    const bleedRatio = Math.round((att.bleedRatio ?? 0) * 100) / 100
    const bleedMidi = att.bleedMidi ?? null
    const hasBuzz =
      buzzRatio >= 0.25 ||
      (att.minBodyClarity !== undefined && att.minBodyClarity < 0.72 && att.clarity < 0.84)
    const hasBleed = bleedRatio >= 0.3
    const noiseFlag: NoteEvalRow['noiseFlag'] =
      status === 'wrong_pitch'
        ? 'wrong'
        : status === 'muted'
          ? 'muted'
          : hasBuzz
            ? 'buzz'
            : hasBleed
              ? 'bleed'
              : 'clean'

    const stepBeats = expectedStepBeats(i)
    const expectedSlotMs = stepBeats * secPerBeat * 1000
    const ioiMs = prevAtt && att.onsetTimeSec > prevAtt.onsetTimeSec
      ? Math.round((att.onsetTimeSec - prevAtt.onsetTimeSec) * 1000)
      : null
    if (ioiMs !== null && ioiMs > 40 && ioiMs < expectedSlotMs * 3.5) {
      normalizedIoisMs.push(ioiMs / stepBeats) // ms per quarter beat
    }

    let timingOffsetMs: number | null = null
    if (opts.mode === 'speed' && opts.gridStartSec != null) {
      const targetSec = opts.gridStartSec + (note.beat ?? i * 0.5) * secPerBeat
      timingOffsetMs = Math.round((att.onsetTimeSec - targetSec) * 1000)
    } else {
      timingOffsetMs = fitByNoteIdx.get(i) ?? null
    }
    if (timingOffsetMs !== null) timingOffsets.push(timingOffsetMs)

    const nextSlotBeats = i < expected.length - 1 ? Math.max(0.125, (expected[i + 1].beat ?? (i + 1) * 0.5) - (note.beat ?? i * 0.5)) : 0.5
    const targetDurMs = nextSlotBeats * observedBeatMs
    const sustainRatio = att.sustainMs > 0 ? clamp(att.sustainMs / targetDurMs, 0, 1.5) : null
    if (sustainRatio !== null) sustainRatios.push(Math.min(1, sustainRatio))

    if (att.cents !== null && status === 'correct') rawCentsList.push(Math.abs(att.cents))
    if (att.clarity > 0) clarityList.push(att.clarity)

    const relDb = medianDb !== null ? Math.round((att.peakDb - medianDb) * 10) / 10 : null

    return {
      idx: i,
      label: note.slotLabel ?? `${6 - note.stringIdx}弦${note.fret}`,
      finger,
      chordName: note.chordName,
      barIdx,
      status,
      timingOffsetMs,
      ioiMs,
      peakDb: Math.round(att.peakDb * 10) / 10,
      relDb,
      clarity: Math.round(att.clarity * 100) / 100,
      cents: att.cents,
      sustainMs: att.sustainMs,
      sustainRatio: sustainRatio !== null ? Math.round(sustainRatio * 100) / 100 : null,
      isBoundary,
      stringIdx: note.stringIdx,
      fret: note.fret,
      buzzRatio,
      bleedRatio,
      bleedMidi,
      noiseFlag,
      onsetTimeSec: att.onsetTimeSec,
    }
  })

  // Common aggregate metrics
  const ioiMean = mean(normalizedIoisMs)
  const ioiStd = stdDev(normalizedIoisMs)
  const ioiCvPct = ioiMean && ioiMean > 0 && ioiStd !== null ? Math.round((ioiStd / ioiMean) * 1000) / 10 : null
  const actualBpm = ioiMean && ioiMean > 0 ? Math.round(60000 / ioiMean) : null
  const meanAbsTimingMs = timingOffsets.length ? Math.round(mean(timingOffsets.map(Math.abs))!) : null
  const timingBiasMs = timingOffsets.length ? Math.round(mean(timingOffsets)!) : null
  const meanAbsCents = rawCentsList.length ? Math.round(mean(rawCentsList)! * 10) / 10 : null
  const avgClarity = clarityList.length ? Math.round(mean(clarityList)! * 1000) / 1000 : null
  const levelStdDb = allDbs.length >= 2 ? Math.round(stdDev(allDbs)! * 10) / 10 : null
  const avgSustainRatio = sustainRatios.length ? Math.round(mean(sustainRatios)! * 100) / 100 : null
  const hitRate = totalNotes > 0 ? correctNotes / totalNotes : 0

  // Per-finger breakdown
  const fingerKeys = kind === 'spider' ? ['1指', '2指', '3指', '4指'] : ['p', 'i', 'm', 'a']
  const fingerLabels: Record<string, string> = {
    '1指': '1指（食）',
    '2指': '2指（中）',
    '3指': '3指（无名）',
    '4指': '4指（小）',
    p: 'p（拇指）',
    i: 'i（食指）',
    m: 'm（中指）',
    a: 'a（无名）',
  }
  const fingerStats: FingerStat[] = fingerKeys
    .map((f) => {
      const fRows = rows.filter((r) => r.finger === f)
      if (!fRows.length) return null
      const fCorrect = fRows.filter((r) => r.status === 'correct').length
      const fClarity = mean(fRows.map((r) => r.clarity).filter((x): x is number => x !== null))
      const fDb = mean(fRows.map((r) => r.peakDb).filter((x): x is number => x !== null))
      const fRel = medianDb !== null && fDb !== null ? Math.round((fDb - medianDb) * 10) / 10 : null
      const fTiming = mean(fRows.map((r) => r.timingOffsetMs).filter((x): x is number => x !== null))
      const fCents = mean(fRows.map((r) => r.cents).filter((x): x is number => x !== null).map(Math.abs))
      const fSus = mean(fRows.map((r) => r.sustainRatio).filter((x): x is number => x !== null))
      return {
        finger: f,
        label: fingerLabels[f] ?? f,
        count: fRows.length,
        hitRate: fCorrect / fRows.length,
        avgClarity: fClarity !== null ? Math.round(fClarity * 100) / 100 : null,
        avgDb: fDb !== null ? Math.round(fDb * 10) / 10 : null,
        relDb: fRel,
        avgTimingOffsetMs: fTiming !== null ? Math.round(fTiming) : null,
        avgAbsCents: fCents !== null ? Math.round(fCents * 10) / 10 : null,
        avgSustainRatio: fSus !== null ? Math.round(fSus * 100) / 100 : null,
        buzzCount: fRows.filter((r) => r.noiseFlag === 'buzz').length,
        bleedCount: fRows.filter((r) => r.noiseFlag === 'bleed').length,
      }
    })
    .filter((x): x is FingerStat => x !== null)

  const coaching: string[] = []
  let dimensions: EvalDimension[]
  let metrics: SpiderSpecificMetrics | F532132SpecificMetrics

  if (kind === 'spider') {
    const sameIois = rows.filter((r, i) => i > 0 && !r.isBoundary && r.ioiMs !== null).map((r) => r.ioiMs!)
    const crossIois = rows.filter((r, i) => i > 0 && r.isBoundary && r.ioiMs !== null).map((r) => r.ioiMs!)
    const sameStringIoiMs = sameIois.length ? Math.round(median(sameIois)!) : null
    const crossStringIoiMs = crossIois.length ? Math.round(median(crossIois)!) : null
    const crossStringPenaltyMs =
      sameStringIoiMs !== null && crossStringIoiMs !== null ? crossStringIoiMs - sameStringIoiMs : null

    // Noise & cleanliness metrics
    const buzzRows = rows.filter((r) => r.noiseFlag === 'buzz')
    const bleedRows = rows.filter((r) => r.noiseFlag === 'bleed')
    const buzzCount = buzzRows.length
    const bleedCount = bleedRows.length
    const cleanNoteCount = rows.filter((r) => r.noiseFlag === 'clean').length
    const cleanNoteRate = totalNotes > 0 ? Math.round((cleanNoteCount / totalNotes) * 1000) / 1000 : 1
    const buzzValues = rows
      .filter((r) => r.status !== 'missed')
      .map((r) => r.buzzRatio ?? 0)
    const avgBuzzRatio = buzzValues.length
      ? Math.round((mean(buzzValues) ?? 0) * 1000) / 1000
      : 0

    // Per-string health stats (ordered 6弦 0 .. 1弦 5)
    const presentStrings = [...new Set(expected.map((n) => n.stringIdx))].sort((a, b) => a - b)
    const stringStats: StringAreaStat[] = presentStrings.map((sIdx) => {
      const sRows = rows.filter((r) => r.stringIdx === sIdx)
      const sCorrect = sRows.filter((r) => r.status === 'correct').length
      const sBuzz = sRows.filter((r) => r.noiseFlag === 'buzz').length
      const sBleed = sRows.filter((r) => r.noiseFlag === 'bleed').length
      const sMuted = sRows.filter((r) => r.status === 'muted').length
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
        sRows.length > 0
          ? ((sBuzz * 18 + sBleed * 14 + sMuted * 22 + sWrong * 18) / sRows.length)
          : 0
      const timingPenalty = sAbsTiming !== null ? Math.min(25, Math.max(0, (sAbsTiming - 18) * 0.35)) : 0
      const clarityPart = sClarity !== null ? scoreClarity(sClarity) : 50
      const score = Math.round(
        clamp(sHitRate * 65 + clarityPart * 0.35 - noisePenalty - timingPenalty, 0, 100),
      )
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

    // Cross-string pair stats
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

    const weakest = [...fingerStats]
      .filter((f) => f.avgDb !== null)
      .sort((a, b) => a.avgDb! - b.avgDb!)[0]
    const worstTiming = [...fingerStats]
      .filter((f) => f.avgTimingOffsetMs !== null)
      .sort((a, b) => Math.abs(b.avgTimingOffsetMs!) - Math.abs(a.avgTimingOffsetMs!))[0]

    const pitchClarityScore = Math.round(
      hitRate * 55 + (scoreCents(meanAbsCents) * 0.2 + scoreClarity(avgClarity) * 0.25),
    )
    const timingScore =
      opts.mode === 'speed'
        ? Math.round(scoreIoiCv(ioiCvPct) * 0.65 + scoreTimingAbs(meanAbsTimingMs) * 0.35)
        : scoreIoiCv(ioiCvPct)
    const cleanlinessScore = Math.round(
      clamp(
        100 -
          ((buzzCount * 1.0 + bleedCount * 0.85 + mutedNotes * 1.15) / Math.max(1, totalNotes)) * 120 -
          avgBuzzRatio * 35,
        10,
        100,
      ),
    )
    const dynamicsScore = scoreStdDb(levelStdDb)
    const sustainScore = scoreSustain(avgSustainRatio)
    const crossingScore = scorePenaltyMs(crossStringPenaltyMs)

    dimensions = [
      {
        key: 'pitch',
        label: '音准与清晰度',
        weight: 0.2,
        score: clamp(pitchClarityScore, 0, 100),
        detail: `命中 ${Math.round(hitRate * 100)}% · 平均偏差 ±${meanAbsCents ?? '--'} 音分 · 清晰度 ${avgClarity !== null ? Math.round(avgClarity * 100) + '%' : '--'}`,
      },
      {
        key: 'timing',
        label: '节奏稳定度',
        weight: 0.25,
        score: clamp(timingScore, 0, 100),
        detail: `间隔变异 ${ioiCvPct ?? '--'}%${meanAbsTimingMs !== null ? ` · 偏差 ±${meanAbsTimingMs}ms` : ''}`,
      },
      {
        key: 'cleanliness',
        label: '杂音与洁净度',
        weight: 0.15,
        score: cleanlinessScore,
        detail: `干净率 ${Math.round(cleanNoteRate * 100)}% · 打品 ${buzzCount} · 串弦 ${bleedCount}`,
      },
      {
        key: 'dynamics',
        label: '力度均匀度',
        weight: 0.15,
        score: clamp(dynamicsScore, 0, 100),
        detail: `音量波动 ±${levelStdDb ?? '--'} dB`,
      },
      {
        key: 'sustain',
        label: '延音连贯度',
        weight: 0.15,
        score: clamp(sustainScore, 0, 100),
        detail: `平均延音保持 ${avgSustainRatio !== null ? Math.round(avgSustainRatio * 100) + '%' : '--'}`,
      },
      {
        key: 'crossing',
        label: '跨弦流畅度',
        weight: 0.1,
        score: clamp(crossingScore, 0, 100),
        detail: crossStringPenaltyMs !== null ? `跨弦多耗时 ${crossStringPenaltyMs > 0 ? '+' : ''}${crossStringPenaltyMs}ms` : '单弦练习',
      },
    ]

    metrics = {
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
      weakestFinger: weakest?.finger ?? null,
      worstTimingFinger: worstTiming?.finger ?? null,
      buzzCount,
      bleedCount,
      cleanNoteRate,
      avgBuzzRatio,
      stringStats,
      crossingStats,
      weakestString,
      worstCrossing,
    }

    // Targeted coaching
    if (buzzCount > 0) {
      const spots = buzzRows
        .slice(0, 4)
        .map((r) => `${6 - (r.stringIdx ?? 0)}弦${r.fret ?? ''}品(${r.finger})`)
        .join('、')
      coaching.push(
        `检测到 ${buzzCount} 处打品/杂音（${spots}）：指尖尽量贴品格右端紧贴靠琴体一侧品丝内侧垂直按弦，不要按在品格太靠左（靠琴头）的位置。`,
      )
    }
    if (bleedCount > 0) {
      const spots = bleedRows
        .slice(0, 4)
        .map((r) => {
          const offender = r.bleedMidi !== null && r.bleedMidi !== undefined ? `余音${midiToName(r.bleedMidi)}` : '邻弦余音'
          return `${6 - (r.stringIdx ?? 0)}弦${r.fret ?? ''}品(${offender})`
        })
        .join('、')
      coaching.push(
        `检测到 ${bleedCount} 处串弦/余音杂音（${spots}）：换弦时用右手掌根轻靠低音弦，或左手食指轻触邻弦做好止音。`,
      )
    }
    if (worstCrossing && worstCrossing.penaltyMs > 45) {
      coaching.push(
        `跨弦明显卡顿（${worstCrossing.label} 比同弦慢 ${worstCrossing.penaltyMs}ms）：换弦时提前半拍预备下一根落指，动作不要抬高。`,
      )
    } else if (crossStringPenaltyMs !== null && crossStringPenaltyMs > 45) {
      coaching.push(`跨弦明显卡顿（比同弦慢 ${crossStringPenaltyMs}ms）：换弦时提前半拍预备第一根落指，动作不要抬高。`)
    }
    if (weakest && weakest.relDb !== null && weakest.relDb < -2.2) {
      coaching.push(`${weakest.label}力度偏弱（低于中位数 ${Math.abs(weakest.relDb)} dB）：建议切到 1-4-2-3 模式降 10 BPM 强化。`)
    }
    if (worstTiming && worstTiming.avgTimingOffsetMs !== null && Math.abs(worstTiming.avgTimingOffsetMs) > 25) {
      const dir = worstTiming.avgTimingOffsetMs > 0 ? '偏慢' : '抢拍'
      coaching.push(`${worstTiming.label}平均${dir} ${Math.abs(worstTiming.avgTimingOffsetMs)}ms：注意该指落弦节奏与节拍对齐。`)
    }
    if (avgSustainRatio !== null && avgSustainRatio < 0.55) {
      coaching.push(`延音偏短（仅保持拍长的 ${Math.round(avgSustainRatio * 100)}%）：可能是抬指过早产生断奏，下一根手指落下前保持前指按住。`)
    }
    if (avgClarity !== null && avgClarity < 0.8) {
      coaching.push(`部分音清晰度偏低（${Math.round(avgClarity * 100)}%）：检查是否按得离品丝太远或轻微打品。`)
    }
    if (ioiCvPct !== null && ioiCvPct > 14) {
      coaching.push(`整体节奏波动偏大（变异系数 ${ioiCvPct}%）：建议降 10 BPM 开着节拍评估稳住等距颗粒感。`)
    }
    if (coaching.length === 0) {
      coaching.push('非常扎实！音准、杂音控制、四指均匀度和节奏都非常稳定，可以尝试提升 8–10 BPM 或切换 1-3-2-4 / 1-4-2-3 / 1-2-4-3 进阶。')
    }
  } else {
    // 532132 fingerpicking evaluation
    const byFinger = new Map(fingerStats.map((f) => [f.finger, f]))
    const pStat = byFinger.get('p')
    const iStat = byFinger.get('i')
    const mStat = byFinger.get('m')
    const aStat = byFinger.get('a')
    const trebleDbs = [iStat?.avgDb, mStat?.avgDb, aStat?.avgDb].filter((x): x is number => x !== null && x !== undefined)
    const bassTrebleDiffDb =
      pStat?.avgDb != null && trebleDbs.length > 0
        ? Math.round((pStat.avgDb - mean(trebleDbs)!) * 10) / 10
        : null
    const imaSpreadDb = trebleDbs.length >= 2 ? Math.round((Math.max(...trebleDbs) - Math.min(...trebleDbs)) * 10) / 10 : null

    // Consistency between the two 3弦(i) plucks & two 2弦(m) plucks inside each bar
    const iDiffs: number[] = []
    const mDiffs: number[] = []
    const barIds = [...new Set(rows.map((r) => r.barIdx))]
    for (const b of barIds) {
      const bRows = rows.filter((r) => r.barIdx === b)
      const is = bRows.filter((r) => r.finger === 'i' && r.peakDb !== null).map((r) => r.peakDb!)
      const ms = bRows.filter((r) => r.finger === 'm' && r.peakDb !== null).map((r) => r.peakDb!)
      if (is.length >= 2) iDiffs.push(Math.abs(is[0] - is[1]))
      if (ms.length >= 2) mDiffs.push(Math.abs(ms[0] - ms[1]))
    }
    const iConsistencyDb = iDiffs.length ? Math.round(mean(iDiffs)! * 10) / 10 : null
    const mConsistencyDb = mDiffs.length ? Math.round(mean(mDiffs)! * 10) / 10 : null

    const intraIois = rows.filter((r, i) => i > 0 && !r.isBoundary && r.ioiMs !== null).map((r) => r.ioiMs!)
    const changeIois = rows.filter((r, i) => i > 0 && r.isBoundary && r.ioiMs !== null).map((r) => r.ioiMs!)
    const intraBarIoiMs = intraIois.length ? Math.round(median(intraIois)!) : null
    const chordChangeIoiMs = changeIois.length ? Math.round(median(changeIois)!) : null
    const chordChangePenaltyMs =
      intraBarIoiMs !== null && chordChangeIoiMs !== null ? chordChangeIoiMs - intraBarIoiMs : null

    // Balance score: bass should be ~0 to +4 dB above treble; i-m-a spread ideally ≤ 2.5 dB
    let balanceScore = 80
    if (bassTrebleDiffDb !== null) {
      const idealDist = bassTrebleDiffDb >= -0.5 && bassTrebleDiffDb <= 4.5
        ? 0
        : Math.min(Math.abs(bassTrebleDiffDb + 0.5), Math.abs(bassTrebleDiffDb - 4.5))
      const bassSub = clamp(100 - idealDist * 11, 25, 100)
      const imaSub = imaSpreadDb !== null ? scoreStdDb(imaSpreadDb * 0.55) : 80
      balanceScore = Math.round(bassSub * 0.5 + imaSub * 0.5)
    }

    const pitchScore = Math.round(hitRate * 65 + scoreClarity(avgClarity) * 0.35)
    const evennessIndex = scoreIoiCv(ioiCvPct)
    const rhythmScore =
      opts.mode === 'speed'
        ? Math.round(evennessIndex * 0.65 + scoreTimingAbs(meanAbsTimingMs) * 0.35)
        : evennessIndex
    const sustainScore = scoreSustain(avgSustainRatio)
    const changeScore = scorePenaltyMs(chordChangePenaltyMs)

    const weakest = [...fingerStats]
      .filter((f) => f.avgDb !== null)
      .sort((a, b) => a.avgDb! - b.avgDb!)[0]

    dimensions = [
      {
        key: 'pitch',
        label: '指序与音高',
        weight: 0.25,
        score: clamp(pitchScore, 0, 100),
        detail: `命中 ${Math.round(hitRate * 100)}% · 清晰度 ${avgClarity !== null ? Math.round(avgClarity * 100) + '%' : '--'}`,
      },
      {
        key: 'rhythm',
        label: '节奏均匀度',
        weight: 0.25,
        score: clamp(rhythmScore, 0, 100),
        detail: `变异系数 ${ioiCvPct ?? '--'}%${meanAbsTimingMs !== null ? ` · 偏差 ±${meanAbsTimingMs}ms` : ''}`,
      },
      {
        key: 'balance',
        label: '四指音量平衡',
        weight: 0.25,
        score: clamp(balanceScore, 0, 100),
        detail: `低/高音差 ${bassTrebleDiffDb !== null ? (bassTrebleDiffDb > 0 ? '+' : '') + bassTrebleDiffDb + 'dB' : '--'} · i/m/a 跨度 ${imaSpreadDb ?? '--'}dB`,
      },
      {
        key: 'sustain',
        label: '延音与颗粒度',
        weight: 0.15,
        score: clamp(sustainScore, 0, 100),
        detail: `平均延音保持 ${avgSustainRatio !== null ? Math.round(avgSustainRatio * 100) + '%' : '--'}`,
      },
      {
        key: 'change',
        label: '和弦衔接',
        weight: 0.1,
        score: clamp(changeScore, 0, 100),
        detail: chordChangePenaltyMs !== null ? `换和弦延迟 ${chordChangePenaltyMs > 0 ? '+' : ''}${chordChangePenaltyMs}ms` : '同和弦循环',
      },
    ]

    metrics = {
      kind: 'f532132',
      ioiCvPct,
      meanAbsTimingMs,
      timingBiasMs,
      bassTrebleDiffDb,
      imaSpreadDb,
      iConsistencyDb,
      mConsistencyDb,
      intraBarIoiMs,
      chordChangeIoiMs,
      chordChangePenaltyMs,
      evennessIndex,
      weakestFinger: weakest?.finger ?? null,
    }

    if (bassTrebleDiffDb !== null && bassTrebleDiffDb < -1) {
      coaching.push(`拇指低音偏轻（比高音弦轻 ${Math.abs(bassTrebleDiffDb)} dB）：p 指靠指侧发力，把根音衬托得更稳更暖。`)
    } else if (bassTrebleDiffDb !== null && bassTrebleDiffDb > 6) {
      coaching.push(`拇指低音过重（盖过高音弦 ${bassTrebleDiffDb} dB）：稍微收一点 p 指力度，让 3/2/1 弦旋律层更透亮。`)
    }
    if (imaSpreadDb !== null && imaSpreadDb > 3.5) {
      const weakTreble = [iStat, mStat, aStat]
        .filter((s): s is FingerStat => s !== undefined && s.avgDb !== null)
        .sort((a, b) => a.avgDb! - b.avgDb!)[0]
      if (weakTreble) {
        coaching.push(`高音三指力度不够均匀（跨度 ${imaSpreadDb} dB），${weakTreble.label}偏弱：单独慢速加重训练该指发力。`)
      }
    }
    if (chordChangePenaltyMs !== null && chordChangePenaltyMs > 45) {
      coaching.push(`换和弦衔接偏慢（小节首音慢 ${chordChangePenaltyMs}ms）：提前半拍准备低音根音指，高音空弦可借机换型。`)
    }
    if (ioiCvPct !== null && ioiCvPct > 13) {
      coaching.push(`有轻微“跛脚 532132”现象（变异系数 ${ioiCvPct}%）：数着 “1-and-2-and-3-and” 保持六个八分音符等距。`)
    }
    if (iConsistencyDb !== null && iConsistencyDb > 3.2) {
      coaching.push(`同一小节内两次 3 弦(i)力度不一致（平均差 ${iConsistencyDb} dB），回弹时保持同样的触弦深度。`)
    }
    if (coaching.length === 0) {
      coaching.push('532132 非常均衡流畅！节奏、四指平衡与衔接都达标，可以尝试加快 BPM 或挑战 C–G–Am–Em 换和弦。')
    }
  }

  const overallScore = Math.round(
    dimensions.reduce((acc, d) => acc + d.score * d.weight, 0),
  )

  const weakBars = [...new Set(rows.filter((r) => r.status !== 'correct').map((r) => r.barIdx))].sort(
    (a, b) => a - b,
  )

  return {
    kind,
    overallScore,
    grade: gradeOf(overallScore),
    bpm: opts.bpm,
    mode: opts.mode,
    totalNotes,
    correctNotes,
    wrongPitchNotes,
    mutedNotes,
    missedNotes,
    actualBpm,
    weakBars,
    dimensions,
    rows,
    fingerStats,
    metrics,
    coaching,
    evaluatedAt: Date.now(),
  }
}

export function evaluateSimpleRun(
  expected: PracticeNote[],
  attemptsByIdx: Map<number, RecordedAttempt>,
  opts: {
    bpm: number
    mode: 'follow' | 'speed'
    gridStartSec?: number | null
  },
): SimpleRunSummary {
  const total = expected.length
  const secPerBeat = 60 / Math.max(30, opts.bpm)
  let hit = 0
  const weakBarSet = new Set<number>()
  const mutedStringSet = new Set<string>()
  const absTimings: number[] = []
  const rawTimings: number[] = []
  let slowBoundaryBar: number | null = null
  let worstBoundaryMs = 60

  expected.forEach((note, i) => {
    const barIdx = note.barIdx ?? Math.floor(i / 4)
    const att = attemptsByIdx.get(i)
    if (!att) {
      weakBarSet.add(barIdx)
      return
    }
    if (att.pitchOk) {
      hit++
    } else {
      weakBarSet.add(barIdx)
      if (att.detectedMidi === null || att.clarity < 0.7) {
        mutedStringSet.add(`${6 - note.stringIdx}弦`)
      }
    }

    if (opts.mode === 'speed' && opts.gridStartSec != null) {
      const targetSec = opts.gridStartSec + (note.beat ?? i * 0.5) * secPerBeat
      const offMs = Math.round((att.onsetTimeSec - targetSec) * 1000)
      absTimings.push(Math.abs(offMs))
      rawTimings.push(offMs)
      if (i > 0 && barIdx !== (expected[i - 1].barIdx ?? Math.floor((i - 1) / 4))) {
        if (offMs > worstBoundaryMs) {
          worstBoundaryMs = offMs
          slowBoundaryBar = barIdx
        }
      }
    }
  })

  const weakBars = [...weakBarSet].sort((a, b) => a - b)
  const mutedStrings = [...mutedStringSet]
  const meanAbsMs = absTimings.length ? Math.round(mean(absTimings)!) : null
  const biasMs = rawTimings.length ? Math.round(mean(rawTimings)!) : null
  const hitRate = total > 0 ? hit / total : 0
  const passed = hitRate >= 0.8 && (meanAbsMs === null || meanAbsMs <= 95)
  const score = Math.round(
    clamp(
      hitRate * 75 + (meanAbsMs !== null ? scoreTimingAbs(meanAbsMs) * 0.25 : 25),
      0,
      100,
    ),
  )

  const rhythmLabel =
    meanAbsMs === null
      ? '跟弹学懂模式（不计拍速）'
      : meanAbsMs <= 35
        ? `非常稳（平均偏差 ±${meanAbsMs}ms）`
        : meanAbsMs <= 70
          ? `基本稳（平均${biasMs && biasMs > 15 ? '偏慢' : biasMs && biasMs < -15 ? '偏快' : '偏差'} ±${meanAbsMs}ms）`
          : `拍子不稳（平均偏差 ±${meanAbsMs}ms）`

  const clarityLabel =
    mutedStrings.length === 0
      ? '颗颗清晰，没有明显闷音'
      : `${mutedStrings.join('、')} 出现闷音/打品`

  let nextTip: string
  if (weakBars.length > 0) {
    nextTip = `建议点击下方「只复练第 ${weakBars[0] + 1} 小节」，单独把出错小节练顺。`
  } else if (slowBoundaryBar !== null) {
    nextTip = `第 ${slowBoundaryBar + 1} 小节开头换弦/换和弦略慢，提前半拍准备左手。`
  } else if (mutedStrings.length > 0) {
    nextTip = `${mutedStrings.join('、')} 有闷音，检查左手指尖是否立起、贴品格右端紧贴靠琴体一侧品丝内侧。`
  } else if (passed) {
    nextTip = '这组已经过关！可以点右上角「下一课」继续，或把速度调高 5 BPM 巩固。'
  } else {
    nextTip = '先把速度降到慢速档（70%），练稳再提速。'
  }

  return {
    passed,
    score,
    accuracy: {
      hit,
      total,
      label: `命中 ${hit}/${total} 音`,
      weakBars,
    },
    rhythm: {
      label: rhythmLabel,
      meanAbsMs,
      biasMs,
      slowBoundaryBar,
    },
    clarity: {
      label: clarityLabel,
      mutedStrings,
    },
    headline: passed ? `过关！命中 ${hit}/${total} 音` : `命中 ${hit}/${total} 音，再打磨一下`,
    nextTip,
  }
}

export function evaluateStrumRun(
  totalExpected: number,
  records: readonly StrumAttemptRecord[],
): SimpleRunSummary {
  const hit = records.filter((r) => r.passed).length
  const weakBarSet = new Set<number>()
  const mutedBars = new Set<string>()
  const absTimings: number[] = []
  const rawTimings: number[] = []

  for (const r of records) {
    if (!r.passed) weakBarSet.add(r.barIdx)
    if (r.mutedBassHit) mutedBars.add(`${r.chordName}(误扫低音弦)`)
    if (r.timingOffsetMs !== null) {
      absTimings.push(Math.abs(r.timingOffsetMs))
      rawTimings.push(r.timingOffsetMs)
    }
  }

  const missedCount = Math.max(0, totalExpected - records.length)
  const hitRate = totalExpected > 0 ? hit / totalExpected : 0
  const meanAbsMs = absTimings.length ? Math.round(mean(absTimings)!) : null
  const biasMs = rawTimings.length ? Math.round(mean(rawTimings)!) : null
  const passed = hitRate >= 0.75 && missedCount <= Math.ceil(totalExpected * 0.2)
  const score = Math.round(
    clamp(hitRate * 70 + (meanAbsMs !== null ? scoreTimingAbs(meanAbsMs) * 0.3 : 30), 0, 100),
  )

  const weakBars = [...weakBarSet].sort((a, b) => a - b)
  const mutedStrings = [...mutedBars]

  return {
    passed,
    score,
    accuracy: {
      hit,
      total: totalExpected,
      label: `清晰扫弦 ${hit}/${totalExpected} 拍`,
      weakBars,
    },
    rhythm: {
      label:
        meanAbsMs === null
          ? '自由扫弦模式'
          : meanAbsMs <= 45
            ? `节奏很稳（±${meanAbsMs}ms）`
            : `节奏有起伏（±${meanAbsMs}ms）`,
      meanAbsMs,
      biasMs,
      slowBoundaryBar: null,
    },
    clarity: {
      label: mutedStrings.length ? mutedStrings.join('、') : '和弦干净饱满',
      mutedStrings,
    },
    headline: passed ? `扫弦过关！清晰命中 ${hit}/${totalExpected} 拍` : `命中 ${hit}/${totalExpected} 拍，注意换和弦不断拍`,
    nextTip:
      mutedStrings.length > 0
        ? `注意 ${mutedStrings.join('、')}，下扫避开 6 弦低音。`
        : weakBars.length > 0
          ? `第 ${weakBars[0] + 1} 小节有漏扫或闷弦，可以单节循环练习。`
          : '节奏与和弦都很扎实，可以尝试切到下一课！',
  }
}

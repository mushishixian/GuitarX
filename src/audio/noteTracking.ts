/**
 * Pure helpers for live note tracking, shared by the Beginner page and by
 * scripts/test-note-tracking.mjs. Kept free of DOM/AudioContext so the
 * detection logic can be exercised outside the browser.
 */

export interface PitchFrame {
  midi: number
  frequency: number
}

/**
 * Majority vote over pitch frames (attack transients and octave errors are
 * minority outliers). Tie: the midi whose first frame came earliest wins.
 * Frequency is the median of the winning frames.
 */
export function votePitch(
  frames: readonly PitchFrame[],
): { midi: number; frequency: number; count: number; total: number } | null {
  if (frames.length === 0) return null
  const byMidi = new Map<number, { freqs: number[]; first: number }>()
  frames.forEach((f, i) => {
    const e = byMidi.get(f.midi)
    if (e) e.freqs.push(f.frequency)
    else byMidi.set(f.midi, { freqs: [f.frequency], first: i })
  })
  let bestMidi = -1
  let bestCount = -1
  let bestFirst = Infinity
  let bestFreqs: number[] = []
  for (const [midi, e] of byMidi) {
    if (e.freqs.length > bestCount || (e.freqs.length === bestCount && e.first < bestFirst)) {
      bestMidi = midi
      bestCount = e.freqs.length
      bestFirst = e.first
      bestFreqs = e.freqs
    }
  }
  const sorted = [...bestFreqs].sort((a, b) => a - b)
  return {
    midi: bestMidi,
    frequency: sorted[Math.floor(sorted.length / 2)],
    count: bestCount,
    total: frames.length,
  }
}

/** Cents from detectedFreq to the closest target freq, folding an octave-down error (/2). */
export function closestCents(detectedFreq: number, targetFreqs: readonly number[]): number | null {
  if (targetFreqs.length === 0) return null
  let best: number | null = null
  for (const target of targetFreqs) {
    for (const freq of [detectedFreq, detectedFreq / 2]) {
      const cents = 1200 * Math.log2(freq / target)
      if (best === null || Math.abs(cents) < Math.abs(best)) best = cents
    }
  }
  return best
}

export function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12
}

export interface SegmentEventLike {
  pitchMidi: number
  startSec: number
  amplitude: number
}

export interface BarExpectedNote {
  midi: number
  /** Expected onset within the segment, seconds. */
  beatSec: number
}

/**
 * Align transcribed events to the expected notes of one bar, in order.
 * Greedy forward scan: each expected note consumes the earliest later event
 * with a matching pitch (exact midi, or ±12 fold, or pitch-class accept).
 * Returns per-note match flags, per-note timing offsets (matched only),
 * and strong events left unmatched (extras = wrong notes played).
 */
export function alignBarEvents(
  events: readonly SegmentEventLike[],
  expected: readonly BarExpectedNote[],
  opts?: { acceptPcs?: ReadonlySet<number> | null },
): {
  matched: boolean[]
  timingOffsetsMs: Array<number | null>
  extraEvents: SegmentEventLike[]
  firstDetectedMidi: number | null
} {
  const strong = events
    .filter((e) => e.amplitude >= 0.3)
    .sort((a, b) => a.startSec - b.startSec)
  const used = new Set<number>()
  const matched: boolean[] = []
  const timingOffsetsMs: Array<number | null> = []
  let cursor = 0
  const matches = (eventMidi: number, expMidi: number) => {
    if (eventMidi === expMidi || Math.abs(eventMidi - expMidi) === 12) return true
    if (opts?.acceptPcs && opts.acceptPcs.has(pitchClass(eventMidi))) return true
    return false
  }
  for (const exp of expected) {
    let found = -1
    for (let i = cursor; i < strong.length; i++) {
      if (matches(strong[i].pitchMidi, exp.midi)) {
        found = i
        break
      }
    }
    if (found >= 0) {
      used.add(found)
      cursor = found + 1
      matched.push(true)
      timingOffsetsMs.push(Math.round((strong[found].startSec - exp.beatSec) * 1000))
    } else {
      matched.push(false)
      timingOffsetsMs.push(null)
    }
  }
  return {
    matched,
    timingOffsetsMs,
    extraEvents: strong.filter((_, i) => !used.has(i)),
    firstDetectedMidi: strong.length ? strong[0].pitchMidi : null,
  }
}

export interface StrumEventLike {
  pitchMidi: number
  amplitude: number
}

export interface StrumVerdict {
  covered: number
  total: number
  missingLabels: string[]
  extraPcs: number[]
  correct: boolean
  rootMidi: number | null
  message: string
}

/**
 * Judge one strummed chord from transcribed note events (Basic Pitch).
 * Correct = at least 70% of the group's strings heard AND no strong event
 * outside the chord's pitch classes.
 */
export function evaluateStrum(
  events: readonly StrumEventLike[],
  group: readonly { midi: number; stringIdx: number }[],
): StrumVerdict {
  const strong = events.filter((e) => e.amplitude >= 0.3)
  const heardMidis = new Set(strong.map((e) => e.pitchMidi))
  const acceptedPcs = new Set(group.map((n) => pitchClass(n.midi)))
  const extraPcs = [...new Set(strong.map((e) => pitchClass(e.pitchMidi)).filter((pc) => !acceptedPcs.has(pc)))]
  let covered = 0
  const missingLabels: string[] = []
  for (const n of group) {
    if (heardMidis.has(n.midi)) covered++
    else missingLabels.push(`${6 - n.stringIdx}弦`)
  }
  const total = group.length
  const correct = total > 0 && covered / total >= 0.7 && extraPcs.length === 0
  const rootMidi = strong.length ? Math.min(...strong.map((e) => e.pitchMidi)) : null
  let message: string
  if (strong.length === 0) {
    message = '没有识别到扫弦：整片从低到高扫一遍，不要闷弦'
  } else if (extraPcs.length > 0 && !correct) {
    message = `听到了和弦外的音（音级 ${extraPcs.join('、')}），先扶稳指型再整片扫`
  } else if (correct && covered === total) {
    message = `扫弦完整：${total}/${total} 根弦都响了 ✓`
  } else if (correct) {
    message = `基本扫全 ${covered}/${total}：漏了 ${missingLabels.join('、')}（再扫齐一点）`
  } else {
    message = `扫弦不全：只听到 ${covered}/${total} 根，漏了 ${missingLabels.join('、')}——整片从低到高扫，手腕带过去别逐根停`
  }
  return { covered, total, missingLabels, extraPcs, correct, rootMidi, message }
}

/**
 * Pitch classes present in a magnitude spectrum, for strums/chords where a
 * monophonic pitch tracker returns nothing. Input is analyser-style dB
 * magnitudes (getFloatFrequencyData); energy per pitch class sums the
 * fundamental bins of its notes across octaves, and classes within
 * `thresholdRatio` of the strongest are reported.
 */
export function pitchClassesFromSpectrum(
  dbMag: ArrayLike<number>,
  binHz: number,
  thresholdRatio = 0.3,
): number[] {
  if (binHz <= 0) return []
  const magAt = (bin: number) => {
    const db = dbMag[bin]
    if (db === undefined || !Number.isFinite(db)) return 0
    return Math.pow(10, Math.max(db, -120) / 20)
  }
  const pcEnergy = new Array<number>(12).fill(0)
  for (let midi = 36; midi <= 84; midi++) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12)
    const bin = Math.round(freq / binHz)
    let m = 0
    for (let b = bin - 1; b <= bin + 1; b++) m = Math.max(m, magAt(b))
    pcEnergy[pitchClass(midi)] += m
  }
  const max = Math.max(...pcEnergy)
  if (max <= 0) return []
  const out: number[] = []
  pcEnergy.forEach((e, pc) => {
    if (e >= thresholdRatio * max) out.push(pc)
  })
  return out
}

/**
 * Pick the (string, fret) a detected pitch most likely came from. A pitch
 * alone does not identify the string and detectors make octave errors, so
 * search octave shifts of the detected midi and score candidates: same
 * string as expected is strongly preferred, then closest fret, then the
 * unshifted reading.
 */
export function chooseDetectedPosition(
  detectedMidi: number,
  openMidi: readonly number[],
  expected?: { stringIdx: number; fret: number } | null,
): { stringIdx: number; fret: number; shift: number } | null {
  let best: { stringIdx: number; fret: number; shift: number } | null = null
  let bestScore = Infinity
  for (const shift of [0, -12, 12, -24, 24]) {
    const midi = detectedMidi + shift
    openMidi.forEach((open, stringIdx) => {
      const fret = midi - open
      if (fret < 0 || fret > 12) return
      const score = expected
        ? (stringIdx === expected.stringIdx ? 0 : 10) +
          Math.abs(fret - expected.fret) +
          Math.abs(shift) * 0.1
        : Math.abs(shift) * 0.1 + fret * 0.01 + stringIdx * 0.001
      if (score < bestScore) {
        bestScore = score
        best = { stringIdx, fret, shift }
      }
    })
  }
  return best
}

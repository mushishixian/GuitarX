/**
 * Pure narrowband harmonic DSP for polyphonic arpeggios and chord strums.
 * Kept free of DOM / Web Audio imports so it runs identically in browser
 * and in Node unit tests.
 */

export interface PolyPitchResult {
  midi: number
  frequency: number
  cents: number
  confidence: number
  deltaEnergy: number
}

export interface ChordShapeLike {
  name: string
  frets: Array<number | null>
  rootString: number
}

export interface ChordSpectrumVerdict {
  passed: boolean
  coverage: number
  extraEnergyRatio: number
  mutedBassHit: boolean
  matchedChordName: string
  missingPcs: number[]
  extraPcs: number[]
  message: string
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12
}

export function pitchClassLabel(pc: number): string {
  return NOTE_NAMES[((pc % 12) + 12) % 12]
}

/**
 * Hann-windowed Goertzel magnitude normalized by (N / 4).
 */
export function goertzelMagnitude(
  samples: Float32Array,
  sampleRate: number,
  freqHz: number,
): number {
  const n = samples.length
  if (n < 16 || sampleRate <= 0 || freqHz <= 0 || freqHz >= sampleRate * 0.45) {
    return 0
  }
  const omega = (2 * Math.PI * freqHz) / sampleRate
  const coeff = 2 * Math.cos(omega)
  let s1 = 0
  let s2 = 0
  const denom = n - 1
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom))
    const s0 = samples[i] * w + coeff * s1 - s2
    s2 = s1
    s1 = s0
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2
  return Math.sqrt(Math.max(0, power)) / (n * 0.25)
}

/**
 * Evaluate fundamental + 2nd + 3rd harmonic energy for a MIDI note,
 * checking ±15 cents around nominal f0 so slightly detuned strings still register.
 */
export function midiHarmonicEnergy(
  samples: Float32Array,
  sampleRate: number,
  midi: number,
): { f0: number; h2: number; h3: number; weighted: number } {
  const fBase = midiToFreq(midi)
  let bestF = fBase
  let bestF0 = goertzelMagnitude(samples, sampleRate, fBase)

  const fLow = fBase * Math.pow(2, -15 / 1200)
  const fHigh = fBase * Math.pow(2, 15 / 1200)
  const mLow = goertzelMagnitude(samples, sampleRate, fLow)
  const mHigh = goertzelMagnitude(samples, sampleRate, fHigh)

  if (mLow > bestF0) {
    bestF0 = mLow
    bestF = fLow
  }
  if (mHigh > bestF0) {
    bestF0 = mHigh
    bestF = fHigh
  }

  const h2 = goertzelMagnitude(samples, sampleRate, bestF * 2)
  const h3 = goertzelMagnitude(samples, sampleRate, bestF * 3)
  const weighted = 0.6 * bestF0 + 0.28 * h2 + 0.12 * h3
  return { f0: bestF0, h2, h3, weighted }
}

/**
 * Detect the newly plucked note in a polyphonic arpeggio where earlier strings
 * may still be ringing (including octave pairs like C4 over ringing C3).
 */
export function detectPolyOnsetPitch(
  preBuf: Float32Array,
  postBuf: Float32Array,
  sampleRate: number,
  opts?: {
    expectedMidi?: number | null
    candidateMidis?: readonly number[]
    minDelta?: number
  },
): PolyPitchResult | null {
  if (postBuf.length < 256 || preBuf.length < 256) return null

  const minDelta = opts?.minDelta ?? 0.0025
  const candidateSet = new Set<number>()
  for (let m = 40; m <= 76; m++) candidateSet.add(m)
  if (opts?.candidateMidis) {
    for (const m of opts.candidateMidis) {
      if (m >= 36 && m <= 84) candidateSet.add(m)
    }
  }
  if (opts?.expectedMidi !== null && opts?.expectedMidi !== undefined) {
    const em = opts.expectedMidi
    if (em >= 36 && em <= 84) candidateSet.add(em)
  }

  const candidates = [...candidateSet].sort((a, b) => a - b)
  const df0Map = new Map<number, number>()
  const rawScoreMap = new Map<number, number>()
  const postF0Map = new Map<number, number>()

  for (const m of candidates) {
    const pre = midiHarmonicEnergy(preBuf, sampleRate, m)
    const post = midiHarmonicEnergy(postBuf, sampleRate, m)
    const df0 = Math.max(0, post.f0 - pre.f0 * 0.88)
    const dh2 = Math.max(0, post.h2 - pre.h2 * 0.88)
    const dh3 = Math.max(0, post.h3 - pre.h3 * 0.88)
    const raw = 0.62 * df0 + 0.26 * dh2 + 0.12 * dh3
    df0Map.set(m, df0)
    rawScoreMap.set(m, raw)
    postF0Map.set(m, post.f0)
  }

  let bestMidi = -1
  let bestScore = -Infinity
  let secondScore = -Infinity

  for (const m of candidates) {
    const df0 = df0Map.get(m) ?? 0
    const raw = rawScoreMap.get(m) ?? 0
    const leftDf0 = df0Map.get(m - 1) ?? 0
    const rightDf0 = df0Map.get(m + 1) ?? 0
    let score = raw - 0.25 * Math.max(leftDf0, rightDf0)

    // Suppress 2nd/3rd harmonic leaks of a *newly* plucked lower note,
    // without suppressing a newly plucked octave above an *already ringing* note.
    const sub12Df0 = df0Map.get(m - 12) ?? 0
    const sub12Raw = rawScoreMap.get(m - 12) ?? 0
    if (m - 12 >= 40 && sub12Raw > minDelta && sub12Df0 > df0 * 0.45) {
      score -= 0.55 * sub12Df0
    }
    const sub19Df0 = df0Map.get(m - 19) ?? 0
    const sub19Raw = rawScoreMap.get(m - 19) ?? 0
    if (m - 19 >= 40 && sub19Raw > minDelta && sub19Df0 > df0 * 0.45) {
      score -= 0.3 * sub19Df0
    }

    if (score > bestScore) {
      secondScore = bestScore
      bestScore = score
      bestMidi = m
    } else if (score > secondScore) {
      secondScore = score
    }
  }

  if (bestMidi === -1 || bestScore < minDelta) return null

  const bestPostF0 = postF0Map.get(bestMidi) ?? 0
  const leftPostF0 = postF0Map.get(bestMidi - 1) ?? 0
  const rightPostF0 = postF0Map.get(bestMidi + 1) ?? 0
  const bestDf0 = df0Map.get(bestMidi) ?? 0
  if (bestDf0 < minDelta * 0.35 && bestPostF0 < Math.max(leftPostF0, rightPostF0) * 1.05) {
    return null
  }

  // 5-point Goertzel sweep around [-36, -18, 0, +18, +36] cents + parabolic refinement
  const baseFreq = midiToFreq(bestMidi)
  const offsets = [-36, -18, 0, 18, 36]
  const mags = offsets.map((c) =>
    goertzelMagnitude(postBuf, sampleRate, baseFreq * Math.pow(2, c / 1200)),
  )
  let peakIdx = 2
  for (let i = 0; i < mags.length; i++) {
    if (mags[i] > mags[peakIdx]) peakIdx = i
  }
  let fineCents = offsets[peakIdx]
  if (peakIdx > 0 && peakIdx < mags.length - 1) {
    const y0 = mags[peakIdx - 1]
    const y1 = mags[peakIdx]
    const y2 = mags[peakIdx + 1]
    const denom = 2 * (2 * y1 - y0 - y2)
    if (Math.abs(denom) > 1e-12) {
      const delta = ((y2 - y0) / denom) * 18
      fineCents = Math.max(-45, Math.min(45, Math.round(offsets[peakIdx] + delta)))
    }
  }

  const ratio = secondScore > 0 ? bestScore / secondScore : 2.5
  const confidence = Math.max(0.65, Math.min(0.98, 0.65 + (Math.min(ratio, 2.5) - 1) * 0.22))

  return {
    midi: bestMidi,
    frequency: baseFreq * Math.pow(2, fineCents / 1200),
    cents: fineCents,
    confidence,
    deltaEnergy: bestScore,
  }
}

/**
 * Evaluate a strummed chord segment against a target chord (and optional competing chord
 * for 2-chord switching drills like Am <-> C).
 */
export function evaluateChordSpectrum(
  samples: Float32Array,
  sampleRate: number,
  targetChord: ChordShapeLike,
  openMidi: readonly number[],
  opts?: { compareChord?: ChordShapeLike | null },
): ChordSpectrumVerdict {
  const pcEnergy = new Array<number>(12).fill(0)
  for (let m = 40; m <= 76; m++) {
    const e = goertzelMagnitude(samples, sampleRate, midiToFreq(m))
    pcEnergy[pitchClass(m)] += e
  }

  const totalEnergy = pcEnergy.reduce((a, b) => a + b, 0)
  const maxPc = Math.max(...pcEnergy)
  if (totalEnergy <= 1e-6 || maxPc <= 1e-6) {
    return {
      passed: false,
      coverage: 0,
      extraEnergyRatio: 0,
      mutedBassHit: false,
      matchedChordName: '',
      missingPcs: [],
      extraPcs: [],
      message: '没有听清扫弦，请拨得更实一点',
    }
  }

  const scoreChord = (chord: ChordShapeLike) => {
    const midis: number[] = []
    chord.frets.forEach((fret, s) => {
      if (fret !== null && s < openMidi.length) midis.push(openMidi[s] + fret)
    })
    const pcs = [...new Set(midis.map(pitchClass))]
    const pcSet = new Set(pcs)
    const missingPcs = pcs.filter((pc) => pcEnergy[pc] < 0.2 * maxPc)
    const coverage = pcs.length > 0 ? (pcs.length - missingPcs.length) / pcs.length : 0

    let inChordEnergy = 0
    let extraEnergy = 0
    const extraPcs: number[] = []
    pcEnergy.forEach((e, pc) => {
      if (pcSet.has(pc)) inChordEnergy += e
      else {
        extraEnergy += e
        if (e >= 0.32 * maxPc) extraPcs.push(pc)
      }
    })
    const extraEnergyRatio = extraEnergy / totalEnergy

    // Check root bass clarity for distinguishing Am (A2) vs C (C3)
    const rootFret = chord.frets[chord.rootString]
    const rootMidi =
      rootFret !== null && chord.rootString < openMidi.length
        ? openMidi[chord.rootString] + rootFret
        : null
    const rootEnergy = rootMidi !== null ? goertzelMagnitude(samples, sampleRate, midiToFreq(rootMidi)) : 0

    // Composite chord fitness score
    const fitness =
      coverage * 0.55 +
      (inChordEnergy / totalEnergy) * 0.35 +
      Math.min(1, rootEnergy / maxPc) * 0.1 -
      extraEnergyRatio * 0.45

    return { pcs, missingPcs, extraPcs, coverage, extraEnergyRatio, rootEnergy, fitness }
  }

  const target = scoreChord(targetChord)

  // Check if any muted low string (below rootString) was accidentally strummed loudly
  let mutedBassHit = false
  for (let s = 0; s < targetChord.rootString && s < openMidi.length; s++) {
    if (targetChord.frets[s] === null) {
      const e = goertzelMagnitude(samples, sampleRate, midiToFreq(openMidi[s]))
      if (target.rootEnergy > 1e-6 && e > target.rootEnergy * 0.35 && e > maxPc * 0.22) {
        mutedBassHit = true
      }
    }
  }

  // Optional competing-chord discrimination (e.g. Am vs C)
  let matchedOther = false
  if (opts?.compareChord) {
    const other = scoreChord(opts.compareChord)
    if (target.fitness <= other.fitness * 1.12) {
      matchedOther = true
    }
  }

  const passed =
    !matchedOther &&
    target.coverage >= 0.66 &&
    target.extraEnergyRatio <= 0.42

  let message: string
  if (matchedOther && opts?.compareChord) {
    message = `弹成了 ${opts.compareChord.name}，请切到 ${targetChord.name} 和弦`
  } else if (!passed && target.coverage < 0.66) {
    message = `和弦声音偏闷（缺 ${target.missingPcs.map(pitchClassLabel).join('/')} 音），手腕放松整片扫下去`
  } else if (!passed) {
    message = `扫到了较多弦外音，注意左手按实并避开不该弹的低音弦`
  } else if (mutedBassHit) {
    message = `✓ ${targetChord.name} 和弦对了，但注意别扫到 6 弦低音`
  } else {
    message = `✓ ${targetChord.name} 和弦清晰`
  }

  return {
    passed,
    coverage: target.coverage,
    extraEnergyRatio: target.extraEnergyRatio,
    mutedBassHit,
    matchedChordName: matchedOther && opts?.compareChord ? opts.compareChord.name : targetChord.name,
    missingPcs: target.missingPcs,
    extraPcs: target.extraPcs,
    message,
  }
}

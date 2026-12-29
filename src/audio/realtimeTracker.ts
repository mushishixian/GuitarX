/**
 * Pure, low-latency real-time onset + pitch + sustain tracker tailored for
 * clean DI guitar pickup signals via an external audio interface.
 *
 * Kept free of DOM / Web Audio imports so it runs identically in browser
 * (fed by AudioWorklet chunks) and in Node unit tests.
 */
import { detectPitch, fastWindowSize, frequencyToPitch } from './pitch.ts'
import { detectPolyOnsetPitch, goertzelMagnitude } from './polyDetector.ts'
import {
  resolveCalibratedHfCeiling,
  type PickupCalibrationProfile,
} from './pickupCalibration.ts'

export interface TrackedNoteOnset {
  /** Monotonic note event ID for pairing with finalize events. */
  id: number
  /** Audio-clock timestamp (seconds) of the detected pluck onset. */
  onsetTimeSec: number
  /** Detected MIDI note number (null if muted / unclear). */
  midi: number | null
  /** Detected fundamental frequency in Hz (octave-folded if applicable). */
  frequency: number | null
  /** Note name, e.g. "E2", "B3". */
  note: string | null
  /** Cents offset from nearest semitone (or from expected MIDI when provided). */
  cents: number | null
  /** Pitch detector clarity (0..1). */
  clarity: number
  /** Peak RMS observed during attack window (linear). */
  peakRms: number
  /** Peak RMS in dBFS. */
  peakDb: number
  /** Whether a strong 2nd-harmonic reading on a wound string was folded down. */
  octaveFolded: boolean
  /** Harmonic brightness (h2+h3)/(f0+h2+h3) in 0..1 (higher = brighter); null when not measured. */
  harmonicRatio?: number | null
  /** Latency from onset detection to commit (ms). */
  detectLatencyMs: number
  /** Post-onset PCM window (populated in strumMode for spectrum chord evaluation). */
  postSamples?: Float32Array
  /** Sample rate of `postSamples`. */
  sampleRate?: number
}

export interface TrackedNoteFinalize {
  id: number
  onsetTimeSec: number
  endTimeSec: number
  /** Effective ringing duration in milliseconds. */
  sustainMs: number
  /** Peak RMS in dBFS across the full note body. */
  peakDb: number
  peakRms: number
  /** Mean pitch clarity across the note body (0..1). */
  avgClarity: number
  /** Fraction of note-body frames showing excessive HF noise / buzz (0..1). */
  buzzRatio: number
  /** Max extraneous non-harmonic string energy relative to played fundamental (0..1). */
  bleedRatio: number
  /** MIDI of loudest unwanted ringing string when bleedRatio >= 0.30, else null. */
  bleedMidi: number | null
  /** Lowest pitch clarity observed during strong sustain body (0..1). */
  minBodyClarity: number
  /** Harmonic brightness (h2+h3)/(f0+h2+h3) in 0..1 (higher = brighter); null when not measured. */
  harmonicRatio?: number | null
  /** Steady-body refined cents offset measured at [+40..+125ms] past the pluck tension spike; null if note decayed early or wrong pitch. */
  steadyCents?: number | null
}

export interface LivePitchSnapshot {
  midi: number
  frequency: number
  note: string
  cents: number
  clarity: number
  rms: number
  dbfs: number
}

export interface TrackerOptions {
  /** Minimum RMS to consider as active string signal (default: 0.008). */
  noiseFloor?: number
  /** Minimum clarity threshold for pitchy (default: 0.78 for clean DI). */
  minClarity?: number
  /** Refractory period after onset before another onset can fire, seconds (default: 0.075). */
  refractorySec?: number
  /** Time to skip right after attack before trusting pitch, seconds (default: 0.018). */
  attackGuardSec?: number
  /** Max time to wait after onset before emitting an unclear note, seconds (default: 0.17). */
  maxCommitSec?: number
  /** Enable polyphonic delta-harmonic detection for overlapping arpeggios. */
  polyphonicMode?: boolean
  /** Enable strum mode (longer refractory + postSamples capture for chord spectrum). */
  strumMode?: boolean
  /** Calibrated open-string pickup profile; null keeps the default HF ceiling. */
  calibrationProfile?: PickupCalibrationProfile | null
  /** Optional callbacks. */
  onOnset?: (event: TrackedNoteOnset) => void
  onFinalize?: (event: TrackedNoteFinalize) => void
}

interface PendingNote {
  id: number
  onsetTimeSec: number
  committed: boolean
  peakRms: number
  commitPeakRms: number
  lastActiveSec: number
  lastStrongSec: number
  pitchFrames: Array<{
    midi: number
    frequency: number
    clarity: number
    octaveFolded: boolean
    harmonicRatio: number | null
  }>
  claritySum: number
  clarityCount: number
  bodyFrames: number
  buzzFrames: number
  samplesSinceLastEval: number
  expectedMidiAtOnset: number | null
  preBuf: Float32Array | null
  preRms: number
  committedFreq: number | null
  committedMidi: number | null
  harmonicRatio: number | null
  prevNoteMidi: number | null
  minBodyClarity: number
  bleedChecked: boolean
  bleedRatio: number
  bleedMidi: number | null
  steadyPitchChecked: boolean
  steadyCents: number | null
}

const RING_SIZE = 24576
const OPEN_STRING_MIDIS = [40, 45, 50, 55, 59, 64] as const

function rmsToDb(rms: number): number {
  return rms > 1e-6 ? 20 * Math.log10(rms) : -120
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function hannWindowed(src: Float32Array): Float32Array {
  const n = src.length
  const out = new Float32Array(n)
  if (n <= 1) return out
  const k = (2 * Math.PI) / (n - 1)
  for (let i = 0; i < n; i++) {
    out[i] = src[i] * (0.5 - 0.5 * Math.cos(k * i))
  }
  return out
}

/**
 * High-precision steady-body cents estimator using a Hann-windowed weighted
 * fundamental + 2nd-harmonic Goertzel comb with coarse-medium-parabolic search
 * (~18 evaluations, ~1-2ms once per note). Eliminates the +10..+25c sharp
 * pluck-attack tension spike present in early 25-50ms onset frames.
 */
function refineBodyCents(winHann: Float32Array, sampleRate: number, targetMidi: number): number {
  const fNom = midiToFreq(targetMidi)
  const scoreAt = (c: number): number => {
    const f = fNom * Math.pow(2, c / 1200)
    let sc = goertzelMagnitude(winHann, sampleRate, f)
    if (f * 2 < sampleRate * 0.4) sc += 0.8 * goertzelMagnitude(winHann, sampleRate, f * 2)
    return sc
  }
  let bestC = 0
  let bestS = -1
  for (let c = -48; c <= 48; c += 12) {
    const s = scoreAt(c)
    if (s > bestS) {
      bestS = s
      bestC = c
    }
  }
  let medC = bestC
  let medS = bestS
  for (let c = bestC - 9; c <= bestC + 9; c += 3) {
    if (c === bestC) continue
    const s = scoreAt(c)
    if (s > medS) {
      medS = s
      medC = c
    }
  }
  const sL = scoreAt(medC - 2)
  const sM = medS
  const sR = scoreAt(medC + 2)
  const denom = sL - 2 * sM + sR
  const delta = Math.abs(denom) > 1e-12 ? Math.max(-1.5, Math.min(1.5, (sL - sR) / denom)) : 0
  const rounded = Math.round(medC + delta)
  return rounded === 0 ? 0 : rounded
}

export class RealtimeGuitarTracker {
  private ring = new Float32Array(RING_SIZE)
  private ringPos = 0
  private ringFilled = 0
  private scratch = new Float32Array(4096)
  private scratchFast = new Float32Array(2048)
  private scratchSmall = new Float32Array(1024)

  private prevSample = 0
  private prevWinRms = 0
  private slowWinRms = 0
  private slowHf = 0
  private smoothedRms = 0
  private lastOnsetSec = -10
  private nextId = 1
  private active: PendingNote | null = null
  private expectedMidi: number | null = null
  private prevCommittedMidi: number | null = null
  private lastLive: LivePitchSnapshot | null = null
  private liveMissCount = 0
  private liveSamplesSinceEval = 0

  private noiseFloor: number
  private minClarity: number
  private refractorySec: number
  private attackGuardSec: number
  private maxCommitSec: number
  private polyphonicMode: boolean
  private strumMode: boolean
  private calibrationProfile: PickupCalibrationProfile | null = null
  private onOnset?: (event: TrackedNoteOnset) => void
  private onFinalize?: (event: TrackedNoteFinalize) => void

  constructor(options: TrackerOptions = {}) {
    this.noiseFloor = options.noiseFloor ?? 0.008
    this.minClarity = options.minClarity ?? 0.78
    this.refractorySec = options.refractorySec ?? 0.075
    this.attackGuardSec = options.attackGuardSec ?? 0.018
    this.maxCommitSec = options.maxCommitSec ?? 0.17
    this.polyphonicMode = options.polyphonicMode ?? false
    this.strumMode = options.strumMode ?? false
    this.calibrationProfile = options.calibrationProfile ?? null
    this.onOnset = options.onOnset
    this.onFinalize = options.onFinalize
  }

  setPolyphonicMode(enabled: boolean): void {
    this.polyphonicMode = enabled
  }

  setStrumMode(enabled: boolean): void {
    this.strumMode = enabled
  }

  setCalibrationProfile(profile: PickupCalibrationProfile | null): void {
    this.calibrationProfile = profile
  }

  getCalibrationProfile(): PickupCalibrationProfile | null {
    return this.calibrationProfile
  }

  setNoiseFloor(floor: number): void {
    this.noiseFloor = Math.max(0.001, Math.min(0.25, floor))
  }

  getNoiseFloor(): number {
    return this.noiseFloor
  }

  setMinClarity(c: number): void {
    this.minClarity = Math.max(0.45, Math.min(0.98, c))
  }

  setExpectedMidi(midi: number | null): void {
    this.expectedMidi = midi
  }

  setCallbacks(cbs: {
    onOnset?: (event: TrackedNoteOnset) => void
    onFinalize?: (event: TrackedNoteFinalize) => void
  }): void {
    this.onOnset = cbs.onOnset
    this.onFinalize = cbs.onFinalize
  }

  getLivePitch(): LivePitchSnapshot | null {
    return this.lastLive
  }

  getCurrentRms(): number {
    return this.smoothedRms
  }

  reset(): void {
    this.ring.fill(0)
    this.ringPos = 0
    this.ringFilled = 0
    this.prevSample = 0
    this.prevWinRms = 0
    this.slowWinRms = 0
    this.slowHf = 0
    this.smoothedRms = 0
    this.lastOnsetSec = -10
    this.active = null
    this.prevCommittedMidi = null
    this.lastLive = null
    this.liveMissCount = 0
    this.liveSamplesSinceEval = 0
  }

  /** Flush any ringing note (e.g. when stopping an assessment run). */
  flush(endTimeSec: number): void {
    if (this.active) {
      this.finalizeActive(endTimeSec)
    }
  }

  private copyTail(len: number): Float32Array {
    const n = Math.min(len, this.ringFilled)
    const dst = n === 1024 ? this.scratchSmall : n === 2048 ? this.scratchFast : n === 4096 ? this.scratch : new Float32Array(n)
    let idx = (this.ringPos - n + RING_SIZE) % RING_SIZE
    for (let i = 0; i < n; i++) {
      dst[i] = this.ring[idx]
      idx++
      if (idx >= RING_SIZE) idx = 0
    }
    return dst
  }

  private detectWithExpected(
    sampleRate: number,
    expectedMidi: number | null,
    noteAgeSec?: number,
  ): {
    midi: number
    frequency: number
    cents: number
    clarity: number
    note: string
    octaveFolded: boolean
    harmonicRatio: number | null
  } | null {
    const targetFreq = expectedMidi !== null ? midiToFreq(expectedMidi) : null
    const primaryWin = targetFreq ? fastWindowSize(sampleRate, targetFreq) : 2048
    if (this.ringFilled < 1024) return null

    const tryWindow = (win: number) => {
      if (this.ringFilled < win) return null
      return detectPitch(this.copyTail(win), sampleRate, this.minClarity)
    }

    let res = tryWindow(primaryWin)
    let chosenWin = primaryWin
    // Fallback to 4096 if fast window missed or returned weak clarity (catches wrong low strings).
    if ((!res || res.clarity < 0.82) && primaryWin < 4096 && this.ringFilled >= 4096) {
      const lowRes = tryWindow(4096)
      if (lowRes && (!res || lowRes.clarity > res.clarity + 0.03 || (expectedMidi !== null && lowRes.midi === expectedMidi))) {
        res = lowRes
        chosenWin = 4096
      }
    }
    if (!res) return null

    let freq = res.frequency
    let midi = res.midi
    let octaveFolded = false

    // Wound-string 2nd-harmonic guard: if expecting E2..G3 and detector jumped +12 st, fold safely.
    if (expectedMidi !== null && expectedMidi <= 55) {
      const expFreq = midiToFreq(expectedMidi)
      const centsToDouble = 1200 * Math.log2(freq / (expFreq * 2))
      if (Math.abs(centsToDouble) <= 45) {
        freq = freq / 2
        midi = expectedMidi
        octaveFolded = true
      }
    }

    const probeBuf = this.copyTail(chosenWin)

    // Free-crawl wound-string octave guard (expectedMidi === null only): when the
    // detector reports a high note (midi 52..59, ~E3..B3) it may have locked onto the
    // 2nd harmonic of a wound low string instead of the true fundamental. Probe
    // freq/2 with Hann-windowed Goertzel strictly on post-onset audio (after
    // the initial 6ms attack, with >= 36ms of steady signal) so a half-silence
    // onset step inside the 2048-sample ring tail never creates spectral
    // leakage at freq/2 that falsely folds 4th-string E3/F3/F#3 down an octave.
    // The midi <= 59 cap covers only E2..B2 wound strings' 2nd harmonics and
    // forbids folding C4 (60) and above.
    if (
      expectedMidi === null &&
      !octaveFolded &&
      midi >= 52 &&
      midi <= 59 &&
      freq >= 162 &&
      freq / 2 >= 75 &&
      midi - 12 >= 40 &&
      (noteAgeSec === undefined || noteAgeSec >= 0.042)
    ) {
      let subProbe = probeBuf
      if (noteAgeSec !== undefined) {
        const postSamples = Math.min(
          probeBuf.length,
          Math.max(0, Math.floor((noteAgeSec - 0.006) * sampleRate)),
        )
        if (postSamples >= Math.round(sampleRate * 0.032)) {
          subProbe = probeBuf.subarray(probeBuf.length - postSamples)
        }
      }
      const winBuf = hannWindowed(subProbe)
      const subMag = goertzelMagnitude(winBuf, sampleRate, freq / 2)
      const detMag = goertzelMagnitude(winBuf, sampleRate, freq)
      // Hann window scales coherent sinusoid amplitude by 0.5; ratios stay invariant.
      const absMin = Math.max(0.004, Math.min(0.014, this.noiseFloor * 0.75))
      if (detMag > 5e-5 && subMag >= absMin && subMag >= detMag * 0.15) {
        freq = freq / 2
        midi = midi - 12
        octaveFolded = true
      }
    }

    // Lightweight brightness feature for downstream fretboard inference:
    // (h2 + h3) / (f0 + h2 + h3) at the (possibly folded) fundamental.
    const f0Mag = goertzelMagnitude(probeBuf, sampleRate, freq)
    const h2Mag = goertzelMagnitude(probeBuf, sampleRate, freq * 2)
    const h3Mag = goertzelMagnitude(probeBuf, sampleRate, freq * 3)
    const magSum = f0Mag + h2Mag + h3Mag
    const harmonicRatio =
      magSum > 1e-4 ? Math.round((Math.min(1, (h2Mag + h3Mag) / magSum)) * 1000) / 1000 : null

    const mapped = frequencyToPitch(freq)
    return {
      midi,
      frequency: freq,
      note: mapped.note,
      cents: mapped.cents,
      clarity: res.clarity,
      octaveFolded,
      harmonicRatio,
    }
  }

  private emitCommit(note: PendingNote, nowSec: number, forcedUnclear: boolean): void {
    if (note.committed) return
    note.committed = true
    note.commitPeakRms = note.peakRms
    const frames = note.pitchFrames
    if (forcedUnclear || frames.length === 0) {
      this.onOnset?.({
        id: note.id,
        onsetTimeSec: note.onsetTimeSec,
        midi: null,
        frequency: null,
        note: null,
        cents: null,
        clarity: 0,
        peakRms: note.peakRms,
        peakDb: rmsToDb(note.peakRms),
        octaveFolded: false,
        harmonicRatio: null,
        detectLatencyMs: Math.round((nowSec - note.onsetTimeSec) * 1000),
      })
      return
    }

    // Majority vote by MIDI, median frequency of winning frames.
    const counts = new Map<number, typeof frames>()
    for (const f of frames) {
      const arr = counts.get(f.midi)
      if (arr) arr.push(f)
      else counts.set(f.midi, [f])
    }
    let bestMidi = frames[0].midi
    let bestLen = -1
    for (const [m, arr] of counts) {
      if (arr.length > bestLen || (m === note.expectedMidiAtOnset && arr.length === bestLen)) {
        bestMidi = m
        bestLen = arr.length
      }
    }
    const bestGroup = counts.get(bestMidi) ?? frames
    const freqs = bestGroup.map((f) => f.frequency).sort((a, b) => a - b)
    const medFreq = freqs[Math.floor(freqs.length / 2)]
    const avgClarity = bestGroup.reduce((a, b) => a + b.clarity, 0) / bestGroup.length
    const folded = bestGroup.some((f) => f.octaveFolded)
    const mapped = frequencyToPitch(medFreq)
    const cents =
      note.expectedMidiAtOnset !== null && bestMidi === note.expectedMidiAtOnset
        ? Math.round(1200 * Math.log2(medFreq / midiToFreq(note.expectedMidiAtOnset)))
        : mapped.cents

    const harmonicVals = bestGroup
      .map((f) => f.harmonicRatio)
      .filter((v): v is number => v !== null && Number.isFinite(v))
      .sort((a, b) => a - b)
    const medHarmonicRatio = harmonicVals.length
      ? harmonicVals[Math.floor(harmonicVals.length / 2)]
      : null
    note.harmonicRatio = medHarmonicRatio

    note.committedFreq = medFreq
    note.committedMidi = bestMidi
    this.prevCommittedMidi = bestMidi

    this.onOnset?.({
      id: note.id,
      onsetTimeSec: note.onsetTimeSec,
      midi: bestMidi,
      frequency: medFreq,
      note: mapped.note,
      cents,
      clarity: avgClarity,
      peakRms: note.peakRms,
      peakDb: rmsToDb(note.peakRms),
      octaveFolded: folded,
      harmonicRatio: medHarmonicRatio,
      detectLatencyMs: Math.round((nowSec - note.onsetTimeSec) * 1000),
    })
  }

  private finalizeActive(endSec: number): void {
    const note = this.active
    if (!note) return
    this.active = null
    if (!note.committed) {
      this.emitCommit(note, endSec, note.pitchFrames.length === 0)
    }
    const sustainEnd = Math.max(note.onsetTimeSec, Math.min(endSec, note.lastStrongSec + 0.02))
    const sustainMs = Math.max(0, Math.round((sustainEnd - note.onsetTimeSec) * 1000))
    const avgClarity = note.clarityCount > 0 ? note.claritySum / note.clarityCount : 0
    const buzzRatio = note.bodyFrames > 0 ? note.buzzFrames / note.bodyFrames : 0
    this.onFinalize?.({
      id: note.id,
      onsetTimeSec: note.onsetTimeSec,
      endTimeSec: endSec,
      sustainMs,
      peakDb: rmsToDb(note.peakRms),
      peakRms: note.peakRms,
      avgClarity,
      buzzRatio,
      bleedRatio: note.bleedRatio,
      bleedMidi: note.bleedMidi,
      minBodyClarity: note.minBodyClarity,
      harmonicRatio: note.harmonicRatio,
      steadyCents: note.steadyCents,
    })
  }

  private tailRms(len: number): number {
    const n = Math.min(len, this.ringFilled)
    if (n <= 0) return 0
    let sumSq = 0
    let idx = (this.ringPos - n + RING_SIZE) % RING_SIZE
    for (let i = 0; i < n; i++) {
      const s = this.ring[idx]
      sumSq += s * s
      idx++
      if (idx >= RING_SIZE) idx = 0
    }
    return Math.sqrt(sumSq / n)
  }

  /**
   * Feed a contiguous block of mono PCM samples.
   * `chunkEndTimeSec` is the audio-clock timestamp of the LAST sample in `samples`.
   */
  processBlock(samples: Float32Array, sampleRate: number, chunkEndTimeSec: number): void {
    const n = samples.length
    if (n === 0) return

    let hfSumSq = 0
    let prev = this.prevSample
    for (let i = 0; i < n; i++) {
      const s = samples[i]
      this.ring[this.ringPos] = s
      this.ringPos++
      if (this.ringPos >= RING_SIZE) this.ringPos = 0
      if (this.ringFilled < RING_SIZE) this.ringFilled++
      const d = s - prev
      hfSumSq += d * d
      prev = s
    }
    this.prevSample = prev

    // Use a ~21ms sliding RMS window (1024 samples @ 48kHz) so low-string
    // waveforms (E2 = 82.4Hz, ~12.1ms period) never ripple into fake onsets.
    const rmsWin = Math.max(n, Math.round(sampleRate * 0.022))
    const winRms = this.tailRms(rmsWin)
    const rms = winRms
    const hf = Math.sqrt(hfSumSq / n)
    this.smoothedRms = this.smoothedRms * 0.65 + winRms * 0.35

    const chunkDurSec = n / sampleRate
    const chunkMidSec = chunkEndTimeSec - chunkDurSec * 0.5
    const floor = this.noiseFloor

    // Multi-feature onset trigger optimized for clean DI guitar:
    // 1. Clean start from below noise floor
    // 2. Clear energy surge above the decaying baseline (new pluck over tail)
    // 3. Sharp high-frequency attack transient + energy lift (same-note re-pluck)
    const effectiveRefractory = this.strumMode ? Math.max(this.refractorySec, 0.18) : this.refractorySec
    const pastRefractory = chunkEndTimeSec - this.lastOnsetSec >= effectiveRefractory
    const baseline = Math.max(this.slowWinRms, floor * 0.5)
    const isCleanStart = this.prevWinRms < floor * 0.9 && winRms >= floor
    const isEnergyJump =
      winRms > floor * 1.25 &&
      winRms > this.prevWinRms * 1.18 &&
      winRms > baseline * 1.48 &&
      winRms - baseline > floor * 0.9
    const isTransientSpike =
      winRms > floor * 1.35 &&
      winRms > baseline * 1.18 &&
      hf > Math.max(floor * 0.3, 0.0035) &&
      hf > this.slowHf * 2.15 &&
      chunkEndTimeSec - this.lastOnsetSec >= Math.max(effectiveRefractory, 0.1)
    const isPolyTransient =
      this.polyphonicMode &&
      winRms >= floor * 1.2 &&
      chunkEndTimeSec - this.lastOnsetSec >= 0.095 &&
      ((hf > Math.max(floor * 0.35, 0.0035) && hf > this.slowHf * 1.48) ||
        (winRms > this.prevWinRms * 1.12 && winRms > baseline * 1.18 && winRms - baseline > floor * 0.5))

    // Whisper pre-trigger rescue: if a faint sympathetic open-string hum
    // (~floor..2.8*floor) triggered an onset 20-75ms before the real pluck,
    // do not let refractorySec swallow the +11dB real pluck into the whisper's
    // wrong MIDI (which also causes fake bleed=1.00).
    const activeAgeSec = this.active ? chunkEndTimeSec - this.active.onsetTimeSec : 0
    const whisperRefRms = this.active
      ? this.active.committed
        ? this.active.commitPeakRms
        : Math.min(this.active.peakRms, baseline)
      : Infinity
    const isWhisperSurgeRescue =
      this.active !== null &&
      !this.strumMode &&
      activeAgeSec >= 0.02 &&
      whisperRefRms < floor * 2.8 &&
      winRms >= Math.max(floor * 3.5, whisperRefRms * 3.5)

    const onsetFired =
      isWhisperSurgeRescue ||
      (pastRefractory && (isCleanStart || isEnergyJump || isTransientSpike || isPolyTransient))

    if (onsetFired) {
      if (this.active) {
        if (isWhisperSurgeRescue && !this.active.committed) {
          // Silently drop the uncommitted whisper so no ghost event is emitted.
          this.active = null
        } else {
          this.finalizeActive(chunkMidSec)
        }
      }
      this.lastOnsetSec = chunkMidSec
      const preLen = Math.min(2048, this.ringFilled)
      const preBuf = this.polyphonicMode && preLen >= 256 ? this.copyTail(preLen).slice() : null
      const preRms = this.polyphonicMode ? this.tailRms(Math.min(2048, Math.round(sampleRate * 0.045))) : 0
      this.active = {
        id: this.nextId++,
        onsetTimeSec: chunkMidSec,
        committed: false,
        peakRms: rms,
        commitPeakRms: rms,
        lastActiveSec: chunkEndTimeSec,
        lastStrongSec: chunkEndTimeSec,
        pitchFrames: [],
        claritySum: 0,
        clarityCount: 0,
        bodyFrames: 0,
        buzzFrames: 0,
        samplesSinceLastEval: 0,
        expectedMidiAtOnset: this.expectedMidi,
        preBuf,
        preRms,
        committedFreq: null,
        committedMidi: null,
        harmonicRatio: null,
        prevNoteMidi: this.prevCommittedMidi,
        minBodyClarity: 1,
        bleedChecked: false,
        bleedRatio: 0,
        bleedMidi: null,
        steadyPitchChecked: false,
        steadyCents: null,
      }
    }

    // Update active note envelope, pitch commit, and sustain/buzz metrics.
    if (this.active) {
      const note = this.active
      const ageSec = chunkEndTimeSec - note.onsetTimeSec
      if (rms > note.peakRms && ageSec <= 0.14) {
        note.peakRms = rms
      }
      if (rms >= floor) {
        note.lastActiveSec = chunkEndTimeSec
      }
      if (rms >= Math.max(floor * 1.05, note.peakRms * 0.12)) {
        note.lastStrongSec = chunkEndTimeSec
      }

      note.samplesSinceLastEval += n
      const evalInterval = Math.round(sampleRate * 0.012) // ~12ms pitch polling during note
      if (this.strumMode) {
        if (!note.committed && ageSec >= 0.075) {
          note.committed = true
          const winLen = Math.min(4096, this.ringFilled)
          const postSamples = winLen >= 512 ? this.copyTail(winLen).slice() : new Float32Array(0)
          this.onOnset?.({
            id: note.id,
            onsetTimeSec: note.onsetTimeSec,
            midi: null,
            frequency: null,
            note: null,
            cents: null,
            clarity: 0.9,
            peakRms: note.peakRms,
            peakDb: rmsToDb(note.peakRms),
            octaveFolded: false,
            detectLatencyMs: Math.round((chunkEndTimeSec - note.onsetTimeSec) * 1000),
            postSamples,
            sampleRate,
          })
        }
      } else if (this.polyphonicMode && note.preBuf && note.preRms >= floor * 1.25 && !note.committed) {
        if (ageSec >= 0.075) {
          const postLen = Math.min(2048, Math.round(sampleRate * 0.055), this.ringFilled)
          const postBuf = this.copyTail(postLen)
          const polyRes = detectPolyOnsetPitch(note.preBuf, postBuf, sampleRate, {
            expectedMidi: note.expectedMidiAtOnset,
            minDelta: Math.max(floor * 0.16, 0.0018),
          })
          if (polyRes) {
            note.committed = true
            const mapped = frequencyToPitch(polyRes.frequency)
            const clarity = Math.min(0.98, Math.max(0.75, polyRes.confidence))
            const cents =
              note.expectedMidiAtOnset !== null && polyRes.midi === note.expectedMidiAtOnset
                ? Math.round(1200 * Math.log2(polyRes.frequency / midiToFreq(note.expectedMidiAtOnset)))
                : polyRes.cents
            note.claritySum += clarity
            note.clarityCount++
            this.onOnset?.({
              id: note.id,
              onsetTimeSec: note.onsetTimeSec,
              midi: polyRes.midi,
              frequency: polyRes.frequency,
              note: mapped.note,
              cents,
              clarity,
              peakRms: note.peakRms,
              peakDb: rmsToDb(note.peakRms),
              octaveFolded: false,
              detectLatencyMs: Math.round((chunkEndTimeSec - note.onsetTimeSec) * 1000),
            })
          } else if (ageSec >= this.maxCommitSec) {
            this.emitCommit(note, chunkEndTimeSec, true)
          }
        }
      } else if (ageSec >= this.attackGuardSec && note.samplesSinceLastEval >= evalInterval) {
        note.samplesSinceLastEval = 0
        const detected = this.detectWithExpected(sampleRate, note.expectedMidiAtOnset, ageSec)

        if (!note.committed) {
          if (detected) {
            // In free crawl, hold off committing E3..B3 (52..59) until >= 46ms
            // post-onset so the Hann-windowed sub-octave guard has a clean
            // post-attack window (no onset-step leakage and no missed true fold).
            const awaitingFreeOctaveGuard =
              note.expectedMidiAtOnset === null &&
              detected.midi >= 52 &&
              detected.midi <= 59 &&
              ageSec < 0.046
            if (!awaitingFreeOctaveGuard) {
              note.pitchFrames.push({
                midi: detected.midi,
                frequency: detected.frequency,
                clarity: detected.clarity,
                octaveFolded: detected.octaveFolded,
                harmonicRatio: detected.harmonicRatio,
              })
              const fLen = note.pitchFrames.length
              const fastSingleClean =
                detected.clarity >= 0.9 &&
                ageSec >= 0.028 &&
                rms >= floor * 2.2 &&
                (note.expectedMidiAtOnset === null || detected.midi === note.expectedMidiAtOnset) &&
                // Free crawl high register (>= C5): a single frame can be a 2x
                // pick overtone blip, so require twoAgree below instead.
                !(note.expectedMidiAtOnset === null && detected.midi >= 72)
              const twoAgree =
                fLen >= 2 &&
                note.pitchFrames[fLen - 1].midi === note.pitchFrames[fLen - 2].midi
              if (fastSingleClean || twoAgree || fLen >= 4) {
                this.emitCommit(note, chunkEndTimeSec, false)
              }
            }
          } else if (ageSec >= this.maxCommitSec) {
            this.emitCommit(note, chunkEndTimeSec, true)
          }
        } else if (rms >= Math.max(floor * 1.4, note.peakRms * 0.12) && ageSec > 0.085) {
          note.bodyFrames++
          const hfRatio = hf / Math.max(rms, 1e-6)
          const ceiling = resolveCalibratedHfCeiling(
            note.committedFreq ?? 220,
            sampleRate,
            this.calibrationProfile,
          )
          if (detected) {
            note.minBodyClarity = Math.min(note.minBodyClarity, detected.clarity)
            note.claritySum += detected.clarity
            note.clarityCount++
          }
          const isClarityDrop =
            ageSec >= 0.06 &&
            ageSec <= 0.35 &&
            rms >= Math.max(floor * 2.2, note.peakRms * 0.35) &&
            (!detected || detected.clarity < 0.74)
          const isHighClarity = detected !== null && detected.clarity >= 0.87
          const isBuzzFrame = isHighClarity
            ? hfRatio > ceiling * 1.45
            : hfRatio > ceiling || isClarityDrop
          if (isBuzzFrame) {
            note.buzzFrames++
          }
        }
      } else if (!note.committed && ageSec >= this.maxCommitSec) {
        this.emitCommit(note, chunkEndTimeSec, true)
      }

      // Steady-body pitch refinement once per note on [+40ms .. +125ms]
      // (centered at ~+82ms): past the initial 0-35ms pluck-tension sharp
      // spike, before early finger-lift pitch droop, and gated by strong RMS
      // (>= 40% peak) so staccato releases fall back cleanly to onset cents.
      const pitchWinLen = this.ringFilled >= 4096 ? 4096 : 2048
      const minSteadyPitchAgeSec = pitchWinLen / sampleRate + 0.04
      if (
        !this.polyphonicMode &&
        !this.strumMode &&
        note.committed &&
        !note.steadyPitchChecked &&
        ageSec >= minSteadyPitchAgeSec &&
        note.committedMidi !== null &&
        this.ringFilled >= 2048
      ) {
        note.steadyPitchChecked = true
        const matchesExpected =
          note.expectedMidiAtOnset === null || note.committedMidi === note.expectedMidiAtOnset
        if (matchesExpected && rms >= Math.max(floor * 2.0, note.peakRms * 0.4)) {
          note.steadyCents = refineBodyCents(
            hannWindowed(this.copyTail(pitchWinLen)),
            sampleRate,
            note.committedMidi,
          )
        }
      }

      // Single-note string-bleed check once per sustain body via Hann-windowed
      // narrowband Goertzel. Require ageSec >= winLen/sr + 0.055 so the entire
      // analysis window sits strictly AFTER the pick-attack transient (~55ms+),
      // avoiding false bleed alarms from attack clicks or rectangular sidelobes.
      const bleedWinLen = this.ringFilled >= 4096 ? 4096 : 2048
      const minBleedAgeSec = bleedWinLen / sampleRate + 0.055
      if (
        !this.polyphonicMode &&
        !this.strumMode &&
        note.committed &&
        !note.bleedChecked &&
        ageSec >= minBleedAgeSec &&
        note.committedMidi !== null &&
        note.committedFreq !== null &&
        this.ringFilled >= 2048
      ) {
        note.bleedChecked = true
        const winLen = bleedWinLen
        const buf = hannWindowed(this.copyTail(winLen))
        let playedFreq = note.committedFreq
        let f0Mag = goertzelMagnitude(buf, sampleRate, playedFreq)
        // If strong neighbor-string bleed pulled monophonic pitchy to a sub-harmonic/other string,
        // anchor the bleed reference to the expected pitch when it is genuinely ringing strongly.
        if (note.expectedMidiAtOnset !== null && note.committedMidi !== note.expectedMidiAtOnset) {
          const expFreq = midiToFreq(note.expectedMidiAtOnset)
          const expMag = goertzelMagnitude(buf, sampleRate, expFreq)
          if (expMag > 5e-5 && expMag >= f0Mag * 0.65) {
            playedFreq = expFreq
            f0Mag = expMag
          }
        }
        if (f0Mag > 5e-5) {
          const minFreqGap = (sampleRate / winLen) * 2.4
          const candidateSet = new Set<number>(OPEN_STRING_MIDIS)
          if (note.prevNoteMidi !== null) candidateSet.add(note.prevNoteMidi)
          let maxRatio = 0
          let worstMidi: number | null = null
          for (const candMidi of candidateSet) {
            const candFreq = midiToFreq(candMidi)
            if (Math.abs(candFreq - playedFreq) < minFreqGap) continue
            let isUpperHarmonic = false
            for (const k of [2, 3, 4]) {
              if (
                Math.abs(1200 * Math.log2(candFreq / (playedFreq * k))) < 65 ||
                Math.abs(candFreq - playedFreq * k) < minFreqGap
              ) {
                isUpperHarmonic = true
                break
              }
            }
            if (isUpperHarmonic) continue
            const ratio = goertzelMagnitude(buf, sampleRate, candFreq) / f0Mag
            if (ratio > maxRatio) {
              maxRatio = ratio
              worstMidi = candMidi
            }
          }
          note.bleedRatio = Math.min(1, Math.round(maxRatio * 100) / 100)
          note.bleedMidi = maxRatio >= 0.30 ? worstMidi : null
        }
      }

      // Close note when decayed below floor for 80ms.
      if (chunkEndTimeSec - note.lastActiveSec >= 0.08 && ageSec >= 0.09) {
        this.finalizeActive(note.lastActiveSec)
      }
    }

    // Live pitch readout (every ~32ms when signal is active).
    this.liveSamplesSinceEval += n
    if (this.liveSamplesSinceEval >= Math.round(sampleRate * 0.032)) {
      this.liveSamplesSinceEval = 0
      if (rms < floor) {
        this.liveMissCount++
        if (this.liveMissCount >= 3) {
          this.lastLive = null
        }
      } else {
        const det = this.detectWithExpected(sampleRate, this.expectedMidi)
        if (det) {
          this.liveMissCount = 0
          this.lastLive = {
            midi: det.midi,
            frequency: det.frequency,
            note: det.note,
            cents: det.cents,
            clarity: det.clarity,
            rms,
            dbfs: rmsToDb(rms),
          }
        } else {
          this.liveMissCount++
          if (this.liveMissCount >= 4) this.lastLive = null
        }
      }
    }

    this.prevWinRms = winRms
    // Update decaying baselines slowly so real attacks stand out clearly against sustain.
    this.slowWinRms = winRms > this.slowWinRms ? this.slowWinRms * 0.78 + winRms * 0.22 : this.slowWinRms * 0.94 + winRms * 0.06
    this.slowHf = hf > this.slowHf ? this.slowHf * 0.78 + hf * 0.22 : this.slowHf * 0.92 + hf * 0.08
  }
}

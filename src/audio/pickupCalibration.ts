/**
 * Pure open-string pickup self-calibration engine.
 *
 * Measures the real silence noise floor plus per-string clean high-frequency
 * (diff-RMS) ceilings across all 6 open strings, so `RealtimeGuitarTracker`
 * can tell a bright clean pluck from genuine HF buzz on *this* guitar +
 * pickup + interface chain. Kept free of DOM / browser-storage imports so it
 * runs identically in the browser and in Node unit tests.
 */
import { detectPitch, fastWindowSize } from './pitch.ts'
import { goertzelMagnitude } from './polyDetector.ts'

export const OPEN_STRING_CALIBRATION_SPECS = [
  { stringIdx: 0, midi: 40, label: '6弦 E2', hint: '最粗的低音 E 弦' },
  { stringIdx: 1, midi: 45, label: '5弦 A2', hint: '次粗的 A 弦' },
  { stringIdx: 2, midi: 50, label: '4弦 D3', hint: '第 4 弦 D' },
  { stringIdx: 3, midi: 55, label: '3弦 G3', hint: '第 3 弦 G' },
  { stringIdx: 4, midi: 59, label: '2弦 B3', hint: '第 2 弦 B' },
  { stringIdx: 5, midi: 64, label: '1弦 E4', hint: '最细的高音 e 弦' },
] as const

export interface StringCalibrationSample {
  stringIdx: number
  midi: number
  medianHfRatio: number
  p90HfRatio: number
  hfCeiling: number
  medianClarity: number
  peakDb: number
  cents: number
  sustainMs: number
}

export interface PickupCalibrationProfile {
  version: 1
  calibratedAt: number
  deviceLabel: string
  sampleRate: number
  silenceRms: number
  silenceDb: number
  recommendedNoiseFloor: number
  strings: StringCalibrationSample[]
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function round4(v: number): number {
  return Math.round(v * 10000) / 10000
}

function rmsToDb(rms: number): number {
  return rms > 1e-6 ? 20 * Math.log10(rms) : -120
}

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/** Nearest-rank percentile on an ascending-sorted copy. */
function percentileOf(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = clamp(Math.ceil(p * sorted.length) - 1, 0, sorted.length - 1)
  return sorted[idx]
}

function blockRms(samples: Float32Array, start: number, len: number): number {
  const end = Math.min(samples.length, start + len)
  if (end <= start) return 0
  let sumSq = 0
  for (let i = start; i < end; i++) sumSq += samples[i] * samples[i]
  return Math.sqrt(sumSq / (end - start))
}

/**
 * Default clean HF ceiling — exact same formula previously inlined in
 * `realtimeTracker.ts` (kept byte-identical so uncalibrated behavior is
 * unchanged).
 */
export function defaultCleanHfCeiling(freqHz: number, sampleRate: number): number {
  const base = (2 * Math.PI * Math.max(70, Math.min(1200, freqHz))) / Math.max(8000, sampleRate)
  return Math.min(0.55, 0.15 + 4.8 * base)
}

/**
 * Measure the silence floor from a raw PCM capture: slice into ~25ms blocks,
 * take block RMS, and report p75 (typical) + p95 (peak-ish) percentiles so a
 * brief rustle during the 2s window does not skew the recommended gate.
 */
export function measureSilenceFloor(
  samples: Float32Array,
  sampleRate: number,
): { silenceRms: number; silencePeakRms: number; silenceDb: number } {
  if (samples.length === 0 || !(sampleRate > 0)) {
    return { silenceRms: 0, silencePeakRms: 0, silenceDb: rmsToDb(0) }
  }
  const blockLen = Math.max(64, Math.round(sampleRate * 0.025))
  const rmsList: number[] = []
  for (let start = 0; start < samples.length; start += blockLen) {
    rmsList.push(blockRms(samples, start, blockLen))
  }
  const silenceRms = percentileOf(rmsList, 0.75)
  const silencePeakRms = percentileOf(rmsList, 0.95)
  return {
    silenceRms,
    silencePeakRms,
    silenceDb: Math.round(rmsToDb(silenceRms) * 100) / 100,
  }
}

interface BlockStat {
  start: number
  rms: number
  hf: number
}

/** ~22ms non-overlapping blocks with RMS + diff-RMS (matches realtimeTracker). */
function buildBlocks(samples: Float32Array, sampleRate: number): BlockStat[] {
  const blockLen = Math.max(64, Math.round(sampleRate * 0.022))
  const blocks: BlockStat[] = []
  for (let start = 0; start < samples.length; start += blockLen) {
    const end = Math.min(samples.length, start + blockLen)
    let sumSq = 0
    let hfSumSq = 0
    for (let i = start; i < end; i++) {
      const s = samples[i]
      sumSq += s * s
      const prev = i > 0 ? samples[i - 1] : 0
      const d = s - prev
      hfSumSq += d * d
    }
    const n = end - start
    blocks.push({
      start,
      rms: n > 0 ? Math.sqrt(sumSq / n) : 0,
      hf: n > 0 ? Math.sqrt(hfSumSq / n) : 0,
    })
  }
  return blocks
}

/**
 * Analyze one captured open-string pluck (contiguous PCM including a short
 * pre-roll). Returns the calibrated per-string sample, or a user-facing
 * retry reason — bad captures are never saved.
 */
export function analyzeOpenStringCapture(
  samples: Float32Array,
  sampleRate: number,
  expectedStringIdx: number,
  opts?: { silencePeakRms?: number },
): { ok: true; sample: StringCalibrationSample } | { ok: false; reason: string; detectedMidi?: number | null } {
  const spec = OPEN_STRING_CALIBRATION_SPECS[expectedStringIdx]
  if (!spec || !(sampleRate > 0) || samples.length === 0) {
    return { ok: false, reason: '声音太弱，请正常力度轻拨空弦', detectedMidi: null }
  }
  const silencePeakRms = opts?.silencePeakRms ?? 0.002
  const blocks = buildBlocks(samples, sampleRate)
  if (blocks.length === 0) {
    return { ok: false, reason: '声音太弱，请正常力度轻拨空弦', detectedMidi: null }
  }
  let peakRms = 0
  for (const b of blocks) if (b.rms > peakRms) peakRms = b.rms
  const peakDbRaw = rmsToDb(peakRms)
  const onsetThreshold = Math.max(silencePeakRms * 3.5, 0.008)
  const onsetBlock = blocks.find((b) => b.rms > onsetThreshold)
  if (!onsetBlock || peakDbRaw < -36) {
    return { ok: false, reason: '声音太弱，请正常力度轻拨空弦', detectedMidi: null }
  }
  const onsetIdx = onsetBlock.start
  const expectedFreq = midiToFreq(spec.midi)
  const bodyStartIdx = onsetIdx + Math.round(sampleRate * 0.085)
  const bodyEndIdx = Math.min(samples.length, onsetIdx + Math.round(sampleRate * 0.75))

  // Pitch frames across the steady body (~25ms hop, 2048/4096 window).
  let winLen = Math.round(clamp(fastWindowSize(sampleRate, expectedFreq), 2048, 4096))
  if (winLen > samples.length) winLen = samples.length
  const hop = Math.max(256, Math.round(sampleRate * 0.025))
  const freqs: number[] = []
  const clarities: number[] = []
  if (winLen >= 512 && bodyStartIdx < samples.length) {
    for (let pos = bodyStartIdx; pos < bodyEndIdx && pos + winLen <= samples.length; pos += hop) {
      const frame = samples.subarray(pos, pos + winLen)
      const res = detectPitch(frame, sampleRate, 0.72)
      if (!res) continue
      let freq = res.frequency
      // Wound low strings (6弦/5弦): pitchy may lock onto the 2nd harmonic.
      // Fold /2 only when a genuine fundamental is present at freq/2
      // (Hann-windowed Goertzel inside goertzelMagnitude).
      if (spec.stringIdx <= 1) {
        const centsToDouble = 1200 * Math.log2(freq / (expectedFreq * 2))
        if (Math.abs(centsToDouble) <= 80) {
          const subMag = goertzelMagnitude(frame, sampleRate, freq / 2)
          const detMag = goertzelMagnitude(frame, sampleRate, freq)
          if (detMag > 1e-9 && subMag >= detMag * 0.15) {
            freq = freq / 2
          }
        }
      }
      freqs.push(freq)
      clarities.push(res.clarity)
    }
  }

  const medianClarityRaw = medianOf(clarities)
  const medianFreq = medianOf(freqs)
  const detectedMidi =
    freqs.length > 0 && medianFreq > 0 ? Math.round(69 + 12 * Math.log2(medianFreq / 440)) : null
  if (freqs.length === 0 || medianClarityRaw < 0.78) {
    return {
      ok: false,
      reason: '声音不够清晰（可能碰到琴弦或闷音），请左手离开指板重拨',
      detectedMidi,
    }
  }

  const cents = Math.round(1200 * Math.log2(medianFreq / expectedFreq))
  if (Math.abs(cents) > 100) {
    const matched = OPEN_STRING_CALIBRATION_SPECS.find((s) => {
      if (s.stringIdx === spec.stringIdx) return false
      const c = 1200 * Math.log2(medianFreq / midiToFreq(s.midi))
      return Math.abs(c) <= 70
    })
    return {
      ok: false,
      reason: matched
        ? `检测到的是 ${matched.label}，请改拨 ${spec.label}`
        : `音高偏差过大，请确认拨的是 ${spec.label} 且左手未按品`,
      detectedMidi,
    }
  }

  // HF brightness across steady body blocks (diff-RMS metric, same as tracker).
  const hfRatios: number[] = []
  for (const b of blocks) {
    if (b.start < bodyStartIdx || b.start >= bodyEndIdx) continue
    if (b.rms < peakRms * 0.15) continue
    hfRatios.push(b.hf / Math.max(b.rms, 1e-6))
  }
  const medianHfRatio = medianOf(hfRatios)
  const p90HfRatio = percentileOf(hfRatios, 0.9)
  const defCeil = defaultCleanHfCeiling(expectedFreq, sampleRate)
  const raw = Math.max(p90HfRatio * 1.48, medianHfRatio * 1.65)
  const hfCeiling = clamp(
    raw,
    Math.max(0.14, defCeil * 0.75),
    Math.min(0.68, Math.max(defCeil * 1.35, 0.55)),
  )

  // Sustain: onset until block RMS drops below the decay threshold.
  const sustainThreshold = Math.max(peakRms * 0.12, silencePeakRms * 1.5)
  let sustainEndIdx = samples.length
  for (const b of blocks) {
    if (b.start > onsetIdx && b.rms < sustainThreshold) {
      sustainEndIdx = b.start
      break
    }
  }
  const sustainMs = Math.max(
    0,
    Math.round(((sustainEndIdx - onsetIdx) / sampleRate) * 1000),
  )

  return {
    ok: true,
    sample: {
      stringIdx: spec.stringIdx,
      midi: spec.midi,
      medianHfRatio: round4(medianHfRatio),
      p90HfRatio: round4(p90HfRatio),
      hfCeiling: round4(hfCeiling),
      medianClarity: Math.round(medianClarityRaw * 1000) / 1000,
      peakDb: Math.round(peakDbRaw * 10) / 10,
      cents,
      sustainMs,
    },
  }
}

/**
 * Assemble the persisted profile. The recommended noise gate sits safely
 * above finger-lift rustles (silence p95) and quiet-string tails, while a
 * quieter real pluck can never be gated out: it is also capped at
 * `quietestStringRms * 0.035` (≈ −29 dB re the quietest string).
 */
export function buildPickupCalibrationProfile(params: {
  silenceRms: number
  silencePeakRms: number
  strings: StringCalibrationSample[]
  sampleRate: number
  deviceLabel?: string
  calibratedAt?: number
}): PickupCalibrationProfile {
  const sorted = [...params.strings].sort((a, b) => a.stringIdx - b.stringIdx)
  const quietestStringRms =
    sorted.length > 0 ? Math.min(...sorted.map((s) => Math.pow(10, s.peakDb / 20))) : 0
  const recommendedNoiseFloor = round4(
    clamp(
      Math.max(params.silencePeakRms * 3.5, quietestStringRms * 0.035, 0.007),
      0.007,
      0.045,
    ),
  )
  return {
    version: 1,
    calibratedAt: params.calibratedAt ?? Date.now(),
    deviceLabel: params.deviceLabel ?? '',
    sampleRate: params.sampleRate,
    silenceRms: params.silenceRms,
    silenceDb: Math.round(rmsToDb(params.silenceRms) * 100) / 100,
    recommendedNoiseFloor,
    strings: sorted,
  }
}

/**
 * Resolve the calibrated HF ceiling at an arbitrary frequency: log-frequency
 * interpolation between the six open-string ceilings, with the default
 * formula's slope anchoring extrapolation above 1弦 E4.
 */
export function resolveCalibratedHfCeiling(
  freqHz: number,
  sampleRate: number,
  profile?: PickupCalibrationProfile | null,
): number {
  if (!profile || !Array.isArray(profile.strings) || profile.strings.length < 6) {
    return defaultCleanHfCeiling(freqHz, sampleRate)
  }
  const sorted = [...profile.strings].sort((a, b) => a.stringIdx - b.stringIdx)
  const freqs = sorted.map((s) => midiToFreq(s.midi))
  const firstFreq = freqs[0]
  const lastFreq = freqs[sorted.length - 1]
  if (!(freqHz > 0) || !Number.isFinite(freqHz)) {
    return defaultCleanHfCeiling(freqHz, sampleRate)
  }
  if (freqHz <= firstFreq) {
    return sorted[0].hfCeiling
  }
  if (freqHz >= lastFreq) {
    const ratio =
      defaultCleanHfCeiling(freqHz, sampleRate) /
      defaultCleanHfCeiling(midiToFreq(64), sampleRate)
    return clamp(sorted[sorted.length - 1].hfCeiling * ratio, 0.14, 0.68)
  }
  for (let i = 0; i < freqs.length - 1; i++) {
    if (freqHz >= freqs[i] && freqHz <= freqs[i + 1]) {
      const c0 = sorted[i].hfCeiling
      const c1 = sorted[i + 1].hfCeiling
      const t =
        (Math.log(freqHz) - Math.log(freqs[i])) / (Math.log(freqs[i + 1]) - Math.log(freqs[i]))
      if (c0 > 0 && c1 > 0) {
        return Math.exp((1 - t) * Math.log(c0) + t * Math.log(c1))
      }
      return (1 - t) * c0 + t * c1
    }
  }
  return defaultCleanHfCeiling(freqHz, sampleRate)
}

/** Human-readable tuning warnings for strings off by >= thresholdCents. */
export function summarizeTuningWarnings(
  profile: PickupCalibrationProfile,
  thresholdCents = 12,
): Array<{ stringIdx: number; label: string; cents: number; text: string }> {
  const warnings: Array<{ stringIdx: number; label: string; cents: number; text: string }> = []
  const sorted = [...profile.strings].sort((a, b) => a.stringIdx - b.stringIdx)
  for (const s of sorted) {
    if (Math.abs(s.cents) < thresholdCents) continue
    const spec = OPEN_STRING_CALIBRATION_SPECS[s.stringIdx]
    const label = spec ? spec.label : `${6 - s.stringIdx}弦`
    const direction = s.cents > 0 ? '偏高' : '偏低'
    const signed = s.cents > 0 ? `+${s.cents}` : `${s.cents}`
    warnings.push({
      stringIdx: s.stringIdx,
      label,
      cents: s.cents,
      text: `${6 - s.stringIdx}弦${direction} ${signed}c`,
    })
  }
  return warnings
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** Defensive validator for profiles deserialized from SQLite / browser storage. */
export function isValidPickupCalibrationProfile(v: unknown): v is PickupCalibrationProfile {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const p = v as Record<string, unknown>
  if (p.version !== 1) return false
  if (!isFiniteNumber(p.calibratedAt) || p.calibratedAt <= 0) return false
  if (typeof p.deviceLabel !== 'string') return false
  if (!isFiniteNumber(p.sampleRate) || p.sampleRate <= 0) return false
  if (!isFiniteNumber(p.silenceRms) || p.silenceRms < 0) return false
  if (!isFiniteNumber(p.silenceDb)) return false
  if (!isFiniteNumber(p.recommendedNoiseFloor) || p.recommendedNoiseFloor <= 0) return false
  if (!Array.isArray(p.strings) || p.strings.length !== 6) return false
  const seen = new Set<number>()
  for (const raw of p.strings as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
    const s = raw as Record<string, unknown>
    if (!isFiniteNumber(s.stringIdx) || !Number.isInteger(s.stringIdx)) return false
    if (s.stringIdx < 0 || s.stringIdx > 5 || seen.has(s.stringIdx)) return false
    seen.add(s.stringIdx)
    const spec = OPEN_STRING_CALIBRATION_SPECS[s.stringIdx]
    if (!spec) return false
    if (s.midi !== spec.midi) return false
    if (!isFiniteNumber(s.medianHfRatio) || s.medianHfRatio < 0) return false
    if (!isFiniteNumber(s.p90HfRatio) || s.p90HfRatio < 0) return false
    if (!isFiniteNumber(s.hfCeiling) || s.hfCeiling < 0.05 || s.hfCeiling > 1) return false
    if (!isFiniteNumber(s.medianClarity) || s.medianClarity < 0 || s.medianClarity > 1) return false
    if (!isFiniteNumber(s.peakDb)) return false
    if (!isFiniteNumber(s.cents) || Math.abs(s.cents) > 200) return false
    if (!isFiniteNumber(s.sustainMs) || s.sustainMs < 0) return false
  }
  return seen.size === 6
}

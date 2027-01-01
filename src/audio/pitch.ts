import { PitchDetector } from 'pitchy'

export interface PitchResult {
  /** detected fundamental frequency in Hz */
  frequency: number
  /** nearest MIDI note number */
  midi: number
  /** note name, e.g. "E2", "C#4" */
  note: string
  /** deviation from the nearest note in cents (-50..50) */
  cents: number
  /** detector clarity, 0..1 */
  clarity: number
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

// One detector per window size; findPitch reuses its internal buffers.
const detectors = new Map<number, PitchDetector<Float32Array>>()

function detectorFor(length: number): PitchDetector<Float32Array> {
  let detector = detectors.get(length)
  if (!detector) {
    detector = PitchDetector.forFloat32Array(length)
    detectors.set(length, detector)
  }
  return detector
}

export function frequencyToPitch(frequency: number): Omit<PitchResult, 'clarity'> {
  const midiFloat = 69 + 12 * Math.log2(frequency / 440)
  const midi = Math.round(midiFloat)
  return {
    frequency,
    midi,
    // 负数音级取模会越界返回 undefined（如误判的 ~5Hz 噪声 -> "undefined-2"），统一归一化。
    note: `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`,
    cents: Math.round((midiFloat - midi) * 100),
  }
}

/**
 * Detect the pitch of a single frame of mono audio.
 * Returns null for silence / unclear input.
 */
export function detectPitch(
  samples: Float32Array,
  sampleRate: number,
  minClarity = 0.9,
): PitchResult | null {
  if (samples.length === 0) return null
  const [frequency, clarity] = detectorFor(samples.length).findPitch(samples, sampleRate)
  // 吉他频段外（噪声/轰声误判出的个位数 Hz 等）直接丢弃，不产生越界音名。
  if (
    !frequency ||
    !Number.isFinite(frequency) ||
    frequency < 55 ||
    frequency > 2000 ||
    clarity < minClarity
  )
    return null
  return { ...frequencyToPitch(frequency), clarity }
}

/**
 * Window size aiming for ~6 periods of `frequency`, clamped to 1024..8192.
 * Longer windows for low strings (accuracy), shorter for high (speed).
 */
export function adaptiveWindowSize(sampleRate: number, frequency: number): number {
  const target = (sampleRate / Math.max(frequency, 1)) * 6
  let size = 1024
  while (size < target && size < 8192) size *= 2
  return size
}

/**
 * Lower-latency window targeting ~4.5 periods for clean DI pickup signals,
 * clamped to 1024..4096 (~21ms on high strings, ~55-85ms on low E2).
 */
export function fastWindowSize(sampleRate: number, frequency: number): number {
  const target = (sampleRate / Math.max(frequency, 1)) * 4.5
  let size = 1024
  while (size < target && size < 4096) size *= 2
  return size
}

export interface ToneAnalysis extends Omit<PitchResult, 'clarity'> {
  /** frames that voted for the winning note */
  acceptedFrames: number
  /** total frames evaluated after the attack guard */
  totalFrames: number
}

/**
 * Analyze one plucked tone (a buffer between onsets) with:
 * - attack guard: the first ~120ms is skipped (pitch starts sharp, then settles)
 * - adaptive window sized to the coarse-detected pitch
 * - majority vote by MIDI note + median frequency (suppresses octave errors)
 * Returns null if no stable pitch emerges.
 */
export function analyzeTone(
  samples: Float32Array,
  sampleRate: number,
  options: { minClarity?: number } = {},
): ToneAnalysis | null {
  const minClarity = options.minClarity ?? 0.85
  // Coarse pass with a fixed window to size the adaptive window.
  const coarseLen = Math.min(4096, samples.length)
  const coarse = detectPitch(samples.slice(0, coarseLen), sampleRate, minClarity)
  const windowSize = coarse
    ? adaptiveWindowSize(sampleRate, coarse.frequency)
    : 4096
  const hop = Math.max(256, Math.floor(windowSize / 4))
  const start = Math.round(sampleRate * 0.12)
  // Only the first ~1.2s after the attack: later the fundamental decays
  // faster than its harmonics and frames drift to octave-up errors.
  const endLimit = start + Math.round(sampleRate * 1.2)

  const results: PitchResult[] = []
  for (
    let off = start;
    off + windowSize <= samples.length && off <= endLimit;
    off += hop
  ) {
    const r = detectPitch(samples.slice(off, off + windowSize), sampleRate, minClarity)
    if (r) results.push(r)
  }
  if (results.length < 2) return null

  const counts = new Map<number, number>()
  for (const r of results) counts.set(r.midi, (counts.get(r.midi) ?? 0) + 1)
  const [majorityMidi, majorityCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
  if (majorityCount / results.length < 0.4) return null

  const freqs = results
    .filter((r) => r.midi === majorityMidi)
    .map((r) => r.frequency)
    .sort((a, b) => a - b)
  const median = freqs[Math.floor(freqs.length / 2)]
  return {
    ...frequencyToPitch(median),
    acceptedFrames: majorityCount,
    totalFrames: results.length,
  }
}

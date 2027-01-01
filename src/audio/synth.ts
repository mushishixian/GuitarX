/**
 * Mock audio source: Karplus-Strong plucked-string synthesis.
 * Stands in for the sound-card line input until real hardware is wired up,
 * so the analysis pipeline can be developed and verified without a guitar.
 */

// Deterministic pseudo-random source so test fixtures are reproducible.
function noise(seedRef: { state: number }): number {
  seedRef.state = (seedRef.state * 1103515245 + 12345) % 2147483648
  return seedRef.state / 1073741824 - 1
}

/** Generate a plucked-string tone at `frequency` Hz. */
export function pluckTone(
  frequency: number,
  durationSec: number,
  sampleRate: number,
): Float32Array {
  const length = Math.round(durationSec * sampleRate)
  const out = new Float32Array(length)
  const period = Math.max(2, Math.round(sampleRate / frequency))
  const delay = new Float32Array(period)
  const rand = { state: 1234567 }
  for (let i = 0; i < period; i++) delay[i] = noise(rand) * 0.5

  for (let i = 0; i < length; i++) {
    const idx = i % period
    const current = delay[idx]
    const next = delay[(idx + 1) % period]
    delay[idx] = 0.996 * 0.5 * (current + next)
    out[i] = current
  }
  return out
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

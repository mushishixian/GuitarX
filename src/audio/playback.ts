import { Soundfont } from 'smplr'

interface ScheduledNote {
  freq: number
  atSec: number
  durSec: number
}

let ctx: AudioContext | null = null
let guitar: ReturnType<typeof Soundfont> | null = null
let readyPromise: Promise<boolean> | null = null
let playbackGen = 0
const activeOscillators = new Set<OscillatorNode>()
const activeGains = new Set<GainNode>()
const activeStops = new Set<() => void>()

function ensureCtx(): AudioContext {
  ctx ??= new AudioContext()
  return ctx
}

function loadGuitar(audioCtx: AudioContext): Promise<boolean> {
  readyPromise ??= (async () => {
    try {
      guitar = Soundfont(audioCtx, { instrument: 'acoustic_guitar_steel', volume: 90 })
      await Promise.race([
        guitar.ready,
        new Promise((_, reject) => window.setTimeout(() => reject(new Error('timeout')), 8000)),
      ])
      return true
    } catch {
      return false
    }
  })()
  return readyPromise
}

/** Stop all scheduled demo notes immediately and invalidate in-flight scheduling. */
export function stopNotes(): void {
  playbackGen++
  try {
    guitar?.stop()
  } catch {
    // ignore already-stopped instrument
  }
  for (const stop of [...activeStops]) {
    try {
      stop()
    } catch {
      // ignore already-stopped voices
    }
  }
  activeStops.clear()
  for (const osc of [...activeOscillators]) {
    try {
      osc.stop()
    } catch {
      // already ended / already stopped
    }
    try {
      osc.disconnect()
    } catch {
      // ignore
    }
  }
  activeOscillators.clear()
  for (const gain of [...activeGains]) {
    try {
      gain.disconnect()
    } catch {
      // ignore
    }
  }
  activeGains.clear()
}

function playOscillator(audioCtx: AudioContext, note: ScheduledNote, startAt: number) {
  const osc = audioCtx.createOscillator()
  const gain = audioCtx.createGain()
  const at = startAt + note.atSec
  osc.type = 'triangle'
  osc.frequency.value = note.freq
  gain.gain.setValueAtTime(0.22, at)
  gain.gain.exponentialRampToValueAtTime(0.001, at + Math.max(0.1, note.durSec * 0.95))
  osc.connect(gain).connect(audioCtx.destination)
  activeOscillators.add(osc)
  activeGains.add(gain)
  osc.onended = () => {
    activeOscillators.delete(osc)
    activeGains.delete(gain)
    try {
      osc.disconnect()
    } catch {
      // ignore
    }
    try {
      gain.disconnect()
    } catch {
      // ignore
    }
  }
  osc.start(at)
  osc.stop(at + note.durSec)
}

/** Play notes (freq in Hz) with a sampled steel-string guitar, oscillator fallback. */
export async function playNotes(notes: ScheduledNote[]): Promise<void> {
  stopNotes()
  const gen = playbackGen
  const audioCtx = ensureCtx()
  await audioCtx.resume()
  if (gen !== playbackGen) return
  const ok = await loadGuitar(audioCtx)
  if (gen !== playbackGen) return
  const startAt = audioCtx.currentTime + 0.05
  if (ok && guitar) {
    for (const note of notes) {
      if (gen !== playbackGen) return
      const midi = 69 + 12 * Math.log2(note.freq / 440)
      const handle = guitar.start({
        note: midi,
        time: startAt + note.atSec,
        duration: note.durSec,
        velocity: 90,
      })
      if (typeof handle === 'function') {
        const stopHandle = () => {
          try {
            handle()
          } catch {
            // ignore already-stopped voice
          }
        }
        activeStops.add(stopHandle)
        window.setTimeout(
          () => activeStops.delete(stopHandle),
          Math.max(0, (note.atSec + note.durSec + 0.5) * 1000),
        )
      }
    }
  } else {
    for (const note of notes) {
      if (gen !== playbackGen) return
      playOscillator(audioCtx, note, startAt)
    }
  }
}

export function playFrequency(freq: number, durSec = 1.2): void {
  void playNotes([{ freq, atSec: 0, durSec }])
}

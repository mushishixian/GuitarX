import { Soundfont } from 'smplr'

interface ScheduledNote {
  freq: number
  atSec: number
  durSec: number
}

let ctx: AudioContext | null = null
let guitar: ReturnType<typeof Soundfont> | null = null
let readyPromise: Promise<boolean> | null = null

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

function playOscillator(audioCtx: AudioContext, note: ScheduledNote, startAt: number) {
  const osc = audioCtx.createOscillator()
  const gain = audioCtx.createGain()
  const at = startAt + note.atSec
  osc.type = 'triangle'
  osc.frequency.value = note.freq
  gain.gain.setValueAtTime(0.22, at)
  gain.gain.exponentialRampToValueAtTime(0.001, at + Math.max(0.1, note.durSec * 0.95))
  osc.connect(gain).connect(audioCtx.destination)
  osc.start(at)
  osc.stop(at + note.durSec)
}

/** Play notes (freq in Hz) with a sampled steel-string guitar, oscillator fallback. */
export async function playNotes(notes: ScheduledNote[]): Promise<void> {
  const audioCtx = ensureCtx()
  await audioCtx.resume()
  const ok = await loadGuitar(audioCtx)
  const startAt = audioCtx.currentTime + 0.05
  if (ok && guitar) {
    for (const note of notes) {
      const midi = 69 + 12 * Math.log2(note.freq / 440)
      guitar.start({
        note: midi,
        time: startAt + note.atSec,
        duration: note.durSec,
        velocity: 90,
      })
    }
  } else {
    for (const note of notes) playOscillator(audioCtx, note, startAt)
  }
}

export function playFrequency(freq: number, durSec = 1.2): void {
  void playNotes([{ freq, atSec: 0, durSec }])
}

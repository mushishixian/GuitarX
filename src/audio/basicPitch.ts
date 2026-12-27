import type { BasicPitch } from '@spotify/basic-pitch'

export interface BasicPitchEvent {
  pitchMidi: number
  startSec: number
  endSec: number
  amplitude: number
}

let enginePromise: Promise<BasicPitch> | null = null

/** Load (once) the polyphonic transcription model served from /basic-pitch-model/. */
export function preloadBasicPitch(): Promise<BasicPitch> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const { BasicPitch: BP } = await import('@spotify/basic-pitch')
      return new BP('/basic-pitch-model/model.json')
    })()
    enginePromise.catch(() => {
      enginePromise = null
    })
  }
  return enginePromise
}

/**
 * Transcribe a mono segment to note events with Basic Pitch (22050 Hz
 * rendering inside, same pattern as the Tuner page demo). Caller supplies
 * samples at the capture sample rate.
 */
export async function transcribeMono(samples: Float32Array, sampleRate: number): Promise<BasicPitchEvent[]> {
  const outLen = Math.max(1, Math.ceil((samples.length * 22050) / sampleRate))
  const offCtx = new OfflineAudioContext(1, outLen, 22050)
  const buf = offCtx.createBuffer(1, samples.length, sampleRate)
  buf.copyToChannel(new Float32Array(samples), 0)
  const src = offCtx.createBufferSource()
  src.buffer = buf
  src.connect(offCtx.destination)
  src.start()
  const mono = (await offCtx.startRendering()).getChannelData(0)

  const [{ noteFramesToTime, outputToNotesPoly }, engine] = await Promise.all([
    import('@spotify/basic-pitch'),
    preloadBasicPitch(),
  ])
  const frames: number[][] = []
  const onsets: number[][] = []
  const contours: number[][] = []
  await engine.evaluateModel(
    mono,
    (f, o, c) => {
      frames.push(...f)
      onsets.push(...o)
      contours.push(...c)
    },
    () => undefined,
  )
  void contours
  const events = noteFramesToTime(outputToNotesPoly(frames, onsets, 0.5, 0.3, 5))
  return events.map((e) => ({
    pitchMidi: e.pitchMidi,
    startSec: e.startTimeSeconds,
    endSec: e.startTimeSeconds + e.durationSeconds,
    amplitude: e.amplitude,
  }))
}

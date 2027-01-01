import { Chord, Note, Scale } from 'tonal'

const PITCH_CLASS_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** Pitch classes (0 = C) of a named scale, via Tonal. */
export function scalePitchClasses(scaleName: string): number[] {
  return Scale.get(scaleName).notes.map((n) => Note.get(n).chroma)
}

export function pitchClassName(midi: number): string {
  return PITCH_CLASS_NAMES[((midi % 12) + 12) % 12]
}

/** Best-guess chord symbol for a set of MIDI notes, via Tonal. */
export function detectChordName(midis: number[]): string | null {
  const names = [...new Set(midis.map(pitchClassName))]
  return Chord.detect(names)[0] ?? null
}

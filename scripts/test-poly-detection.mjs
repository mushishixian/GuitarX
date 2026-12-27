// Polyphonic arpeggio, chord strum, and curriculum regression tests:
//   node scripts/test-poly-detection.mjs
import { evaluateChordSpectrum } from '../src/audio/polyDetector.ts'
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import { evaluateSimpleRun } from '../src/beginner/evaluation.ts'
import { LESSONS, OPEN_CHORDS, OPEN_MIDI, build53231323Notes } from '../src/beginner/lessons.ts'

const SR = 48000
let passed = 0
let failed = 0

function check(name, cond, extra = '') {
  if (cond) {
    passed++
    console.log(`  PASS ${name}`)
  } else {
    failed++
    console.log(`  FAIL ${name} ${extra}`)
  }
}

const freqOf = (midi) => 440 * Math.pow(2, (midi - 69) / 12)

/** Realistic DI guitar pluck with 1.8s sustain so earlier strings ring into subsequent notes. */
function renderSustainedPluck(buf, startSec, midi, { level = 0.22, durSec = 1.8, h2Boost = 0.5 } = {}) {
  const f = freqOf(midi)
  const startIdx = Math.round(startSec * SR)
  const len = Math.round(durSec * SR)
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / SR
    const attack = Math.min(1, t / 0.002)
    const decay = Math.exp(-t * 1.4)
    const s =
      Math.sin(2 * Math.PI * f * t) +
      h2Boost * Math.sin(2 * Math.PI * f * 2 * t) +
      0.22 * Math.sin(2 * Math.PI * f * 3 * t) +
      0.08 * Math.sin(2 * Math.PI * f * 4 * t)
    buf[startIdx + i] += level * attack * decay * s * 0.6
  }
}

function renderChordStrum(midis, { durSec = 0.6, staggerSec = 0.008, level = 0.16 } = {}) {
  const buf = new Float32Array(Math.round(durSec * SR))
  midis.forEach((m, idx) => {
    renderSustainedPluck(buf, 0.02 + idx * staggerSec, m, { level, durSec: durSec - 0.02 })
  })
  return buf
}

function feedBuffer(tracker, buf, chunkSize = 256) {
  for (let pos = 0; pos < buf.length; pos += chunkSize) {
    const end = Math.min(buf.length, pos + chunkSize)
    tracker.processBlock(buf.subarray(pos, end), SR, end / SR)
  }
  tracker.flush(buf.length / SR)
}

console.log('== Polyphonic 532132 on C chord (C3, G3, C4, E4, G3, C4) with full ring ==')
{
  const seq = [48, 55, 60, 64, 55, 60]
  const events = []
  let idx = 0
  const tracker = new RealtimeGuitarTracker({
    noiseFloor: 0.008,
    polyphonicMode: true,
    onOnset: (e) => {
      events.push(e)
      if (idx < seq.length - 1) {
        idx++
        tracker.setExpectedMidi(seq[idx])
      }
    },
  })
  tracker.setExpectedMidi(seq[0])

  const buf = new Float32Array(Math.round(3.4 * SR))
  seq.forEach((midi, i) => {
    renderSustainedPluck(buf, 0.2 + i * 0.45, midi, { level: i === 0 ? 0.25 : 0.2, durSec: 2.0 })
  })
  feedBuffer(tracker, buf)

  check('detected all 6 overlapping arpeggio onsets', events.length === 6, `got ${events.length}`)
  if (events.length === 6) {
    check(
      'exact MIDI sequence [48,55,60,64,55,60] including C4 over ringing C3',
      events.every((e, i) => e.midi === seq[i]),
      `got [${events.map((e) => e.midi).join(',')}]`,
    )
  }
}

console.log('== Polyphonic 53231323 on G chord (G2, G3, B3, G3, G4, G3, B3, G3) ==')
{
  const seq = [43, 55, 59, 55, 67, 55, 59, 55]
  const events = []
  let idx = 0
  const tracker = new RealtimeGuitarTracker({
    noiseFloor: 0.008,
    polyphonicMode: true,
    onOnset: (e) => {
      events.push(e)
      if (idx < seq.length - 1) {
        idx++
        tracker.setExpectedMidi(seq[idx])
      }
    },
  })
  tracker.setExpectedMidi(seq[0])

  const buf = new Float32Array(Math.round(4.2 * SR))
  seq.forEach((midi, i) => {
    renderSustainedPluck(buf, 0.2 + i * 0.44, midi, { level: 0.2, durSec: 1.9 })
  })
  feedBuffer(tracker, buf)

  check('detected all 8 overlapping 53231323 onsets', events.length === 8, `got ${events.length}`)
  if (events.length === 8) {
    check(
      'exact MIDI sequence [43,55,59,55,67,55,59,55]',
      events.every((e, i) => e.midi === seq[i]),
      `got [${events.map((e) => e.midi).join(',')}]`,
    )
  }
}

console.log('== Wrong-note rejection during overlapping arpeggio ==')
{
  const played = [48, 55, 62] // C3 -> G3 -> D4 (wrong, expected C4=60)
  const expected = [48, 55, 60]
  const events = []
  let idx = 0
  const tracker = new RealtimeGuitarTracker({
    noiseFloor: 0.008,
    polyphonicMode: true,
    onOnset: (e) => {
      events.push(e)
      if (idx < expected.length - 1) {
        idx++
        tracker.setExpectedMidi(expected[idx])
      }
    },
  })
  tracker.setExpectedMidi(expected[0])

  const buf = new Float32Array(Math.round(2.0 * SR))
  played.forEach((midi, i) => {
    renderSustainedPluck(buf, 0.2 + i * 0.45, midi, { level: 0.22, durSec: 1.5 })
  })
  feedBuffer(tracker, buf)

  check(
    'wrong note D4 (62) detected instead of expected C4 (60)',
    events.length === 3 && events[2].midi === 62,
    `got [${events.map((e) => e.midi).join(',')}]`,
  )
}

console.log('== Chord strum & 2-chord switch discrimination ==')
{
  const chordMidis = (name) => {
    const c = OPEN_CHORDS.find((x) => x.name === name)
    return c.frets.flatMap((f, s) => (f === null ? [] : [OPEN_MIDI[s] + f]))
  }
  const byName = (name) => OPEN_CHORDS.find((x) => x.name === name)

  const emAudio = renderChordStrum(chordMidis('Em'))
  const amAudio = renderChordStrum(chordMidis('Am'))
  const cAudio = renderChordStrum(chordMidis('C'))
  const gAudio = renderChordStrum(chordMidis('G'))
  const dAudio = renderChordStrum(chordMidis('D'))

  check('Em passes Em and rejects Am', evaluateChordSpectrum(emAudio, SR, byName('Em'), OPEN_MIDI, { compareChord: byName('Am') }).passed)
  check('Em rejected when expecting Am', !evaluateChordSpectrum(emAudio, SR, byName('Am'), OPEN_MIDI, { compareChord: byName('Em') }).passed)
  check('Am passes Am and rejects C', evaluateChordSpectrum(amAudio, SR, byName('Am'), OPEN_MIDI, { compareChord: byName('C') }).passed)
  check('Am rejected when expecting C', !evaluateChordSpectrum(amAudio, SR, byName('C'), OPEN_MIDI, { compareChord: byName('Am') }).passed)
  check('C passes C and rejects Am', evaluateChordSpectrum(cAudio, SR, byName('C'), OPEN_MIDI, { compareChord: byName('Am') }).passed)
  check('C rejected when expecting G', !evaluateChordSpectrum(cAudio, SR, byName('G'), OPEN_MIDI, { compareChord: byName('C') }).passed)
  check('G passes G and rejects D', evaluateChordSpectrum(gAudio, SR, byName('G'), OPEN_MIDI, { compareChord: byName('D') }).passed)
  check('D passes D and rejects G', evaluateChordSpectrum(dAudio, SR, byName('D'), OPEN_MIDI, { compareChord: byName('G') }).passed)

  // D chord with accidental loud 6th string E2 (40)
  const dDirtyAudio = renderChordStrum([40, ...chordMidis('D')])
  const dDirtyVerdict = evaluateChordSpectrum(dDirtyAudio, SR, byName('D'), OPEN_MIDI)
  check('D chord with accidental 6th string E2 flags mutedBassHit', dDirtyVerdict.mutedBassHit, JSON.stringify(dDirtyVerdict))
}

console.log('== Curriculum fixes & simple run evaluator ==')
{
  const cChord = OPEN_CHORDS.find((c) => c.name === 'C')
  check('C chord frets fixed to [null,3,2,0,1,0]', JSON.stringify(cChord?.frets) === JSON.stringify([null, 3, 2, 0, 1, 0]))
  const l532132 = LESSONS.find((l) => l.id === 's3-arp-532132')
  const l53231323 = LESSONS.find((l) => l.id === 's3-arp-53231323')
  check('532132 beatsPerBar === 3', l532132?.beatsPerBar === 3)
  check('53231323 beatsPerBar === 4', l53231323?.beatsPerBar === 4)

  const arpNotes = build53231323Notes('C-G-Am-Em', true)
  const attempts = new Map()
  arpNotes.forEach((n, i) => {
    const isWeakBar = n.barIdx === 2
    attempts.set(i, {
      noteIdx: i,
      onsetTimeSec: i * 0.4,
      detectedMidi: isWeakBar ? null : n.midi,
      cents: 0,
      clarity: isWeakBar ? 0.4 : 0.94,
      peakDb: -12,
      sustainMs: 300,
      buzzRatio: 0,
      pitchOk: !isWeakBar,
      octaveFolded: false,
    })
  })
  const summary = evaluateSimpleRun(arpNotes, attempts, { bpm: 75, mode: 'follow' })
  check('evaluateSimpleRun flags bar 2 as weakBar', summary.accuracy.weakBars.includes(2), JSON.stringify(summary.accuracy.weakBars))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

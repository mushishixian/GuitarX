// Detection-pipeline tests for the Beginner page, runnable outside a browser:
//   npm test
// Synthesizes plucked tones (fundamental + decaying harmonics), runs the real
// detectPitch + votePitch pipeline the page uses, and asserts the judged
// pitch. Also unit-tests votePitch / closestCents / chooseDetectedPosition.
import { adaptiveWindowSize, detectPitch } from '../src/audio/pitch.ts'
import {
  alignBarEvents,
  chooseDetectedPosition,
  closestCents,
  evaluateStrum,
  pitchClass,
  pitchClassesFromSpectrum,
  votePitch,
} from '../src/audio/noteTracking.ts'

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

/** Guitar-ish pluck: harmonic stack with exponential decay and a short attack ramp. */
function pluck(midi, { level = 0.15, seconds = 0.9, sr = SR } = {}) {
  const f = freqOf(midi)
  const n = Math.round(seconds * sr)
  const out = new Float32Array(n)
  const harmonics = [
    [1, 1],
    [2, 0.55],
    [3, 0.28],
    [4, 0.12],
    [5, 0.05],
  ]
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const attack = Math.min(1, t / 0.005)
    const decay = Math.exp(-t * 3.5)
    let s = 0
    for (const [h, g] of harmonics) s += g * Math.sin(2 * Math.PI * f * h * t)
    out[i] = level * attack * decay * s * 0.7
  }
  return out
}

function mix(tracks) {
  const len = Math.max(...tracks.map((t) => t.length))
  const out = new Float32Array(len)
  tracks.forEach((t) => {
    for (let i = 0; i < t.length; i++) out[i] += t[i]
  })
  return out
}

/** Mirror of the page's onset judging: sample frames after the attack, vote, finalize. */
function judgeBuffer(buffer, expectedMidi, { minClarity = 0.72 } = {}) {
  const frames = []
  let lastFreq = 0
  for (let atMs = 110; atMs <= 650; atMs += 50) {
    const end = Math.round((atMs / 1000) * SR)
    const ws = Math.min(buffer.length, adaptiveWindowSize(SR, lastFreq || freqOf(expectedMidi)))
    if (end < ws) continue
    const detected = detectPitch(buffer.subarray(end - ws, end), SR, minClarity)
    if (detected) {
      frames.push({ midi: detected.midi, frequency: detected.frequency })
      lastFreq = detected.frequency
    }
    const vote = votePitch(frames)
    if (vote && (vote.count >= 3 || atMs > 420)) return { ...vote, frames }
  }
  const vote = votePitch(frames)
  return vote ? { ...vote, frames } : null
}

console.log('== single-note judging (pitchy + vote, as in Beginner) ==')
for (const midi of [40, 45, 50, 55, 59, 64, 67, 52]) {
  for (const level of [0.03, 0.1, 0.3]) {
    const r = judgeBuffer(pluck(midi, { level }), midi)
    check(
      `midi ${midi} @level ${level}`,
      r !== null && r.midi === midi,
      r ? `(got ${r.midi} count=${r.count}/${r.total})` : '(no vote)',
    )
  }
}

console.log('== follow-sequence: m0-l1 open strings up and down ==')
{
  const seq = [40, 45, 50, 55, 59, 64, 59, 55, 50, 45]
  let ok = 0
  for (const midi of seq) {
    const r = judgeBuffer(pluck(midi, { level: 0.08 }), midi)
    if (r && r.midi === midi) ok++
    else console.log(`   seq miss: expected ${midi}, got ${r ? r.midi : 'none'}`)
  }
  check(`sequence ${ok}/${seq.length} judged correctly`, ok === seq.length)
}

console.log('== strum (polyphonic chord): monophonic pitch fails, spectrum pcs used ==')
{
  // DFT magnitudes (Hann window) in analyser layout: 8192 FFT, dB per bin.
  const spectrumDb = (buffer, atMs) => {
    const N = 8192
    const binHz = SR / N
    const start = Math.round((atMs / 1000) * SR)
    const db = new Float32Array(N / 2).fill(-120)
    for (let bin = 1; bin < N / 2; bin++) {
      const f = bin * binHz
      if (f < 40 || f > 1400) continue
      let re = 0
      let im = 0
      for (let i = 0; i < N; i++) {
        const idx = Math.min(start + i, buffer.length - 1)
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))
        const x = buffer[idx] * w
        const ph = (2 * Math.PI * bin * i) / N
        re += x * Math.cos(ph)
        im -= x * Math.sin(ph)
      }
      const mag = Math.sqrt(re * re + im * im) / (N / 4)
      db[bin] = Math.max(-120, 20 * Math.log10(Math.max(mag, 1e-6)))
    }
    return { db, binHz }
  }
  const cases = [
    ['Em', [40, 47, 52, 55, 59, 64]],
    ['Am', [45, 52, 57, 60, 64]],
    ['C', [48, 52, 55, 60, 64]],
    ['G', [43, 47, 50, 55, 59, 67]],
  ]
  for (const [name, midis] of cases) {
    const buf = mix(midis.map((m) => pluck(m, { level: 0.06 })))
    const { db, binHz } = spectrumDb(buf, 200)
    const pcs = pitchClassesFromSpectrum(db, binHz)
    const want = new Set(midis.map(pitchClass))
    const missing = [...want].filter((pc) => !pcs.includes(pc))
    check(`${name} strum spectrum contains all chord pcs`, missing.length === 0,
      `(got [${pcs.join(',')}] missing [${missing.join(',')}])`)
  }
  // Wrong chord must not fully match: Em spectrum should lack C major's F-free... use Am(C E A) vs Em: C pc=0 not in Em.
  const emBuf = mix([40, 47, 52, 55, 59, 64].map((m) => pluck(m, { level: 0.06 })))
  const { db, binHz } = spectrumDb(emBuf, 200)
  const emPcs = pitchClassesFromSpectrum(db, binHz)
  check('Em spectrum does not contain C pitch class (wrong-chord rejection usable)',
    !emPcs.includes(0), `(got [${emPcs.join(',')}])`)
}

console.log('== robustness: pluck + noise, and wrong-note rejection ==')
{
  // Deterministic pseudo-noise (LCG) at ~ -14 dB relative to the pluck.
  let seed = 123456789
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648 - 0.5
  }
  for (const midi of [40, 55, 64]) {
    const buf = pluck(midi, { level: 0.12 })
    for (let i = 0; i < buf.length; i++) buf[i] += rand() * 0.05
    const r = judgeBuffer(buf, midi)
    const cents = r ? closestCents(r.frequency, [freqOf(midi)]) : null
    check(`midi ${midi} + noise judged as itself within ±35 cents`,
      r !== null && cents !== null && Math.abs(cents) <= 35,
      r ? `(got ${r.midi} cents=${cents})` : '(no vote)')
  }
  // Playing the wrong note must not pass as the expected one.
  const wrong = judgeBuffer(pluck(50, { level: 0.12 }), 40)
  const wrongCents = wrong ? closestCents(wrong.frequency, [freqOf(40)]) : null
  check('wrong note (D3 vs expected E2) is not within ±35 cents',
    wrongCents !== null && Math.abs(wrongCents) > 35, `(cents=${wrongCents})`)
}

console.log('== votePitch unit ==')
check('majority wins over octave errors',
  votePitch([
    { midi: 64, frequency: 329 }, { midi: 52, frequency: 164 }, { midi: 64, frequency: 331 },
    { midi: 64, frequency: 330 }, { midi: 52, frequency: 165 },
  ])?.midi === 64)
check('median frequency of winners',
  votePitch([
    { midi: 64, frequency: 329 }, { midi: 64, frequency: 335 }, { midi: 64, frequency: 331 },
  ])?.frequency === 331)
check('tie resolves to earliest midi',
  votePitch([{ midi: 50, frequency: 146 }, { midi: 52, frequency: 164 }])?.midi === 50)
check('empty -> null', votePitch([]) === null)

console.log('== closestCents unit ==')
check('exact', Math.abs(closestCents(329.63, [freqOf(64)]) ?? 999) <= 1)
check('octave-up detector error folds via /2',
  Math.abs(closestCents(freqOf(76), [freqOf(64)]) ?? 999) <= 1)
check('wrong note is far',
  Math.abs(closestCents(freqOf(60), [freqOf(64)]) ?? 0) > 35)

console.log('== chooseDetectedPosition unit (the “shows string 6” bug) ==')
const OPEN = [40, 45, 50, 55, 59, 64]
const pos = (midi, exp) => chooseDetectedPosition(midi, OPEN, exp)
check('E2-detected while expecting 1-string E4 -> 1 string fret 0 (not 6th)',
  pos(40, { stringIdx: 5, fret: 0 })?.stringIdx === 5 && pos(40, { stringIdx: 5, fret: 0 })?.fret === 0,
  JSON.stringify(pos(40, { stringIdx: 5, fret: 0 })))
check('E3-detected while expecting 1-string E4 -> 1 string fret 0',
  pos(52, { stringIdx: 5, fret: 0 })?.stringIdx === 5)
check('exact match stays on expected string (3rd string G)',
  pos(55, { stringIdx: 3, fret: 0 })?.stringIdx === 3)
check('exact match stays on expected string (2nd string B)',
  pos(59, { stringIdx: 4, fret: 0 })?.stringIdx === 4)
check('5th string A open', pos(45, { stringIdx: 1, fret: 0 })?.stringIdx === 1)
check('no expected: E2 -> 6th string open (shift 0 preferred)',
  pos(40, null)?.stringIdx === 0 && pos(40, null)?.fret === 0 && pos(40, null)?.shift === 0)
check('far out of range -> null', pos(10, null) === null)
check('midi 90 while expecting 1-string -> octave-corrected onto 1 string',
  pos(90, { stringIdx: 5, fret: 0 })?.stringIdx === 5)

console.log('== evaluateStrum (Basic Pitch events -> verdict) ==')
{
  const emGroup = [40, 47, 52, 55, 59, 64].map((midi, i) => ({ midi, stringIdx: i }))
  const ev = (midis, amp = 0.8) => midis.map((pitchMidi) => ({ pitchMidi, amplitude: amp }))
  const full = evaluateStrum(ev([40, 47, 52, 55, 59, 64]), emGroup)
  check('full strum correct', full.correct && full.covered === 6, JSON.stringify(full))
  const partial = evaluateStrum(ev([40, 47, 52, 55, 64]), emGroup)
  check('5/6 strings (>=70%) correct with missing named', partial.correct && partial.covered === 5 && partial.missingLabels.join(',') === '2弦', JSON.stringify(partial))
  const fourOfSix = evaluateStrum(ev([40, 52, 55, 64]), emGroup)
  check('4/6 strings (66%) rejected', !fourOfSix.correct && fourOfSix.missingLabels.join(',') === '5弦,2弦')
  const sparse = evaluateStrum(ev([40, 52]), emGroup)
  check('2/6 strings rejected', !sparse.correct && sparse.covered === 2)
  const wrongChord = evaluateStrum(ev([48, 52, 55, 60, 64]), emGroup)
  check('C-major strum against Em rejected (extra pcs)', !wrongChord.correct && wrongChord.extraPcs.includes(0), JSON.stringify(wrongChord))
  const quiet = evaluateStrum(ev([40, 47, 52, 55, 59, 64], 0.1), emGroup)
  check('below-threshold events treated as nothing heard', !quiet.correct && quiet.rootMidi === null)
  const none = evaluateStrum([], emGroup)
  check('no events -> message asks for a full strum', !none.correct && none.message.includes('没有识别到扫弦'))
}

console.log('== alignBarEvents (segment -> expected sequence) ==')
{
  const ev = (pitchMidi, startSec, amplitude = 0.8) => ({ pitchMidi, startSec, amplitude })
  const exp = (midis) => midis.map((midi, i) => ({ midi, beatSec: i * 0.5 }))
  const r1 = alignBarEvents([ev(40, 0.05), ev(45, 0.55), ev(50, 1.05)], exp([40, 45, 50]))
  check('in-order full match', r1.matched.join(',') === 'true,true,true' && r1.extraEvents.length === 0, JSON.stringify(r1))
  check('timing offsets near expected beats', Math.abs(r1.timingOffsetsMs[1] - 50) <= 1, JSON.stringify(r1.timingOffsetsMs))
  const r2 = alignBarEvents([ev(40, 0.05), ev(50, 1.05)], exp([40, 45, 50]))
  check('missed middle note flagged, later note still matched by order', r2.matched.join(',') === 'true,false,true', JSON.stringify(r2.matched))
  const r3 = alignBarEvents([ev(40, 0.02), ev(38, 0.2), ev(45, 0.55)], exp([40, 45]))
  check('extra wrong event reported', r3.matched.join(',') === 'true,true' && r3.extraEvents.length === 1 && r3.extraEvents[0].pitchMidi === 38, JSON.stringify(r3))
  const r4 = alignBarEvents([ev(52, 0.05)], exp([40]))
  check('octave-fold event matches expected', r4.matched[0] === true)
  const r5 = alignBarEvents([ev(47, 0.05)], exp([40]), { acceptPcs: new Set([11]) })
  check('pitch-class accept matches chord tone in another octave', r5.matched[0] === true)
  const r6 = alignBarEvents([ev(45, 0.05, 0.1)], exp([45]))
  check('weak events ignored', r6.matched[0] === false && r6.firstDetectedMidi === null)
  const r7 = alignBarEvents([], exp([40, 45]))
  check('no events -> all missed', r7.matched.join(',') === 'false,false')
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

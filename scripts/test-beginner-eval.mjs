// Real-time tracker & Spider Walk / 532132 evaluator tests:
//   node scripts/test-beginner-eval.mjs
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import { build532132Notes, buildSpiderNotes } from '../src/beginner/lessons.ts'
import { evaluateExercise } from '../src/beginner/evaluation.ts'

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

/** Clean DI guitar pluck: optional boosted 2nd harmonic to mimic pickup low-string tone. */
function renderPluck(buf, startSec, midi, { level = 0.25, durSec = 0.8, h2Boost = 0.55 } = {}) {
  const f = freqOf(midi)
  const startIdx = Math.round(startSec * SR)
  const len = Math.round(durSec * SR)
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / SR
    const attack = Math.min(1, t / 0.0025)
    const decay = Math.exp(-t * 2.8)
    const s =
      Math.sin(2 * Math.PI * f * t) +
      h2Boost * Math.sin(2 * Math.PI * f * 2 * t) +
      0.22 * Math.sin(2 * Math.PI * f * 3 * t) +
      0.08 * Math.sin(2 * Math.PI * f * 4 * t)
    buf[startIdx + i] += level * attack * decay * s * 0.65
  }
}

function feedBuffer(tracker, buf, chunkSize = 256) {
  for (let pos = 0; pos < buf.length; pos += chunkSize) {
    const end = Math.min(buf.length, pos + chunkSize)
    const chunk = buf.subarray(pos, end)
    tracker.processBlock(chunk, SR, end / SR)
  }
  tracker.flush(buf.length / SR)
}

console.log('== RealtimeGuitarTracker: DI plucks & low-latency onset ==')
{
  const events = []
  const ends = []
  const tracker = new RealtimeGuitarTracker({
    noiseFloor: 0.008,
    onOnset: (e) => events.push(e),
    onFinalize: (e) => ends.push(e),
  })
  // Low E2 (40) -> A2 (45) -> E4 (64) -> repeated E4 (64) while previous still sustains!
  const buf = new Float32Array(Math.round(3.0 * SR))
  renderPluck(buf, 0.2, 40, { level: 0.25, h2Boost: 1.25 }) // strong 2nd harmonic!
  renderPluck(buf, 0.8, 45, { level: 0.22 })
  renderPluck(buf, 1.4, 64, { level: 0.20, durSec: 1.2 })
  renderPluck(buf, 1.85, 64, { level: 0.24, durSec: 0.8 }) // same-note re-pluck over sustain

  tracker.setExpectedMidi(40)
  // Step dynamically to mimic real cursor advance
  const seq = [40, 45, 64, 64]
  let idx = 0
  tracker.setCallbacks({
    onOnset: (e) => {
      events.push(e)
      if (idx < seq.length - 1) {
        idx++
        tracker.setExpectedMidi(seq[idx])
      }
    },
    onFinalize: (e) => ends.push(e),
  })
  feedBuffer(tracker, buf)

  check('detected all 4 onsets (including same-note re-pluck over sustain)', events.length === 4, `got ${events.length}: ${JSON.stringify(events.map((e) => e.midi))}`)
  if (events.length === 4) {
    check('E2 with strong 2nd harmonic recognized accurately as MIDI 40', events[0].midi === 40, `got ${events[0].midi} folded=${events[0].octaveFolded}`)
    check('A2 recognized as MIDI 45', events[1].midi === 45, `got ${events[1].midi}`)
    check('E4 recognized as MIDI 64', events[2].midi === 64, `got ${events[2].midi}`)
    check('repeated E4 re-triggered as MIDI 64', events[3].midi === 64, `got ${events[3].midi}`)
    check('detection latency fast (< 130ms on all notes)', events.every((e) => e.detectLatencyMs < 130), `latencies=${events.map((e) => e.detectLatencyMs).join(',')}`)
    check('onset timing accurate (within ±20ms)', Math.abs(events[0].onsetTimeSec - 0.2) < 0.02 && Math.abs(events[1].onsetTimeSec - 0.8) < 0.02)
  }
  check('finalize events emitted with positive sustainMs', ends.length === 4 && ends.every((e) => e.sustainMs > 150), `sustain=${ends.map((e) => e.sustainMs).join(',')}`)
}

console.log('== RealtimeGuitarTracker: reset() keeps ringing tail (no phantom onset) ==')
{
  const events = []
  const tracker = new RealtimeGuitarTracker({
    noiseFloor: 0.008,
    onOnset: (e) => events.push(e),
  })
  tracker.setExpectedMidi(55)
  const buf = new Float32Array(Math.round(2.2 * SR))
  renderPluck(buf, 0.1, 55, { level: 0.25, durSec: 0.9 })
  renderPluck(buf, 1.4, 55, { level: 0.25, durSec: 0.6 })

  const cut = Math.round(0.35 * SR)
  for (let pos = 0; pos < cut; pos += 256) {
    const end = Math.min(cut, pos + 256)
    tracker.processBlock(buf.subarray(pos, end), SR, end / SR)
  }
  const beforeReset = events.length
  events.length = 0
  tracker.reset()
  for (let pos = cut; pos < buf.length; pos += 256) {
    const end = Math.min(buf.length, pos + 256)
    tracker.processBlock(buf.subarray(pos, end), SR, end / SR)
  }
  tracker.flush(buf.length / SR)

  check('original pluck detected before reset', beforeReset === 1, `got ${beforeReset}`)
  check('reset() does not re-trigger the still-ringing note', events.length === 1, `got ${events.length}: ${JSON.stringify(events.map((e) => e.onsetTimeSec))}`)
  if (events.length === 1) {
    check('the only post-reset onset is the real next pluck', Math.abs(events[0].onsetTimeSec - 1.4) < 0.03 && events[0].midi === 55, `t=${events[0].onsetTimeSec} midi=${events[0].midi}`)
  }
}

console.log('== Spider Walk evaluator: tight vs weak pinky + crossing hesitation ==')
{
  const notes = buildSpiderNotes('1234-up', 5, 'quarter')
  const secPerBeat = 60 / 80
  const goodMap = new Map()
  notes.forEach((n, i) => {
    goodMap.set(i, {
      noteIdx: i,
      onsetTimeSec: i * secPerBeat + ((i % 3) - 1) * 0.005,
      detectedMidi: n.midi,
      cents: (i % 3) - 1,
      clarity: 0.96,
      peakDb: -12 + ((i % 2) ? 0.4 : -0.4),
      sustainMs: Math.round(secPerBeat * 880),
      buzzRatio: 0,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const goodReport = evaluateExercise('spider', notes, goodMap, { bpm: 80, mode: 'speed', gridStartSec: 0 })
  check('tight spider walk scores >= 90 (A/S)', goodReport.overallScore >= 90 && (goodReport.grade === 'S' || goodReport.grade === 'A'), `score=${goodReport.overallScore} grade=${goodReport.grade}`)

  const flawedMap = new Map()
  let t = 0
  notes.forEach((n, i) => {
    const isCross = i > 0 && n.stringIdx !== notes[i - 1].stringIdx
    const isPinky = n.leftFinger === 4
    if (i > 0) t += secPerBeat + (isCross ? 0.14 : 0) + (isPinky ? 0.045 : 0)
    flawedMap.set(i, {
      noteIdx: i,
      onsetTimeSec: t,
      detectedMidi: n.midi,
      cents: isPinky ? 14 : 2,
      clarity: isPinky ? 0.78 : 0.94,
      peakDb: isPinky ? -18.5 : -12,
      sustainMs: Math.round(secPerBeat * 400),
      buzzRatio: 0,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const flawedReport = evaluateExercise('spider', notes, flawedMap, { bpm: 80, mode: 'follow' })
  check('flawed spider walk scores significantly lower', flawedReport.overallScore < goodReport.overallScore - 15, `flawed=${flawedReport.overallScore} vs good=${goodReport.overallScore}`)
  check('detects weakest finger is 4指', flawedReport.metrics.kind === 'spider' && flawedReport.metrics.weakestFinger === '4指', JSON.stringify(flawedReport.metrics))
  check('detects large cross-string penalty', flawedReport.metrics.kind === 'spider' && (flawedReport.metrics.crossStringPenaltyMs ?? 0) > 80, JSON.stringify(flawedReport.metrics))
  check('produces targeted Chinese coaching tips', flawedReport.coaching.some((c) => c.includes('跨弦')) && flawedReport.coaching.some((c) => c.includes('4指')), JSON.stringify(flawedReport.coaching))
}

console.log('== 532132 evaluator: balanced vs weak ring finger + slow chord change ==')
{
  const notes = build532132Notes('C-G-Am-Em', true)
  const stepSec = 0.5 * (60 / 66)
  const goodMap = new Map()
  notes.forEach((n, i) => {
    goodMap.set(i, {
      noteIdx: i,
      onsetTimeSec: i * stepSec + ((i % 2) ? 0.004 : -0.004),
      detectedMidi: n.midi,
      cents: 2,
      clarity: 0.95,
      peakDb: n.voice === 'bass' ? -10 : -12,
      sustainMs: Math.round(stepSec * 900),
      buzzRatio: 0,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const goodReport = evaluateExercise('f532132', notes, goodMap, { bpm: 66, mode: 'speed', gridStartSec: 0 })
  check('balanced 532132 scores >= 90', goodReport.overallScore >= 90, `score=${goodReport.overallScore} dims=${JSON.stringify(goodReport.dimensions)}`)

  const badMap = new Map()
  let t = 0
  notes.forEach((n, i) => {
    const isChange = i > 0 && n.barIdx !== notes[i - 1].barIdx
    const isA = n.finger === 'a'
    if (i > 0) t += stepSec + (isChange ? 0.16 : 0)
    badMap.set(i, {
      noteIdx: i,
      onsetTimeSec: t,
      detectedMidi: n.midi,
      cents: 3,
      clarity: isA ? 0.77 : 0.93,
      peakDb: n.voice === 'bass' ? -15 : isA ? -19 : -11.5,
      sustainMs: Math.round(stepSec * 650),
      buzzRatio: 0,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const badReport = evaluateExercise('f532132', notes, badMap, { bpm: 66, mode: 'follow' })
  check('unbalanced 532132 scores lower than balanced', badReport.overallScore < goodReport.overallScore - 15, `bad=${badReport.overallScore}`)
  check('detects chord-change penalty', badReport.metrics.kind === 'f532132' && (badReport.metrics.chordChangePenaltyMs ?? 0) > 100, JSON.stringify(badReport.metrics))
  check('detects wide i/m/a spread', badReport.metrics.kind === 'f532132' && (badReport.metrics.imaSpreadDb ?? 0) > 5, JSON.stringify(badReport.metrics))
  check('produces coaching on chord change and weak treble finger', badReport.coaching.some((c) => c.includes('换和弦')) && badReport.coaching.some((c) => c.includes('无名')), JSON.stringify(badReport.coaching))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

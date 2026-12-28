// Standalone Spider Walk diagnostics, noise detection (buzz & bleed),
// custom string drills, and daily check-in tests:
//   node scripts/test-spider-eval.mjs
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import { buildSpiderNotes } from '../src/beginner/lessons.ts'
import { evaluateExercise } from '../src/beginner/evaluation.ts'
import {
  buildSpiderRecommendations,
  computeDailyStats,
  reportToRunRecord,
  summarizeCumulativeWeakZones,
  todayDateKey,
} from '../src/spider/diagnostics.ts'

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

function renderCleanPluck(buf, startSec, midi, { level = 0.25, durSec = 0.7 } = {}) {
  const f = freqOf(midi)
  const startIdx = Math.round(startSec * SR)
  const len = Math.round(durSec * SR)
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / SR
    const attack = Math.min(1, t / 0.003)
    const decay = Math.exp(-t * 2.6)
    const s =
      Math.sin(2 * Math.PI * f * t) +
      0.35 * Math.sin(2 * Math.PI * f * 2 * t) +
      0.12 * Math.sin(2 * Math.PI * f * 3 * t)
    buf[startIdx + i] += level * attack * decay * s * 0.7
  }
}

function renderBuzzyPluck(buf, startSec, midi, { level = 0.25, durSec = 0.7, buzzAmp = 0.45 } = {}) {
  renderCleanPluck(buf, startSec, midi, { level, durSec })
  const startIdx = Math.round(startSec * SR)
  const len = Math.round(durSec * SR)
  // Deterministic pseudo-noise + high-frequency metallic rattle to simulate fret buzz.
  let seed = 1337
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / SR
    if (t < 0.03) continue
    seed = (seed * 1664525 + 1013904223) >>> 0
    const white = (seed / 0xffffffff) * 2 - 1
    const env = Math.exp(-t * 2.0) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 110 * t))
    buf[startIdx + i] += level * buzzAmp * env * white * 0.55
  }
}

function runTracker(buf, expectedMidi) {
  const ends = []
  const tracker = new RealtimeGuitarTracker({
    noiseFloor: 0.008,
    onFinalize: (e) => ends.push(e),
  })
  tracker.setExpectedMidi(expectedMidi)
  for (let pos = 0; pos < buf.length; pos += 256) {
    const end = Math.min(buf.length, pos + 256)
    tracker.processBlock(buf.subarray(pos, end), SR, end / SR)
  }
  tracker.flush(buf.length / SR)
  return ends
}

console.log('== RealtimeGuitarTracker: fret buzz vs clean pluck ==')
{
  const cleanBuf = new Float32Array(Math.round(1.0 * SR))
  renderCleanPluck(cleanBuf, 0.1, 50) // D3
  const cleanEnds = runTracker(cleanBuf, 50)
  check('clean D3 has low buzzRatio', cleanEnds.length === 1 && cleanEnds[0].buzzRatio < 0.15, JSON.stringify(cleanEnds))

  const buzzBuf = new Float32Array(Math.round(1.0 * SR))
  renderBuzzyPluck(buzzBuf, 0.1, 50, { buzzAmp: 0.55 })
  const buzzEnds = runTracker(buzzBuf, 50)
  check('buzzy D3 has high buzzRatio >= 0.25', buzzEnds.length === 1 && buzzEnds[0].buzzRatio >= 0.25, JSON.stringify(buzzEnds))
}

console.log('== RealtimeGuitarTracker: unmuted 6th-string E2 bleed ==')
{
  // Clean single D3 (MIDI 50) should have no bleed.
  const cleanBuf = new Float32Array(Math.round(1.0 * SR))
  renderCleanPluck(cleanBuf, 0.1, 50)
  const cleanEnds = runTracker(cleanBuf, 50)
  check('clean D3 has no string bleed', cleanEnds.length === 1 && cleanEnds[0].bleedRatio < 0.3 && cleanEnds[0].bleedMidi === null, JSON.stringify(cleanEnds))

  // D3 (MIDI 50) with ringing low E2 (MIDI 40) open string bleed.
  const bleedBuf = new Float32Array(Math.round(1.0 * SR))
  renderCleanPluck(bleedBuf, 0.1, 50, { level: 0.24 })
  renderCleanPluck(bleedBuf, 0.02, 40, { level: 0.14, durSec: 0.9 })
  const bleedEnds = runTracker(bleedBuf, 50)
  const d3End = bleedEnds.find((e) => e.onsetTimeSec >= 0.08)
  check('detects unmuted 6th string E2 (40) bleed', Boolean(d3End) && d3End.bleedRatio >= 0.3 && d3End.bleedMidi === 40, JSON.stringify(bleedEnds))
}

console.log('== buildSpiderNotes: new patterns & custom string subsets ==')
{
  const p1 = buildSpiderNotes('1243-ring-pinky', 5, 'quarter')
  check('1243-ring-pinky has 24 notes and order [1,2,4,3]', p1.length === 24 && p1.slice(0, 4).map((n) => n.leftFinger).join(',') === '1,2,4,3')

  const p2 = buildSpiderNotes('2341-offset', 5, 'quarter')
  check('2341-offset has 24 notes and order [2,3,4,1]', p2.length === 24 && p2.slice(0, 4).map((n) => n.leftFinger).join(',') === '2,3,4,1')

  const subset = buildSpiderNotes('1234-up', 5, 'quarter', [0, 2])
  check('customStrings [0,2] produces 8 notes on 6弦 & 4弦', subset.length === 8 && subset.every((n) => n.stringIdx === 0 || n.stringIdx === 2))

  const roundSub = buildSpiderNotes('1234-round', 5, 'quarter', [1, 2])
  check('1234-round custom [1,2] has 12 notes (1->2->1 descending)', roundSub.length === 12 && roundSub.slice(8, 12).map((n) => n.leftFinger).join(',') === '4,3,2,1')
}

console.log('== evaluateExercise: cleanliness dimension, noise flags, stringStats & crossingStats ==')
{
  const notes = buildSpiderNotes('1234-up', 5, 'quarter')
  const secPerBeat = 60 / 72
  const attempts = new Map()
  let t = 0
  notes.forEach((n, i) => {
    const isCross4to3 = i > 0 && notes[i - 1].stringIdx === 2 && n.stringIdx === 3
    if (i > 0) t += secPerBeat + (isCross4to3 ? 0.14 : 0)
    const isBuzz = n.stringIdx === 0 && n.leftFinger === 4
    const isBleed = n.stringIdx === 1 && n.leftFinger === 2
    attempts.set(i, {
      noteIdx: i,
      onsetTimeSec: t,
      detectedMidi: n.midi,
      cents: 2,
      clarity: isBuzz ? 0.78 : 0.95,
      peakDb: n.leftFinger === 4 ? -16.5 : -12,
      sustainMs: Math.round(secPerBeat * 820),
      buzzRatio: isBuzz ? 0.45 : 0.02,
      bleedRatio: isBleed ? 0.52 : 0.05,
      bleedMidi: isBleed ? 40 : null,
      minBodyClarity: isBuzz ? 0.68 : 0.92,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const report = evaluateExercise('spider', notes, attempts, { bpm: 72, mode: 'follow' })
  check('spider report includes cleanliness dimension', report.dimensions.some((d) => d.key === 'cleanliness'))
  check('dimension weights sum to 1.0', Math.abs(report.dimensions.reduce((a, d) => a + d.weight, 0) - 1) < 0.001)
  check('counts 1 buzz and 1 bleed accurately', report.metrics.kind === 'spider' && report.metrics.buzzCount === 1 && report.metrics.bleedCount === 1, JSON.stringify({ buzz: report.metrics.buzzCount, bleed: report.metrics.bleedCount }))
  check('flags worst crossing 4弦→3弦', report.metrics.kind === 'spider' && report.metrics.worstCrossing?.label === '4弦→3弦' && report.metrics.worstCrossing.penaltyMs > 80, JSON.stringify(report.metrics.worstCrossing))
  check('stringStats covers all 6 strings', report.metrics.kind === 'spider' && report.metrics.stringStats.length === 6)
  check('coaching mentions 打品, 串弦, and 4弦→3弦', report.coaching.some((c) => c.includes('打品')) && report.coaching.some((c) => c.includes('串弦')) && report.coaching.some((c) => c.includes('4弦→3弦')), JSON.stringify(report.coaching))

  const recs = buildSpiderRecommendations(report, { pattern: '1234-up', startFret: 5, bpm: 72 })
  check('buildSpiderRecommendations produces actionable buzz/bleed/crossing/finger drills', recs.length >= 3 && recs.some((r) => r.category === 'buzz') && recs.some((r) => r.category === 'bleed') && recs.some((r) => r.category === 'crossing'), JSON.stringify(recs.map((r) => r.category)))

  const now = new Date(2026, 11, 28, 19, 30, 0).getTime()
  const yest = new Date(2026, 11, 27, 19, 30, 0).getTime()
  const recToday = reportToRunRecord({ ...report, evaluatedAt: now }, { pattern: '1234-up', startFret: 5, subdivision: 'quarter', stringScope: 'all' })
  const recYest = { ...recToday, id: 'sp_yest', evaluatedAt: yest, dateKey: todayDateKey(yest), score: 86, cleanNoteRate: 0.92, bpm: 80 }
  const stats = computeDailyStats([recYest, recToday], 3, now)
  check('computeDailyStats tracks todayRuns=1, streakDays=2, bestCleanBpm=80', stats.todayRuns === 1 && stats.streakDays === 2 && stats.bestCleanBpm === 80 && stats.last14Days.length === 14, JSON.stringify({ todayRuns: stats.todayRuns, streakDays: stats.streakDays, bestCleanBpm: stats.bestCleanBpm }))

  const cum = summarizeCumulativeWeakZones([recYest, recToday], 10)
  check('summarizeCumulativeWeakZones aggregates weak strings and totalBuzz/totalBleed', cum.runCount === 2 && cum.totalBuzz === 2 && cum.totalBleed === 2 && cum.topWeakStrings.length > 0, JSON.stringify(cum))
}

console.log('== buildSpiderNotes: fullNeck 全品 1–12 ==')
{
  const up = buildSpiderNotes('1234-up', 1, 'quarter', undefined, { fullNeck: true })
  check('1234-up fullNeck has 72 notes', up.length === 72, `len=${up.length}`)
  const upCovers = [0, 1, 2, 3, 4, 5].every((s) => {
    const frets = up.filter((n) => n.stringIdx === s).map((n) => n.fret)
    return frets.length === 12 && new Set(frets).size === 12 && Math.min(...frets) === 1 && Math.max(...frets) === 12
  })
  check('1234-up fullNeck covers 6 strings x 1-12 unique frets', upCovers)
  const upBars = [...new Set(up.map((n) => n.barIdx))]
  check('1234-up fullNeck barIdx continuous 0..17', upBars.length === 18 && upBars.every((b, i) => b === i), JSON.stringify(upBars))
  check('1234-up fullNeck beat strictly increasing', up.every((n, i) => i === 0 || n.beat > up[i - 1].beat))
  check(
    '1234-up fullNeck positions 1-4 -> 5-8 -> 9-12',
    up.slice(0, 4).map((n) => n.fret).join(',') === '1,2,3,4' &&
      up.slice(24, 28).map((n) => n.fret).join(',') === '5,6,7,8' &&
      up.slice(48, 52).map((n) => n.fret).join(',') === '9,10,11,12',
    JSON.stringify([up.slice(0, 4).map((n) => n.fret), up.slice(24, 28).map((n) => n.fret), up.slice(48, 52).map((n) => n.fret)]),
  )

  const down = buildSpiderNotes('4321-down', 1, 'quarter', undefined, { fullNeck: true })
  check('4321-down fullNeck has 72 notes decreasing positions 9-12 -> 5-8 -> 1-4', down.length === 72 &&
    down.slice(0, 4).map((n) => n.fret).join(',') === '12,11,10,9' &&
    down.slice(24, 28).map((n) => n.fret).join(',') === '8,7,6,5' &&
    down.slice(48, 52).map((n) => n.fret).join(',') === '4,3,2,1',
    JSON.stringify([down.slice(0, 4).map((n) => n.fret), down.slice(24, 28).map((n) => n.fret), down.slice(48, 52).map((n) => n.fret)]))

  const round = buildSpiderNotes('1234-round', 1, 'quarter', undefined, { fullNeck: true })
  const roundCovers = [0, 1, 2, 3, 4, 5].every((s) => {
    const frets = round.filter((n) => n.stringIdx === s).map((n) => n.fret)
    return new Set(frets).size === 12 && Math.min(...frets) === 1 && Math.max(...frets) === 12
  })
  check('1234-round fullNeck snake covers 1-12', round.length === 72 && roundCovers &&
    round.slice(0, 4).map((n) => n.fret).join(',') === '1,2,3,4' &&
    round.slice(24, 28).map((n) => n.fret).join(',') === '8,7,6,5' &&
    round.slice(48, 52).map((n) => n.fret).join(',') === '9,10,11,12',
    JSON.stringify([round.slice(0, 4).map((n) => n.fret), round.slice(24, 28).map((n) => n.fret), round.slice(48, 52).map((n) => n.fret)]))

  const single = buildSpiderNotes('1234-up', 1, 'quarter', [2], { fullNeck: true })
  check('single custom string fullNeck has 12 notes covering 1-12', single.length === 12 &&
    single.map((n) => n.fret).join(',') === '1,2,3,4,5,6,7,8,9,10,11,12' &&
    single.every((n) => n.stringIdx === 2),
    JSON.stringify(single.map((n) => n.fret)))

  const fullNotes = buildSpiderNotes('1234-up', 1, 'quarter', undefined, { fullNeck: true })
  const secPerBeat = 60 / 72
  const attempts = new Map()
  fullNotes.forEach((n, i) => {
    const isBuzz = n.fret === 10 && n.stringIdx === 0
    attempts.set(i, {
      noteIdx: i,
      onsetTimeSec: i * secPerBeat,
      detectedMidi: n.midi,
      cents: 2,
      clarity: isBuzz ? 0.78 : 0.95,
      peakDb: -12,
      sustainMs: Math.round(secPerBeat * 820),
      buzzRatio: isBuzz ? 0.5 : 0.02,
      bleedRatio: 0.05,
      bleedMidi: null,
      minBodyClarity: isBuzz ? 0.68 : 0.92,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const fullReport = evaluateExercise('spider', fullNotes, attempts, { bpm: 72, mode: 'follow' })
  const fullRecs = buildSpiderRecommendations(fullReport, { pattern: '1234-up', startFret: 1, bpm: 72, fullNeck: true })
  const buzzRec = fullRecs.find((r) => r.category === 'buzz')
  check('fullNeck buzz at fret 10 recommends startFret 9 with fullNeck false', Boolean(buzzRec) && buzzRec.drill.startFret === 9 && buzzRec.drill.fullNeck === false, JSON.stringify(buzzRec?.drill))
  const fullRecord = reportToRunRecord(fullReport, { pattern: '1234-up', startFret: 1, subdivision: 'quarter', stringScope: 'all', fullNeck: true })
  check('reportToRunRecord persists fullNeck', fullRecord.fullNeck === true, JSON.stringify(fullRecord.fullNeck))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

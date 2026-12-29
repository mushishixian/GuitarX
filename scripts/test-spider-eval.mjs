// Standalone Spider Walk diagnostics, noise detection (buzz & bleed),
// custom string drills, and daily check-in tests:
//   node scripts/test-spider-eval.mjs
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import { buildSpiderNotes } from '../src/beginner/lessons.ts'
import { evaluateExercise } from '../src/beginner/evaluation.ts'
import {
  buildSpiderRecommendations,
  buildStringDrillAcceptance,
  computeDailyStats,
  computeTodayReview,
  evaluateDrillAcceptance,
  formatAcceptanceSummary,
  formatRunTime,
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

// Clean bright wound-string pluck: rich 2f-8f harmonics over a slowly
// decaying body, plus a sharp pick-noise transient that inflates the early
// peak/HF energy for the first tens of ms and then decays away.
function renderBrightWoundPluck(buf, startSec, midi, { level = 0.25, durSec = 1.15 } = {}) {
  const f = freqOf(midi)
  const startIdx = Math.round(startSec * SR)
  const len = Math.round(durSec * SR)
  const harmonics = [
    [1, 1],
    [2, 0.75],
    [3, 0.55],
    [4, 0.42],
    [5, 0.32],
    [6, 0.24],
    [7, 0.17],
    [8, 0.12],
  ]
  let seed = 4242
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / SR
    const attack = Math.min(1, t / 0.0015)
    const decay = Math.exp(-t * 2.2)
    let s = 0
    for (const [h, g] of harmonics) s += g * Math.sin(2 * Math.PI * f * h * t)
    buf[startIdx + i] += level * attack * decay * s * 0.7
    if (t < 0.12) {
      seed = (seed * 1664525 + 1013904223) >>> 0
      const white = (seed / 0xffffffff) * 2 - 1
      buf[startIdx + i] += level * 0.55 * Math.exp(-t * 38) * white * 0.7
    }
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

console.log('== RealtimeGuitarTracker: clean bright wound F2 (rich harmonics + sharp transient) ==')
{
  const buf = new Float32Array(Math.round(1.5 * SR))
  renderBrightWoundPluck(buf, 0.1, 41) // F2, wound string
  const ends = runTracker(buf, 41)
  check('clean bright wound F2 has low buzzRatio < 0.15', ends.length === 1 && ends[0].buzzRatio < 0.15, JSON.stringify(ends))
  check('clean bright wound F2 sustain not truncated early (sustainMs > 750)', ends.length === 1 && ends[0].sustainMs > 750, JSON.stringify(ends))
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

console.log('== Drill acceptance criteria & evaluation ==')
{
  const makeSpiderReport = (tweak) => {
    const notes = buildSpiderNotes('1234-up', 5, 'quarter')
    const secPerBeat = 60 / 72
    const attempts = new Map()
    let t = 0
    notes.forEach((n, i) => {
      const att = {
        noteIdx: i,
        onsetTimeSec: 0,
        detectedMidi: n.midi,
        cents: 2,
        clarity: 0.95,
        peakDb: -12,
        sustainMs: Math.round(secPerBeat * 820),
        buzzRatio: 0.02,
        bleedRatio: 0.05,
        bleedMidi: null,
        minBodyClarity: 0.92,
        pitchOk: true,
        octaveFolded: false,
      }
      const extra = { delay: 0 }
      if (tweak) tweak(i, n, att, extra)
      if (i > 0) t += secPerBeat + extra.delay
      att.onsetTimeSec = t
      attempts.set(i, att)
    })
    return evaluateExercise('spider', notes, attempts, { bpm: 72, mode: 'follow' })
  }

  const cleanReport = makeSpiderReport()
  const noisyReport = makeSpiderReport((i, n, att) => {
    if (n.stringIdx === 0 && n.leftFinger === 4) {
      att.buzzRatio = 0.45
      att.clarity = 0.78
      att.minBodyClarity = 0.68
      att.peakDb = -16.5
    }
    if (n.stringIdx === 1 && n.leftFinger === 2) {
      att.bleedRatio = 0.52
      att.bleedMidi = 40
    }
  })

  const crossingReport = makeSpiderReport((i, n, att, extra) => {
    if (i > 0 && n.stringIdx !== buildSpiderNotes('1234-up', 5, 'quarter')[i - 1].stringIdx) extra.delay = 0.12
  })
  const bleedReport = makeSpiderReport((i, n, att) => {
    if (n.stringIdx === 1 && n.leftFinger === 2) {
      att.bleedRatio = 0.52
      att.bleedMidi = 40
    }
  })
  const mutedReport = makeSpiderReport((i, n, att) => {
    if (i === 3) {
      att.detectedMidi = null
      att.clarity = 0.5
      att.pitchOk = false
    }
  })
  const buzzReport = makeSpiderReport((i, n, att) => {
    if (i === 2) {
      att.buzzRatio = 0.5
      att.clarity = 0.78
      att.minBodyClarity = 0.68
    }
  })
  const weakFingerReport = makeSpiderReport((i, n, att) => {
    if (n.leftFinger === 4) att.peakDb = -22
  })

  const allRecs = [
    ...buildSpiderRecommendations(noisyReport, { pattern: '1234-up', startFret: 5, bpm: 72 }),
    ...buildSpiderRecommendations(cleanReport, { pattern: '1234-up', startFret: 5, bpm: 72 }),
    ...buildSpiderRecommendations(crossingReport, { pattern: '1234-up', startFret: 5, bpm: 72 }),
    ...buildSpiderRecommendations(weakFingerReport, { pattern: '1234-up', startFret: 5, bpm: 72 }),
  ]
  check(
    'every recommendation carries a readable acceptance summary',
    allRecs.length > 0 &&
      allRecs.every(
        (r) =>
          r.acceptance &&
          typeof r.acceptance.summary === 'string' &&
          r.acceptance.summary.includes('分数 ≥') &&
          r.acceptance.summary.includes('连过') &&
          r.acceptance.requiredPasses >= 1,
      ),
    JSON.stringify(allRecs.map((r) => r.acceptance?.summary)),
  )
  const buzzRec = allRecs.find((r) => r.id === 'rec-buzz')
  check(
    'buzz acceptance is 82 / 90% / buzz0 / muted0 / 2 passes',
    Boolean(buzzRec) &&
      buzzRec.acceptance.minScore === 82 &&
      buzzRec.acceptance.minCleanRate === 0.9 &&
      buzzRec.acceptance.maxBuzz === 0 &&
      buzzRec.acceptance.maxMuted === 0 &&
      buzzRec.acceptance.requiredPasses === 2,
    JSON.stringify(buzzRec?.acceptance),
  )
  const bleedRec = allRecs.find((r) => r.id === 'rec-bleed')
  check(
    'bleed acceptance is 80 / 90% / bleed0 / 2 passes',
    Boolean(bleedRec) &&
      bleedRec.acceptance.minScore === 80 &&
      bleedRec.acceptance.minCleanRate === 0.9 &&
      bleedRec.acceptance.maxBleed === 0 &&
      bleedRec.acceptance.requiredPasses === 2,
    JSON.stringify(bleedRec?.acceptance),
  )
  const crossingRec = allRecs.find((r) => r.id === 'rec-crossing')
  check(
    'crossing acceptance caps slow-crossing penalty at 45ms',
    Boolean(crossingRec) &&
      crossingRec.acceptance.minScore === 80 &&
      crossingRec.acceptance.minCleanRate === 0.85 &&
      crossingRec.acceptance.maxCrossingPenaltyMs === 45 &&
      crossingRec.acceptance.requiredPasses === 2,
    JSON.stringify(crossingRec?.acceptance),
  )
  const fingerRec = allRecs.find((r) => r.id === 'rec-finger' || r.id === 'rec-finger-buzz')
  check(
    'finger acceptance targets the weak finger / buzz-free press',
    Boolean(fingerRec) &&
      ((fingerRec.acceptance.category === 'finger' &&
        fingerRec.acceptance.maxWeakFingerRelDb === -2 &&
        typeof fingerRec.acceptance.targetFinger === 'string') ||
        (fingerRec.id === 'rec-finger-buzz' &&
          fingerRec.acceptance.minScore === 82 &&
          fingerRec.acceptance.maxBuzz === 0)),
    JSON.stringify(fingerRec?.acceptance),
  )
  const upgradeRec = allRecs.find((r) => r.id === 'rec-upgrade')
  check(
    'healthy upgrade acceptance is 85 / 90% / buzz0 / bleed<=1 / 1 pass',
    Boolean(upgradeRec) &&
      upgradeRec.acceptance.minScore === 85 &&
      upgradeRec.acceptance.minCleanRate === 0.9 &&
      upgradeRec.acceptance.maxBuzz === 0 &&
      upgradeRec.acceptance.maxBleed === 1 &&
      upgradeRec.acceptance.requiredPasses === 1,
    JSON.stringify(upgradeRec?.acceptance),
  )
  check(
    'formatAcceptanceSummary renders a compact Chinese summary',
    formatAcceptanceSummary({
      label: '测试',
      category: 'manual',
      minScore: 82,
      minCleanRate: 0.9,
      maxBuzz: 0,
      maxMuted: 0,
      requiredPasses: 2,
    }) === '分数 ≥82 · 干净率 ≥90% · 打品 =0 · 闷音 =0 · 连过 2 轮',
  )

  const stringCriteria = buildStringDrillAcceptance(0, 72)
  check(
    'buildStringDrillAcceptance builds a single-string loop standard',
    stringCriteria.label.includes('6弦') &&
      stringCriteria.minScore === 82 &&
      stringCriteria.minCleanRate === 0.9 &&
      stringCriteria.maxBuzz === 0 &&
      stringCriteria.maxMuted === 0 &&
      stringCriteria.targetBpm === 72 &&
      stringCriteria.requiredPasses === 2 &&
      stringCriteria.summary.includes('打品 =0'),
    JSON.stringify(stringCriteria),
  )

  const pass1 = evaluateDrillAcceptance(cleanReport, stringCriteria, 0)
  check(
    'clean drill passes 1/2 without graduating yet',
    pass1.passed === true &&
      pass1.consecutivePasses === 1 &&
      pass1.requiredPasses === 2 &&
      pass1.graduated === false &&
      pass1.checks.every((c) => c.passed),
    JSON.stringify(pass1),
  )
  const pass2 = evaluateDrillAcceptance(cleanReport, stringCriteria, pass1.consecutivePasses)
  check(
    'second consecutive clean drill graduates at 2/2',
    pass2.passed === true && pass2.consecutivePasses === 2 && pass2.graduated === true,
    JSON.stringify(pass2),
  )
  const buzzFail = evaluateDrillAcceptance(buzzReport, stringCriteria, 1)
  check(
    'a buzz resets consecutive passes to zero',
    buzzFail.passed === false &&
      buzzFail.consecutivePasses === 0 &&
      buzzFail.graduated === false &&
      buzzFail.checks.find((c) => c.key === 'buzz')?.passed === false,
    JSON.stringify(buzzFail),
  )
  const bleedCriteria = {
    ...buildStringDrillAcceptance(1, 72),
    label: '护弦止音测试',
    category: 'bleed',
    maxBuzz: undefined,
    maxMuted: undefined,
    maxBleed: 0,
    targetBpm: undefined,
  }
  const bleedFail = evaluateDrillAcceptance(bleedReport, bleedCriteria, 1)
  check(
    'bleed above the cap fails acceptance',
    bleedFail.passed === false && bleedFail.checks.find((c) => c.key === 'bleed')?.passed === false,
    JSON.stringify(bleedFail),
  )
  const mutedFail = evaluateDrillAcceptance(mutedReport, stringCriteria, 1)
  check(
    'a muted note fails the muted cap',
    mutedFail.passed === false && mutedFail.checks.find((c) => c.key === 'muted')?.passed === false,
    JSON.stringify(mutedFail),
  )
  const crossingCriteria = {
    ...buildStringDrillAcceptance(2, 72),
    label: '换弦测试',
    category: 'crossing',
    maxBuzz: undefined,
    maxMuted: undefined,
    maxCrossingPenaltyMs: 45,
    targetBpm: undefined,
  }
  const crossingFail = evaluateDrillAcceptance(crossingReport, crossingCriteria, 1)
  check(
    'slow crossing penalty fails acceptance',
    crossingFail.passed === false &&
      crossingFail.checks.find((c) => c.key === 'crossing')?.passed === false,
    JSON.stringify(crossingFail),
  )
  const weakCriteria = {
    ...buildStringDrillAcceptance(0, 72),
    label: '弱指测试',
    category: 'finger',
    maxBuzz: undefined,
    maxMuted: undefined,
    maxWeakFingerRelDb: -2,
    targetFinger: '4指',
    targetBpm: undefined,
  }
  const weakFail = evaluateDrillAcceptance(weakFingerReport, weakCriteria, 1)
  check(
    'weak finger below -2dB fails acceptance',
    weakFail.passed === false &&
      weakFail.checks.find((c) => c.key === 'weakFinger')?.passed === false &&
      weakFail.checks.find((c) => c.key === 'weakFinger')?.label.includes('4指'),
    JSON.stringify(weakFail),
  )
  const bpmCriteria = { ...stringCriteria, targetBpm: 80 }
  const bpmFail = evaluateDrillAcceptance(cleanReport, bpmCriteria, 0)
  check(
    'target BPM above the actual tempo fails acceptance',
    bpmFail.passed === false && bpmFail.checks.find((c) => c.key === 'bpm')?.passed === false,
    JSON.stringify(bpmFail),
  )

  const metaChecks = [{ key: 'score', label: '分数', targetText: '≥82分', actualText: '90分', passed: true }]
  const nowForMeta = new Date(2026, 11, 29, 10, 0, 0).getTime()
  const withMeta = reportToRunRecord(
    { ...cleanReport, evaluatedAt: nowForMeta },
    { pattern: '1234-up', startFret: 5, subdivision: 'quarter', stringScope: 'all' },
    {
      drillLabel: '6弦单弦循环强化',
      drillPassed: true,
      drillGraduated: false,
      drillProgress: '1/2',
      drillChecks: metaChecks,
    },
  )
  check(
    'reportToRunRecord carries optional drillMeta fields',
    withMeta.drillLabel === '6弦单弦循环强化' &&
      withMeta.drillPassed === true &&
      withMeta.drillGraduated === false &&
      withMeta.drillProgress === '1/2' &&
      withMeta.drillChecks?.length === 1 &&
      withMeta.drillChecks[0].key === 'score',
    JSON.stringify(withMeta),
  )
  const withoutMeta = reportToRunRecord(
    { ...cleanReport, evaluatedAt: nowForMeta },
    { pattern: '1234-up', startFret: 5, subdivision: 'quarter', stringScope: 'all' },
  )
  check(
    'reportToRunRecord without drillMeta stays backward compatible',
    withoutMeta.drillLabel === undefined && withoutMeta.drillChecks === undefined,
  )
  check('formatRunTime renders local HH:mm', formatRunTime(new Date(2026, 11, 29, 9, 5, 0).getTime()) === '09:05')

  const dayCfg = { pattern: '1234-up', startFret: 5, subdivision: 'quarter', stringScope: 'all' }
  const t1 = new Date(2026, 11, 29, 9, 0, 0).getTime()
  const t2 = new Date(2026, 11, 29, 10, 0, 0).getTime()
  const t3 = new Date(2026, 11, 29, 11, 0, 0).getTime()
  const tYest = new Date(2026, 11, 28, 11, 0, 0).getTime()
  const baseRec = reportToRunRecord({ ...cleanReport, evaluatedAt: t1 }, dayCfg)
  const r1 = {
    ...baseRec,
    id: 'today-1',
    evaluatedAt: t1,
    dateKey: todayDateKey(t1),
    score: 70,
    cleanNoteRate: 0.8,
    buzzCount: 1,
    bleedCount: 2,
    mutedCount: 3,
    drillLabel: '专项A',
    drillPassed: false,
    drillGraduated: false,
    drillProgress: '未达标',
  }
  const r2 = {
    ...r1,
    id: 'today-2',
    evaluatedAt: t2,
    score: 75,
    cleanNoteRate: 0.9,
    buzzCount: 0,
    bleedCount: 1,
    mutedCount: 0,
    drillPassed: true,
    drillProgress: '1/2',
  }
  const r3 = {
    ...r1,
    id: 'today-3',
    evaluatedAt: t3,
    score: 82,
    cleanNoteRate: 0.95,
    buzzCount: 0,
    bleedCount: 0,
    mutedCount: 1,
    drillPassed: true,
    drillGraduated: true,
    drillProgress: '2/2',
  }
  const rYest = {
    ...r1,
    id: 'yesterday-1',
    evaluatedAt: tYest,
    dateKey: todayDateKey(tYest),
    score: 99,
    buzzCount: 9,
    bleedCount: 9,
    mutedCount: 9,
  }
  const reviewNow = new Date(2026, 11, 29, 20, 0, 0).getTime()
  const review = computeTodayReview([rYest, r1, r2, r3], 3, reviewNow)
  check(
    'computeTodayReview only counts today and sorts newest first',
    review.dateKey === todayDateKey(reviewNow) &&
      review.totalRuns === 3 &&
      review.runs.map((r) => r.id).join(',') === 'today-3,today-2,today-1' &&
      review.goalDone === true,
    JSON.stringify(review.runs.map((r) => r.id)),
  )
  check(
    'computeTodayReview aggregates scoreDelta, noise totals and drill counts',
    review.bestScore === 82 &&
      review.avgScore === 76 &&
      review.scoreDelta === 12 &&
      review.totalBuzz === 1 &&
      review.totalBleed === 3 &&
      review.totalMuted === 4 &&
      review.drillRunsCount === 3 &&
      review.drillPassedCount === 2 &&
      review.drillGraduatedCount === 1,
    JSON.stringify(review),
  )
  const emptyReview = computeTodayReview([], 3, reviewNow)
  check(
    'computeTodayReview handles the empty-history case',
    emptyReview.totalRuns === 0 &&
      emptyReview.runs.length === 0 &&
      emptyReview.bestScore === null &&
      emptyReview.avgScore === null &&
      emptyReview.avgCleanRate === null &&
      emptyReview.scoreDelta === null &&
      emptyReview.goalDone === false &&
      emptyReview.drillRunsCount === 0 &&
      emptyReview.drillPassedCount === 0 &&
      emptyReview.drillGraduatedCount === 0,
    JSON.stringify(emptyReview),
  )
  const singleReview = computeTodayReview([r2], 3, reviewNow)
  check(
    'computeTodayReview scoreDelta is null with a single run',
    singleReview.totalRuns === 1 && singleReview.scoreDelta === null && singleReview.bestScore === 75,
    JSON.stringify(singleReview),
  )
  const cumWithAcceptance = summarizeCumulativeWeakZones([r1, r2, r3], 10)
  check(
    'cumulative weak summary exposes recommendedAcceptance',
    cumWithAcceptance.recommendedAcceptance !== null &&
      cumWithAcceptance.recommendedAcceptance.summary.includes('分数 ≥') &&
      cumWithAcceptance.recommendedAcceptance.requiredPasses === 2,
    JSON.stringify(cumWithAcceptance.recommendedAcceptance),
  )
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

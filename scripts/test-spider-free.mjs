// Free crawl (自由爬) tests: position inference, noise classification,
// free-run evaluation (actual BPM, stalls, crossing stats, EvalReport shape),
// and diagnostics compatibility for mode='free'.
//   node scripts/test-spider-free.mjs
import {
  OPEN_MIDI,
  classifyFreeNoiseFlag,
  evaluateFreeSpiderCrawl,
  inferFretPosition,
  solveOptimalFretPath,
} from '../src/spider/freeCrawl.ts'
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import { computeDailyStats, reportToRunRecord, summarizeCumulativeWeakZones } from '../src/spider/diagnostics.ts'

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

function hasNaN(value) {
  if (typeof value === 'number') return Number.isNaN(value)
  if (Array.isArray(value)) return value.some(hasNaN)
  if (value && typeof value === 'object') return Object.values(value).some(hasNaN)
  return false
}

let seqId = 0
function makeEvent(over = {}) {
  seqId++
  return {
    id: seqId,
    onsetTimeSec: (seqId - 1) * 0.5,
    midi: 41,
    frequency: null,
    cents: 3,
    clarity: 0.95,
    peakDb: -12,
    sustainMs: 600,
    buzzRatio: 0.02,
    bleedRatio: 0.02,
    bleedMidi: null,
    minBodyClarity: 0.95,
    octaveFolded: false,
    stringIdx: null,
    fret: null,
    ambiguous: false,
    flag: 'clean',
    ...over,
  }
}

console.log('== OPEN_MIDI & inferFretPosition: basics ==')
{
  check('OPEN_MIDI is standard tuning [40,45,50,55,59,64]', JSON.stringify([...OPEN_MIDI]) === '[40,45,50,55,59,64]')
  check('null midi -> null', inferFretPosition(null) === null)
  check('out-of-range midi 20 -> null', inferFretPosition(20) === null)
  const f2 = inferFretPosition(41)
  check('F2 (41) -> 6弦1品 unique', f2?.stringIdx === 0 && f2?.fret === 1 && f2?.ambiguous === false, JSON.stringify(f2))
  const mid45 = inferFretPosition(45)
  check('A2 (45) no prev prefers fretted 6弦5品 over open 5弦, ambiguous', mid45?.stringIdx === 0 && mid45?.fret === 5 && mid45?.ambiguous === true, JSON.stringify(mid45))
  const e3 = inferFretPosition(52)
  check('E3 (52) no prev -> 4弦2品 (near 1-5品)', e3?.stringIdx === 2 && e3?.fret === 2, JSON.stringify(e3))
  const e2 = inferFretPosition(40)
  check('E2 (40) -> 6弦空弦', e2?.stringIdx === 0 && e2?.fret === 0, JSON.stringify(e2))
}

console.log('== inferFretPosition: 1-2-3-4 crawl & enharmonic neighbours ==')
{
  // Standard 1-2-3-4 on 6th string, anchored step by step.
  let prev = null
  const seq = []
  for (const midi of [41, 42, 43, 44]) {
    const pos = inferFretPosition(midi, prev)
    seq.push(pos)
    prev = pos ? { stringIdx: pos.stringIdx, fret: pos.fret } : prev
  }
  check(
    '1-2-3-4 on 6弦 infers frets 1,2,3,4',
    seq.map((p) => p?.fret).join(',') === '1,2,3,4' && seq.every((p) => p?.stringIdx === 0),
    JSON.stringify(seq),
  )

  // Crossing to 5弦1品 (46) while anchored at 6弦1品: nearest-position wins.
  const cross = inferFretPosition(46, { stringIdx: 0, fret: 1 })
  check('anchored 6弦1品 -> 46 picks 5弦1品 (not 6弦6品)', cross?.stringIdx === 1 && cross?.fret === 1 && cross?.ambiguous === true, JSON.stringify(cross))
  const cross2 = inferFretPosition(47, cross ? { stringIdx: cross.stringIdx, fret: cross.fret } : null)
  check('then 47 picks 5弦2品', cross2?.stringIdx === 1 && cross2?.fret === 2, JSON.stringify(cross2))

  // Open-string penalty: anchored at 6弦5品, A2 stays fretted.
  const stayFretted = inferFretPosition(45, { stringIdx: 0, fret: 5 })
  check('anchored 6弦5品 -> 45 stays 6弦5品 (open penalised)', stayFretted?.stringIdx === 0 && stayFretted?.fret === 5, JSON.stringify(stayFretted))
  // Anchored at 6弦1品, open 5弦 has no closer fretted rival.
  const toOpen = inferFretPosition(45, { stringIdx: 0, fret: 1 })
  check('anchored 6弦1品 -> 45 picks 5弦空弦 (no closer fretted)', toOpen?.stringIdx === 1 && toOpen?.fret === 0, JSON.stringify(toOpen))
}

console.log('== classifyFreeNoiseFlag ==')
{
  const base = { midi: 41, clarity: 0.95, sustainMs: 600, buzzRatio: 0.02, bleedRatio: 0.02, minBodyClarity: 0.95 }
  check('clean default', classifyFreeNoiseFlag(base) === 'clean')
  check('muted: midi null', classifyFreeNoiseFlag({ ...base, midi: null }) === 'muted')
  check('muted: clarity < 0.72', classifyFreeNoiseFlag({ ...base, clarity: 0.6 }) === 'muted')
  check('muted: short sustain + clarity < 0.80', classifyFreeNoiseFlag({ ...base, sustainMs: 100, clarity: 0.79 }) === 'muted')
  check('not muted: short sustain but clarity 0.9', classifyFreeNoiseFlag({ ...base, sustainMs: 100, clarity: 0.9 }) === 'clean')
  check('buzz: buzzRatio >= 0.25', classifyFreeNoiseFlag({ ...base, buzzRatio: 0.3 }) === 'buzz')
  check('buzz: minBodyClarity < 0.72 && clarity < 0.84', classifyFreeNoiseFlag({ ...base, buzzRatio: 0.1, minBodyClarity: 0.6, clarity: 0.8 }) === 'buzz')
  check('bleed: bleedRatio >= 0.30', classifyFreeNoiseFlag({ ...base, bleedRatio: 0.4 }) === 'bleed')
  check('buzz wins over bleed', classifyFreeNoiseFlag({ ...base, buzzRatio: 0.4, bleedRatio: 0.5 }) === 'buzz')
  check('muted wins over buzz', classifyFreeNoiseFlag({ ...base, clarity: 0.5, buzzRatio: 0.9 }) === 'muted')
}

console.log('== evaluateFreeSpiderCrawl: empty input safety ==')
{
  seqId = 0
  const report = evaluateFreeSpiderCrawl([], { targetBpm: 84, evaluatedAt: 123456 })
  check('empty: totalNotes 0, rows []', report.totalNotes === 0 && report.rows.length === 0)
  check('empty: mode free, kind spider', report.mode === 'free' && report.kind === 'spider')
  check('empty: actualBpm null, bpm = target', report.actualBpm === null && report.bpm === 84)
  check('empty: no NaN anywhere', !hasNaN(report), JSON.stringify(report).slice(0, 300))
  check('empty: dimensions weights sum to 1, scores finite 0-100', Math.abs(report.dimensions.reduce((a, d) => a + d.weight, 0) - 1) < 0.001 && report.dimensions.every((d) => Number.isFinite(d.score) && d.score >= 0 && d.score <= 100))
  check('empty: stringStats [] and coaching present', report.metrics.kind === 'spider' && report.metrics.stringStats.length === 0 && report.coaching.length >= 1)
}

console.log('== evaluateFreeSpiderCrawl: full run with buzz/bleed/muted/stall ==')
{
  seqId = 0
  const pos = (stringIdx, fret) => ({ stringIdx, fret })
  const events = [
    makeEvent({ ...pos(0, 1), midi: 41, onsetTimeSec: 0 }),
    makeEvent({ ...pos(0, 2), midi: 42, onsetTimeSec: 0.5 }),
    makeEvent({ ...pos(0, 3), midi: 43, onsetTimeSec: 1.0 }),
    makeEvent({ ...pos(0, 4), midi: 44, onsetTimeSec: 1.5, buzzRatio: 0.45, clarity: 0.82, minBodyClarity: 0.68, flag: 'buzz' }),
    // Stall before crossing to 5弦1品: IOI 1200ms vs median 500ms.
    makeEvent({ ...pos(1, 1), midi: 46, onsetTimeSec: 2.7 }),
    makeEvent({ ...pos(1, 2), midi: 47, onsetTimeSec: 3.2, bleedRatio: 0.5, bleedMidi: 40, flag: 'bleed' }),
    makeEvent({ ...pos(1, 3), midi: 48, onsetTimeSec: 3.7 }),
    makeEvent({ ...pos(1, 4), midi: 49, onsetTimeSec: 4.2 }),
    makeEvent({ midi: null, clarity: 0.5, sustainMs: 80, onsetTimeSec: 4.7, flag: 'muted' }),
  ]
  const report = evaluateFreeSpiderCrawl(events, { targetBpm: 72, evaluatedAt: 999 })
  check('run: mode free, total 9, correct 8, muted 1', report.mode === 'free' && report.totalNotes === 9 && report.correctNotes === 8 && report.mutedNotes === 1 && report.wrongPitchNotes === 0 && report.missedNotes === 0, JSON.stringify({ total: report.totalNotes, correct: report.correctNotes, muted: report.mutedNotes }))
  check('run: actualBpm from median IOI = 120 (not target 72)', report.actualBpm === 120, `actualBpm=${report.actualBpm}`)
  check('run: buzz 1 / bleed 1 counted in metrics', report.metrics.kind === 'spider' && report.metrics.buzzCount === 1 && report.metrics.bleedCount === 1 && report.metrics.cleanNoteRate > 0.6 && report.metrics.cleanNoteRate < 0.75, JSON.stringify(report.metrics.kind === 'spider' ? { buzz: report.metrics.buzzCount, bleed: report.metrics.bleedCount, clean: report.metrics.cleanNoteRate } : null))
  check('run: rows carry positions, labels, noise flags', report.rows[0].label.includes('6弦1品') && report.rows[0].stringIdx === 0 && report.rows[0].fret === 1 && report.rows[3].noiseFlag === 'buzz' && report.rows[5].noiseFlag === 'bleed' && report.rows[5].bleedMidi === 40 && report.rows[8].noiseFlag === 'muted' && report.rows[8].label === '闷音', JSON.stringify(report.rows.map((r) => [r.label, r.noiseFlag])))
  check('run: stall row timingOffset = 1200-500 = 700ms', report.rows[4].ioiMs === 1200 && report.rows[4].timingOffsetMs === 700, JSON.stringify(report.rows[4]))
  check('run: coaching names buzz spot, bleed spot and stall crossing', report.coaching.some((c) => c.includes('打品') && c.includes('6弦4品')) && report.coaching.some((c) => c.includes('串弦') && c.includes('5弦2品')) && report.coaching.some((c) => c.includes('卡顿') && c.includes('6弦→5弦')), JSON.stringify(report.coaching))
  check('run: coaching summary mentions actual BPM 120', report.coaching.some((c) => c.includes('120')), JSON.stringify(report.coaching[0]))
  check('run: stringStats covers played strings only (6弦,5弦) with counts', report.metrics.kind === 'spider' && report.metrics.stringStats.length === 2 && report.metrics.stringStats.map((s) => s.label).join(',') === '6弦,5弦' && report.metrics.stringStats[0].buzzCount === 1 && report.metrics.stringStats[1].bleedCount === 1, JSON.stringify(report.metrics.kind === 'spider' ? report.metrics.stringStats : null))
  check('run: worstCrossing 6弦→5弦 with 700ms penalty', report.metrics.kind === 'spider' && report.metrics.worstCrossing?.label === '6弦→5弦' && report.metrics.worstCrossing.penaltyMs === 700 && report.metrics.crossStringPenaltyMs === 700, JSON.stringify(report.metrics.kind === 'spider' ? report.metrics.worstCrossing : null))
  check('run: EvalReport structure complete & finite', report.kind === 'spider' && Array.isArray(report.dimensions) && report.dimensions.length === 5 && Math.abs(report.dimensions.reduce((a, d) => a + d.weight, 0) - 1) < 0.001 && report.dimensions.every((d) => d.score >= 0 && d.score <= 100) && Number.isFinite(report.overallScore) && report.overallScore >= 0 && report.overallScore <= 100 && !hasNaN(report), JSON.stringify(report.dimensions))
  check('run: fingerStats present for played fingers', report.fingerStats.length >= 1 && report.fingerStats.every((f) => f.count >= 1), JSON.stringify(report.fingerStats.map((f) => f.finger)))

  // Diagnostics compatibility: free report -> run record -> daily/cumulative stats.
  const rec = reportToRunRecord(report, { pattern: '1234-up', startFret: 1, subdivision: 'quarter', stringScope: 'all', fullNeck: true })
  check('diagnostics: reportToRunRecord keeps mode free + noise counts', rec.mode === 'free' && rec.buzzCount === 1 && rec.bleedCount === 1 && rec.mutedCount === 1 && rec.fullNeck === true, JSON.stringify(rec))
  const daily = computeDailyStats([rec], 3, report.evaluatedAt)
  const cum = summarizeCumulativeWeakZones([rec], 10)
  check('diagnostics: daily + cumulative stats accept free records', daily.todayRuns === 1 && cum.runCount === 1 && cum.totalBuzz === 1 && cum.totalBleed === 1, JSON.stringify({ daily: daily.todayRuns, cum: cum.runCount }))
}

console.log('== evaluateFreeSpiderCrawl: midi-only events get inferred positions ==')
{
  seqId = 0
  const events = [
    makeEvent({ midi: 41, onsetTimeSec: 0 }),
    makeEvent({ midi: 47, onsetTimeSec: 0.5 }),
  ]
  const report = evaluateFreeSpiderCrawl(events, { targetBpm: 60 })
  check('fallback inference: 41->6弦1品, 47->5弦2品', report.rows[0].stringIdx === 0 && report.rows[0].fret === 1 && report.rows[1].stringIdx === 1 && report.rows[1].fret === 2, JSON.stringify(report.rows.map((r) => [r.stringIdx, r.fret])))
  check('fallback: single IOI gives actualBpm 120', report.actualBpm === 120, `actualBpm=${report.actualBpm}`)
}

console.log('== evaluateFreeSpiderCrawl: perfect clean run scores high ==')
{
  seqId = 0
  const events = [41, 42, 43, 44].map((midi, i) =>
    makeEvent({ midi, stringIdx: 0, fret: i + 1, onsetTimeSec: i * 0.5 }),
  )
  const report = evaluateFreeSpiderCrawl(events, { targetBpm: 120 })
  check('clean run: overall >= 85 and cleanNoteRate 1', report.overallScore >= 85 && report.metrics.kind === 'spider' && report.metrics.cleanNoteRate === 1, `score=${report.overallScore}`)
  check('clean run: no buzz/bleed/muted coaching alarms', !report.coaching.some((c) => c.includes('检测到')), JSON.stringify(report.coaching))
}

console.log('== solveOptimalFretPath: global Viterbi vs greedy traps ==')
{
  const fmt = (path) => path.map((p) => (p ? `${p.stringIdx}/${p.fret}${p.ambiguous ? '?' : ''}` : 'null')).join(',')
  check('empty sequence -> []', solveOptimalFretPath([]).length === 0)
  check('all-null sequence -> aligned nulls', JSON.stringify(solveOptimalFretPath([null, null])) === '[null,null]')
  check('out-of-range midi 39 -> null entry', solveOptimalFretPath([39])[0] === null)
  const withNull = solveOptimalFretPath([41, null, 47])
  check('nulls stay aligned, neighbours still solved', withNull.length === 3 && withNull[1] === null && withNull[0]?.stringIdx === 0 && withNull[0]?.fret === 1 && withNull[2]?.stringIdx === 1 && withNull[2]?.fret === 2, fmt(withNull))
  const single45 = solveOptimalFretPath([45])[0]
  check('single 45 -> 6弦5品, ambiguous (open 5弦 near-tie)', single45?.stringIdx === 0 && single45?.fret === 5 && single45?.ambiguous === true, fmt([single45]))
  const single41 = solveOptimalFretPath([41])[0]
  check('single 41 -> 6弦1品 unique, not ambiguous', single41?.stringIdx === 0 && single41?.fret === 1 && single41?.ambiguous === false, fmt([single41]))

  // Greedy trap: no-prev greedy reads 45 as 6弦5品 and then slides up the
  // 6th string (46->6品 ...). Globally, the open-led 5弦0-4 crawl is cheaper.
  const trap = solveOptimalFretPath([45, 46, 47, 48, 49])
  check('open-led trap [45..49] solved as 5弦0-4, not 6弦5-9 slide', trap.every((p) => p?.stringIdx === 1) && trap.map((p) => p?.fret).join(',') === '0,1,2,3,4', fmt(trap))

  // Fretted crawl must not be misread as the open 5th string on the last note.
  const fretted = solveOptimalFretPath([41, 42, 43, 44, 45])
  check('fretted crawl [41..45] stays on 6弦1-5 (45 not open 5弦)', fretted.every((p) => p?.stringIdx === 0) && fretted.map((p) => p?.fret).join(',') === '1,2,3,4,5', fmt(fretted))

  // Genuine open-string ascent still resolves to open strings.
  const opens = solveOptimalFretPath([40, 45, 50])
  check('true opens [40,45,50] -> fret 0 on strings 6,5,4', opens.map((p) => p?.stringIdx).join(',') === '0,1,2' && opens.every((p) => p?.fret === 0), fmt(opens))

  // Position-jump suppression: 41 -> 53 must not take the 6弦13品 slide.
  const jump = solveOptimalFretPath([41, 53])
  check('big-jump suppression: 53 after 41 -> 4弦3品 (not 6弦13品)', jump[1]?.stringIdx === 2 && jump[1]?.fret === 3, fmt(jump))

  // Brightness prior (weak, capped): dark tone prefers the wound-string
  // high-fret candidate for 52, bright tone prefers the plain-side low fret.
  const dark = solveOptimalFretPath([52], { brightnesses: [0.15] })[0]
  const bright = solveOptimalFretPath([52], { brightnesses: [0.85] })[0]
  check('brightness prior flips near-tie: dark 52 -> 6弦12品, bright 52 -> 4弦2品', dark?.stringIdx === 0 && dark?.fret === 12 && bright?.stringIdx === 2 && bright?.fret === 2, `dark=${fmt([dark])} bright=${fmt([bright])}`)

  // Real-user regression: crossing inside the same 4-fret hand box
  // (6弦4品 -> 5弦1品) must not be charged as a 3-fret position jump, or the
  // whole 5弦1-4品 leg gets misread as a slide up the 6th string (6弦6-9品).
  const boxCross = solveOptimalFretPath([41, 42, 43, 44, 46, 47, 48, 49])
  check(
    '4-fret box [41..44,46..49] solved as 6弦1-4品 -> 5弦1-4品 (not 6弦6-9品 slide)',
    boxCross.slice(0, 4).every((p) => p?.stringIdx === 0) &&
      boxCross.slice(0, 4).map((p) => p?.fret).join(',') === '1,2,3,4' &&
      boxCross.slice(4).every((p) => p?.stringIdx === 1) &&
      boxCross.slice(4).map((p) => p?.fret).join(',') === '1,2,3,4',
    fmt(boxCross),
  )
  check('4-fret box: 5弦1-4品 not flagged ambiguous', boxCross.slice(4).every((p) => p !== null && !p.ambiguous), fmt(boxCross))

  // 5-8品把位：跨弦落地段必须落在 5弦5-8品 (not a slide up the 6th string).
  const boxCross58 = solveOptimalFretPath([45, 46, 47, 48, 50, 51, 52, 53])
  check(
    '5-8品把位 [45..48,50..53] crosses to 5弦5-8品',
    boxCross58.slice(4).every((p) => p?.stringIdx === 1) &&
      boxCross58.slice(4).map((p) => p?.fret).join(',') === '5,6,7,8',
    fmt(boxCross58),
  )

  // Realtime greedy must apply the same hand-box discount: anchored at
  // 6弦4品, MIDI 46 is 5弦1品, not a slide to 6弦6品.
  const greedyBox = inferFretPosition(46, { stringIdx: 0, fret: 4 })
  check('realtime greedy: 46 anchored at 6弦4品 -> 5弦1品', greedyBox?.stringIdx === 1 && greedyBox?.fret === 1, JSON.stringify(greedyBox))

  // Full 6-string 1-2-3-4 crawl (24 notes): the Viterbi path must restore
  // 6弦1-4 -> 5弦1-4 -> 4弦1-4 -> 3弦1-4 -> 2弦1-4 -> 1弦1-4 exactly.
  const fullCrawl = solveOptimalFretPath([
    41, 42, 43, 44, 46, 47, 48, 49, 51, 52, 53, 54, 56, 57, 58, 59, 60, 61, 62, 63, 65, 66, 67, 68,
  ])
  check(
    'full 24-note crawl [41..44,46..49,51..54,56..59,60..63,65..68] solved as 6弦1-4 -> 1弦1-4',
    fullCrawl.length === 24 &&
      fullCrawl.every((p, i) => p?.stringIdx === Math.floor(i / 4) && p?.fret === (i % 4) + 1),
    fmt(fullCrawl),
  )
}

console.log('== evaluateFreeSpiderCrawl: Viterbi backfill corrects greedy realtime guesses ==')
{
  seqId = 0
  // Simulate SpiderWalk realtime greedy: 45..49 guessed as 6弦5-9品.
  const events = [45, 46, 47, 48, 49].map((midi, i) =>
    makeEvent({ midi, stringIdx: 0, fret: 5 + i, positionInferred: true, onsetTimeSec: i * 0.5 }),
  )
  const report = evaluateFreeSpiderCrawl(events, { targetBpm: 72 })
  check('inferred positions re-solved globally to 5弦0-4', report.rows.every((r) => r.stringIdx === 1) && report.rows.map((r) => r.fret).join(',') === '0,1,2,3,4', JSON.stringify(report.rows.map((r) => [r.stringIdx, r.fret])))
  check('coaching honestly notes whole-trajectory inference (enharmonic strings only)', report.coaching.some((c) => c.includes('已结合整段把位轨迹优化推断（仅针对等音异弦）')), JSON.stringify(report.coaching))

  // Explicit positions without the inferred flag stay trusted as ground truth.
  seqId = 0
  const explicit = evaluateFreeSpiderCrawl(
    [45, 46].map((midi, i) => makeEvent({ midi, stringIdx: 0, fret: 5 + i, onsetTimeSec: i * 0.5 })),
    { targetBpm: 72 },
  )
  check('explicit positions are trusted (not re-solved)', explicit.rows[0].stringIdx === 0 && explicit.rows[0].fret === 5 && explicit.rows[1].stringIdx === 0 && explicit.rows[1].fret === 6, JSON.stringify(explicit.rows.map((r) => [r.stringIdx, r.fret])))

  // Ambiguous single note: coaching must flag the near-tie as 存疑.
  seqId = 0
  const amb = evaluateFreeSpiderCrawl(
    [makeEvent({ midi: 45, stringIdx: 0, fret: 5, positionInferred: true, onsetTimeSec: 0 })],
    { targetBpm: 72 },
  )
  check('ambiguous enharmonic note flagged in coaching', amb.coaching.some((c) => c.includes('仅针对等音异弦') && c.includes('存疑')), JSON.stringify(amb.coaching))
}

console.log('== evaluateFreeSpiderCrawl: cents outliers named in coaching ==')
{
  seqId = 0
  const events = [
    makeEvent({ midi: 41, stringIdx: 0, fret: 1, cents: 28, onsetTimeSec: 0 }),
    makeEvent({ midi: 42, stringIdx: 0, fret: 2, cents: -31, onsetTimeSec: 0.5 }),
    makeEvent({ midi: 43, stringIdx: 0, fret: 3, cents: 6, onsetTimeSec: 1.0 }),
  ]
  const report = evaluateFreeSpiderCrawl(events, { targetBpm: 72 })
  const pitchLine = report.coaching.find((c) => c.includes('音准偏差较大的音'))
  check('worst-cents coaching names spots with signed cents + direction', !!pitchLine && pitchLine.includes('6弦1品') && pitchLine.includes('+28c') && pitchLine.includes('偏高') && pitchLine.includes('6弦2品') && pitchLine.includes('-31c') && pitchLine.includes('偏低'), JSON.stringify(report.coaching))
  check('pitch dimension detail reports max abs cents', report.dimensions.find((d) => d.key === 'pitch')?.detail.includes('最大 ±31'), report.dimensions.find((d) => d.key === 'pitch')?.detail)
}

console.log('== RealtimeGuitarTracker free mode: wound-string octave fold, no misfold ==')
{
  const SR = 48000
  const freqOf = (m) => 440 * Math.pow(2, (m - 69) / 12)
  function synth(midi, harmonics, { level = 0.2 } = {}) {
    const f = freqOf(midi)
    const buf = new Float32Array(Math.round(1.6 * SR))
    const start = Math.round(0.25 * SR)
    for (let i = 0; i < Math.round(1.1 * SR); i++) {
      const t = i / SR
      const attack = Math.min(1, t / 0.003)
      let s = 0
      for (const [h, g] of harmonics) s += g * Math.exp(-t * 2.0) * Math.sin(2 * Math.PI * f * h * t)
      buf[start + i] = level * attack * s * 0.7
    }
    return buf
  }
  function trackFree(buf, expectedMidi = null) {
    const events = []
    const tracker = new RealtimeGuitarTracker({ noiseFloor: 0.008, onOnset: (e) => events.push(e) })
    tracker.setExpectedMidi(expectedMidi)
    for (let pos = 0; pos < buf.length; pos += 256) {
      const end = Math.min(buf.length, pos + 256)
      tracker.processBlock(buf.subarray(pos, end), SR, end / SR)
    }
    tracker.flush(buf.length / SR)
    return events
  }
  const NORMAL = [[1, 1], [2, 0.55], [3, 0.28], [4, 0.12]]
  const legitE3 = trackFree(synth(52, NORMAL))
  check('free: legit E3 (52) not folded down', legitE3.length === 1 && legitE3[0].midi === 52, JSON.stringify(legitE3.map((e) => e.midi)))
  check('free: harmonicRatio measured on onset (0..1)', typeof legitE3[0]?.harmonicRatio === 'number' && legitE3[0].harmonicRatio >= 0 && legitE3[0].harmonicRatio <= 1, String(legitE3[0]?.harmonicRatio))
  const legitE4 = trackFree(synth(64, NORMAL))
  check('free: legit E4 (64) not folded down', legitE4.length === 1 && legitE4[0].midi === 64, JSON.stringify(legitE4.map((e) => e.midi)))
  // Real-user regression: 2弦 C#4/D4/D#4 (61/62/63) picking up body resonance
  // at freq/2 (25% amplitude sub-octave) must NOT be octave-folded to
  // 49/50/51 — the free-crawl fold is capped at midi <= 59 (wound E2..B2
  // 2nd harmonics only).
  for (const m of [61, 62, 63]) {
    const resonant = trackFree(synth(m, [[0.5, 0.25], ...NORMAL]))
    check(`free: 2弦 midi ${m} with 25% freq/2 body resonance stays ${m} (not folded to ${m - 12})`, resonant.length === 1 && resonant[0].midi === m, JSON.stringify(resonant.map((e) => e.midi)))
  }
  // High register (>= C5) no longer takes the single-frame fast commit, but
  // a sustained legit tone still commits via twoAgree.
  const legitC5 = trackFree(synth(72, NORMAL))
  check('free: legit C5 (72) still commits as 72 (via twoAgree)', legitC5.length === 1 && legitC5[0].midi === 72, JSON.stringify(legitC5.map((e) => e.midi)))
  // Wound tone whose 2nd harmonic dominates enough for pitchy to jump +12st;
  // the Goertzel sub-octave probe must fold it back to the true fundamental.
  const woundE2 = trackFree(synth(40, [[1, 0.18], [2, 1.0], [3, 0.1]]))
  check('free: wound E2 with dominant 2nd harmonic folds to 40', woundE2.length === 1 && woundE2[0].midi === 40, JSON.stringify(woundE2.map((e) => e.midi)))
  const woundB2 = trackFree(synth(47, [[1, 0.25], [2, 1.3], [3, 0.2]]))
  check('free: wound B2 with dominant 2nd harmonic folds to 47', woundB2.length === 1 && woundB2[0].midi === 47, JSON.stringify(woundB2.map((e) => e.midi)))
  const woundG2 = trackFree(synth(43, [[1, 0.25], [2, 1.3], [3, 0.2]]))
  check('free: wound G2 with dominant 2nd harmonic folds to 43', woundG2.length === 1 && woundG2[0].midi === 43, JSON.stringify(woundG2.map((e) => e.midi)))
  // No fundamental energy at freq/2 at all -> anti-misfold guard must not fold.
  const pureH2 = trackFree(synth(40, [[2, 1.0]]))
  check('free: pure 2nd-harmonic tone (no f0 energy) is NOT folded', pureH2.length === 1 && pureH2[0].midi === 52, JSON.stringify(pureH2.map((e) => e.midi)))
  // Expected-midi path untouched: legit E4 while expecting E4 stays E4.
  const expectedE4 = trackFree(synth(64, NORMAL), 64)
  check('expectedMidi path unchanged: E4 stays 64', expectedE4.length === 1 && expectedE4[0].midi === 64, JSON.stringify(expectedE4.map((e) => e.midi)))

  // Real silent-guitar piezo regressions:
  // 1) 4th-string E3/F3/F#3 (52/53/54) with sharp attack transient must NOT
  //    octave-fold from onset-step leakage and must have zero false bleed.
  function synthPiezoPluck(midi, { level = 0.22 } = {}) {
    const f = freqOf(midi)
    const buf = new Float32Array(Math.round(1.0 * SR))
    const start = Math.round(0.2 * SR)
    let seed = 9001 + midi
    for (let i = 0; i < Math.round(0.55 * SR); i++) {
      const t = i / SR
      const attack = Math.min(1, t / 0.001)
      const decay = Math.exp(-t * 3.0)
      let s =
        Math.sin(2 * Math.PI * f * t) +
        1.1 * Math.sin(2 * Math.PI * f * 2 * t) +
        0.75 * Math.sin(2 * Math.PI * f * 3 * t)
      if (t < 0.03) {
        seed = (seed * 1664525 + 1013904223) >>> 0
        const white = (seed / 0xffffffff) * 2 - 1
        s += 1.4 * Math.exp(-t * 90) * white
      }
      buf[start + i] = level * attack * decay * s * 0.45
    }
    return buf
  }
  function trackFreeWithFinalize(buf) {
    const onsets = []
    const ends = []
    const tracker = new RealtimeGuitarTracker({
      noiseFloor: 0.004,
      onOnset: (e) => onsets.push(e),
      onFinalize: (e) => ends.push(e),
    })
    tracker.setExpectedMidi(null)
    for (let pos = 0; pos < buf.length; pos += 256) {
      const end = Math.min(buf.length, pos + 256)
      tracker.processBlock(buf.subarray(pos, end), SR, end / SR)
    }
    tracker.flush(buf.length / SR)
    return { onsets, ends }
  }
  for (const m of [52, 53, 54]) {
    const { onsets, ends } = trackFreeWithFinalize(synthPiezoPluck(m))
    check(
      `free piezo 4弦 midi ${m}: no false octave-fold and no false bleed`,
      onsets.length === 1 && onsets[0].midi === m && !onsets[0].octaveFolded && ends.length === 1 && ends[0].bleedRatio < 0.15,
      JSON.stringify({ onsets: onsets.map((o) => [o.midi, o.octaveFolded]), bleed: ends[0]?.bleedRatio }),
    )
  }
  // 2) Clean low G2 (43) with sharp piezo pick click must not trigger false bleed.
  {
    const { onsets, ends } = trackFreeWithFinalize(synthPiezoPluck(43))
    check(
      'free piezo 6弦 G2 (43): sharp pick click does not trigger false bleed',
      onsets.length === 1 && onsets[0].midi === 43 && ends.length === 1 && ends[0].bleedRatio < 0.2,
      JSON.stringify({ midi: onsets[0]?.midi, bleed: ends[0]?.bleedRatio, bleedMidi: ends[0]?.bleedMidi }),
    )
  }
  // 3) Sliding 1-2-3-4 up 1st string (1弦4-7 -> 1弦5-8) must stay on 1弦 instead
  //    of jumping to 2弦10-13品.
  {
    const slide1 = solveOptimalFretPath([68, 69, 70, 71, 69, 70, 71, 72])
    check(
      'sliding 1st-string crawl [68..71,69..72] stays on 1弦4-7 -> 1弦5-8 (not 2弦10-13)',
      slide1.every((p) => p?.stringIdx === 5) && slide1.map((p) => p?.fret).join(',') === '4,5,6,7,5,6,7,8',
      JSON.stringify(slide1.map((p) => (p ? `${6 - p.stringIdx}弦${p.fret}品` : null))),
    )
  }
  // 4) Steady-body pitch refinement: a pluck with a +25c attack-tension spike
  //    that settles to +5c in the steady body must report steadyCents near +5c
  //    (not stuck at the +25c onset spike), and exact offsets across E2..C5
  //    must be accurate within ±1c.
  {
    const fNom = freqOf(60) // C4
    const buf = new Float32Array(Math.round(0.8 * SR))
    const start = Math.round(0.15 * SR)
    let phase = 0
    for (let i = 0; i < Math.round(0.5 * SR); i++) {
      const t = i / SR
      // Pitch starts +25c sharp at pluck and decays exponentially to +5c steady.
      const centsNow = 5 + 20 * Math.exp(-t / 0.018)
      const f = fNom * Math.pow(2, centsNow / 1200)
      phase += (2 * Math.PI * f) / SR
      const env = Math.min(1, t / 0.002) * Math.exp(-t * 2.2)
      buf[start + i] = 0.22 * env * (Math.sin(phase) + 0.7 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase))
    }
    const { onsets, ends } = trackFreeWithFinalize(buf)
    check(
      'steadyCents removes +25c pluck-attack spike and settles to ~+5c (±2c)',
      onsets.length === 1 &&
        ends.length === 1 &&
        typeof ends[0].steadyCents === 'number' &&
        Math.abs(ends[0].steadyCents - 5) <= 2,
      JSON.stringify({ onsetCents: onsets[0]?.cents, steadyCents: ends[0]?.steadyCents }),
    )
  }
  {
    let maxErr = 0
    for (const [m, trueC] of [
      [40, -18],
      [45, 0],
      [50, 12],
      [55, -7],
      [59, 22],
      [64, -28],
      [72, 9],
    ]) {
      const f = freqOf(m) * Math.pow(2, trueC / 1200)
      const buf = new Float32Array(Math.round(0.7 * SR))
      const start = Math.round(0.12 * SR)
      for (let i = 0; i < Math.round(0.45 * SR); i++) {
        const t = i / SR
        const env = Math.min(1, t / 0.002) * Math.exp(-t * 2.2)
        buf[start + i] = 0.22 * env * (Math.sin(2 * Math.PI * f * t) + 0.8 * Math.sin(4 * Math.PI * f * t))
      }
      const { ends } = trackFreeWithFinalize(buf)
      const est = ends[0]?.steadyCents
      if (typeof est !== 'number') maxErr = 999
      else maxErr = Math.max(maxErr, Math.abs(est - trueC))
    }
    check('steadyCents accurate within ±1c across E2..C5 (-28c..+22c)', maxErr <= 1, `maxErr=${maxErr}c`)
  }
  // 5) Real-user regression: faint sympathetic open-string hum (-45dB E2,
  //    rms ~0.006) crossing noiseFloor=0.004 ~45ms before a real -16dB E3
  //    pluck must NOT swallow the real E3 into a fake E2 with bleed=1.00.
  {
    const buf = new Float32Array(Math.round(1.0 * SR))
    const fHum = freqOf(40) // E2 sympathetic whisper
    const fReal = freqOf(52) // E3 real pluck 45ms later
    const humStart = Math.round(0.15 * SR)
    const realStart = Math.round(0.195 * SR)
    for (let i = 0; i < Math.round(0.12 * SR); i++) {
      const t = i / SR
      buf[humStart + i] += 0.0075 * Math.min(1, t / 0.005) * Math.sin(2 * Math.PI * fHum * t)
    }
    for (let i = 0; i < Math.round(0.55 * SR); i++) {
      const t = i / SR
      const env = Math.min(1, t / 0.002) * Math.exp(-t * 2.5)
      buf[realStart + i] += 0.22 * env * (Math.sin(2 * Math.PI * fReal * t) + 0.8 * Math.sin(4 * Math.PI * fReal * t))
    }
    const { onsets, ends } = trackFreeWithFinalize(buf)
    const realOnset = onsets.find((o) => o.peakDb > -25)
    const realEnd = realOnset ? ends.find((e) => e.id === realOnset.id) : null
    check(
      'whisper pre-trigger rescue: -45dB E2 hum 45ms before real E3 pluck -> real E3 detected cleanly (bleed < 0.15)',
      Boolean(realOnset && realEnd) && realOnset.midi === 52 && realEnd.bleedRatio < 0.15,
      JSON.stringify({ onsets: onsets.map((o) => [o.midi, Math.round(o.peakDb)]), ends: ends.map((e) => [e.id, e.bleedRatio]) }),
    )
  }
}

console.log('== evaluateFreeSpiderCrawl: ambient ghost filter (real-user regression) ==')
{
  seqId = 0
  const normalMidis = [41, 42, 43, 44, 46, 47, 48, 49]
  const normalDbs = [-16, -17, -18, -19, -20, -17, -18, -19]
  const events = [
    // Touches before the take: -42 dB muted thud, -39 dB string graze.
    makeEvent({ midi: null, clarity: 0.5, sustainMs: 80, peakDb: -42, onsetTimeSec: 0.2, flag: 'muted' }),
    makeEvent({ midi: 41, clarity: 0.6, sustainMs: 120, peakDb: -39, onsetTimeSec: 0.6 }),
    ...normalMidis.map((midi, i) =>
      makeEvent({
        midi,
        stringIdx: i < 4 ? 0 : 1,
        fret: (i % 4) + 1,
        peakDb: normalDbs[i],
        onsetTimeSec: 1 + i * 0.5,
      }),
    ),
    // Mid-run release spike (-47 dB, 19ms) and end mouse click (-48 dB, 3ms).
    makeEvent({ midi: 47, clarity: 0.7, sustainMs: 19, peakDb: -47, onsetTimeSec: 2.75 }),
    makeEvent({ midi: null, clarity: 0.4, sustainMs: 3, peakDb: -48, onsetTimeSec: 5.0, flag: 'muted' }),
  ]
  const report = evaluateFreeSpiderCrawl(events, { targetBpm: 72 })
  check('ghost filter: touches/spike/click removed (total 8, muted 0)', report.totalNotes === 8 && report.mutedNotes === 0, JSON.stringify({ total: report.totalNotes, muted: report.mutedNotes }))
  const dynamics = report.dimensions.find((d) => d.key === 'dynamics')
  check('ghost filter: dynamics not destroyed (dynamics >= 80, levelStdDb < 3)', dynamics !== undefined && dynamics.score >= 80 && report.metrics.kind === 'spider' && report.metrics.levelStdDb !== null && report.metrics.levelStdDb < 3, JSON.stringify({ dynamics: dynamics?.score, levelStdDb: report.metrics.kind === 'spider' ? report.metrics.levelStdDb : null }))
}

console.log('== evaluateFreeSpiderCrawl: rhythm steady CV (no double-count) + sustain cap ==')
{
  // Steady 1100ms IOIs (~55 BPM) with two 2600ms string-crossing stalls:
  // rhythm must stay > 50 (never zeroed by CV + stall double-count) while
  // both stalls are still reported in coaching.
  seqId = 0
  const midis = [41, 42, 43, 44, 46, 47, 48, 49, 51, 52, 53, 54]
  const ioisMs = [1100, 1100, 1100, 2600, 1100, 1100, 1100, 2600, 1100, 1100, 1100]
  const times = [0]
  for (const ioi of ioisMs) times.push(times[times.length - 1] + ioi / 1000)
  const stallEvents = midis.map((midi, i) =>
    makeEvent({ midi, peakDb: -18, sustainMs: 600, onsetTimeSec: times[i] }),
  )
  const stallReport = evaluateFreeSpiderCrawl(stallEvents, { targetBpm: 55 })
  const timing = stallReport.dimensions.find((d) => d.key === 'timing')
  check('rhythm: steady 1100ms + 2x2600ms stalls -> timing > 50 (not zeroed)', timing !== undefined && timing.score > 50, JSON.stringify({ timing: timing?.score, detail: timing?.detail }))
  check('rhythm: steady-state ioiCvPct stays low despite stalls', stallReport.metrics.kind === 'spider' && stallReport.metrics.ioiCvPct !== null && stallReport.metrics.ioiCvPct < 5, JSON.stringify(stallReport.metrics.kind === 'spider' ? stallReport.metrics.ioiCvPct : null))
  check('rhythm: both stalls still reported in coaching', stallReport.coaching.some((c) => c.includes('节奏卡顿 2 处')), JSON.stringify(stallReport.coaching))

  // Slow tempo: 52 BPM (IOI 1150ms) with only 520ms of ring per note; the
  // sustain denominator cap (700ms) keeps avgSustainRatio >= 0.7.
  seqId = 0
  const slowEvents = [41, 42, 43, 44, 46, 47, 48, 49].map((midi, i) =>
    makeEvent({ midi, peakDb: -18, sustainMs: 520, onsetTimeSec: i * 1.15 }),
  )
  const slowReport = evaluateFreeSpiderCrawl(slowEvents, { targetBpm: 52 })
  check('slow sustain: 520ms ring at 52 BPM -> avgSustainRatio >= 0.7 (denominator capped 700ms)', slowReport.metrics.kind === 'spider' && slowReport.metrics.avgSustainRatio !== null && slowReport.metrics.avgSustainRatio >= 0.7, JSON.stringify(slowReport.metrics.kind === 'spider' ? slowReport.metrics.avgSustainRatio : null))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

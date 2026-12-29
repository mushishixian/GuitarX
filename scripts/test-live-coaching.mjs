// Live coaching (摆手引导 + 动作级纠错 + 打品/串弦反馈) unit tests:
//   node scripts/test-live-coaching.mjs
import {
  computeLiveHandCue,
  diagnoseFinalizeNoise,
  diagnoseNoteAttempt,
} from '../src/beginner/liveCoaching.ts'
import {
  LESSONS,
  OPEN_CHORDS,
  build532132Notes,
  buildChordCheckNotes,
} from '../src/beginner/lessons.ts'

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
const eqArr = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const lessonById = (id) => LESSONS.find((l) => l.id === id)
const chordByName = (name) => OPEN_CHORDS.find((c) => c.name === name)

console.log('== diagnoseNoteAttempt: match / cents warn / standby ==')
{
  const exp = { stringIdx: 4, fret: 5, midi: 64, leftFinger: 1 }
  const hit = diagnoseNoteAttempt(exp, { midi: 64, cents: 5, clarity: 0.95 })
  check('match ok', hit.kind === 'ok' && hit.reason === 'match', JSON.stringify(hit))
  check('match headline has pos + note', hit.headline.includes('2弦5品') && hit.headline.includes('E4'), hit.headline)

  const warn = diagnoseNoteAttempt(exp, { midi: 64, cents: 24, clarity: 0.95 })
  check('cents >18 warn', warn.kind === 'warn' && warn.reason === 'match_cents_warn', JSON.stringify(warn))
  check('cents warn tip mentions cents + vertical', warn.actionTip.includes('24c') && warn.actionTip.includes('垂直'), warn.actionTip)

  const sb = diagnoseNoteAttempt(exp, { midi: 64, cents: 3, clarity: 0.95 }, { standby: true })
  check('standby hit headline', sb.kind === 'ok' && sb.headline.includes('试音已对准 2弦5品'), sb.headline)
  check('standby tip starts lesson', sb.actionTip.includes('Space') && sb.actionTip.includes('跟弹学懂'), sb.actionTip)
}

console.log('== diagnoseNoteAttempt: muted (fretted + open) ==')
{
  const mutedFret = diagnoseNoteAttempt(
    { stringIdx: 4, fret: 5, midi: 64, leftFinger: 1 },
    { midi: null, cents: null, clarity: 0.3 },
  )
  check('fretted muted reason', mutedFret.kind === 'bad' && mutedFret.reason === 'muted', JSON.stringify(mutedFret))
  check(
    'fretted muted tip: thumb + finger + fret wire',
    mutedFret.actionTip.includes('拇指') && mutedFret.actionTip.includes('左1指') && mutedFret.actionTip.includes('5品') && mutedFret.actionTip.includes('品丝'),
    mutedFret.actionTip,
  )

  const mutedOpen = diagnoseNoteAttempt(
    { stringIdx: 2, fret: 0, midi: 50, leftFinger: null },
    { midi: 50, cents: 0, clarity: 0.5 },
  )
  check('open-muted (low clarity) reason', mutedOpen.reason === 'muted', JSON.stringify(mutedOpen))
  check('open muted tip: check left hand touching', mutedOpen.actionTip.includes('碰哑'), mutedOpen.actionTip)
}

console.log('== diagnoseNoteAttempt: open_not_fretted / fret_low / fret_high ==')
{
  const notFretted = diagnoseNoteAttempt(
    { stringIdx: 4, fret: 5, midi: 64, leftFinger: 1 },
    { midi: 59, cents: 0, clarity: 0.9 },
  )
  check('open_not_fretted', notFretted.reason === 'open_not_fretted' && notFretted.headline.includes('弹出空弦了'), JSON.stringify(notFretted))
  check('open_not_fretted tip presses fret', notFretted.actionTip.includes('左1指') && notFretted.actionTip.includes('2弦5品'), notFretted.actionTip)

  const low = diagnoseNoteAttempt(
    { stringIdx: 4, fret: 6, midi: 65, leftFinger: 2 },
    { midi: 64, cents: 0, clarity: 0.9 },
  )
  check('fret_low 1', low.reason === 'fret_low', JSON.stringify(low))
  check('fret_low tip right move 1', low.actionTip.includes('右移 1 格') && low.actionTip.includes('6 品'), low.actionTip)

  const high = diagnoseNoteAttempt(
    { stringIdx: 4, fret: 5, midi: 64, leftFinger: 1 },
    { midi: 66, cents: 0, clarity: 0.9 },
  )
  check('fret_high 2', high.reason === 'fret_high', JSON.stringify(high))
  check('fret_high tip left move 2', high.actionTip.includes('左移 2 格') && high.actionTip.includes('5 品'), high.actionTip)
}

console.log('== diagnoseNoteAttempt: wrong string / open string / fallback ==')
{
  // Expected 4弦2品 (52); played 3弦2品 (57): move 向上（更粗的弦） back.
  const up = diagnoseNoteAttempt(
    { stringIdx: 2, fret: 2, midi: 52, leftFinger: 1 },
    { midi: 57, cents: 0, clarity: 0.9 },
  )
  check('same fret wrong string (up)', up.reason === 'wrong_string_same_fret' && up.actionTip.includes('向上（更粗的弦）') && up.actionTip.includes('3弦'), JSON.stringify(up))

  // Expected 3弦2品 (57); played 4弦2品 (52): move 向下（更细的弦） back.
  const down = diagnoseNoteAttempt(
    { stringIdx: 3, fret: 2, midi: 57, leftFinger: 2 },
    { midi: 52, cents: 0, clarity: 0.9 },
  )
  check('same fret wrong string (down)', down.reason === 'wrong_string_same_fret' && down.actionTip.includes('向下（更细的弦）') && down.actionTip.includes('4弦'), JSON.stringify(down))

  const wrongOpen = diagnoseNoteAttempt(
    { stringIdx: 4, fret: 3, midi: 62, leftFinger: 3 },
    { midi: 55, cents: 0, clarity: 0.9 },
  )
  check('wrong open string', wrongOpen.reason === 'wrong_open_string' && wrongOpen.headline.includes('3弦'), JSON.stringify(wrongOpen))
  check('wrong open tip direction', wrongOpen.actionTip.includes('向下（更细的弦）') && wrongOpen.actionTip.includes('2弦'), wrongOpen.actionTip)

  const other = diagnoseNoteAttempt(
    { stringIdx: 0, fret: 1, midi: 41, leftFinger: 1 },
    { midi: 48, cents: 0, clarity: 0.9 },
  )
  check('fallback wrong_other', other.reason === 'wrong_other' && other.headline.includes('弹成了 C3') && other.headline.includes('偏高'), JSON.stringify(other))
}

console.log('== diagnoseFinalizeNoise: clean / buzz / bleed ==')
{
  const base = { buzzRatio: 0.02, bleedRatio: 0.02, bleedMidi: null, minBodyClarity: 0.95, clarity: 0.95 }
  check('clean -> null', diagnoseFinalizeNoise({ stringIdx: 4, fret: 5 }, base) === null)

  const buzz = diagnoseFinalizeNoise({ stringIdx: 4, fret: 5 }, { ...base, buzzRatio: 0.4 })
  check('buzz by ratio', buzz?.kind === 'buzz' && buzz.headline.includes('打品') && buzz.actionTip.includes('品丝'), JSON.stringify(buzz))

  const buzz2 = diagnoseFinalizeNoise({ stringIdx: 0, fret: 1 }, { ...base, buzzRatio: 0.1, minBodyClarity: 0.6, clarity: 0.8 })
  check('buzz by body clarity', buzz2?.kind === 'buzz', JSON.stringify(buzz2))

  const bleed = diagnoseFinalizeNoise({ stringIdx: 2, fret: 2 }, { ...base, bleedRatio: 0.5, bleedMidi: 40 })
  check('bleed', bleed?.kind === 'bleed' && bleed.headline.includes('E2') && bleed.actionTip.includes('止音'), JSON.stringify(bleed))
}

console.log('== computeLiveHandCue: open strings + single-string keep fingers ==')
{
  const openLesson = lessonById('s0-open-check')
  const openCue = computeLiveHandCue({ lesson: openLesson, activeNotes: openLesson.notes, cursorIdx: 0 })
  check('open lesson positionTag', openCue.positionTag.includes('空弦'), openCue.positionTag)
  check('open lesson no keep fingers', eqArr(openCue.leftKeepFingers, []), JSON.stringify(openCue.leftKeepFingers))
  check('open lesson left action', openCue.leftAction.includes('空弦'), openCue.leftAction)

  const single = lessonById('s1-single-string')
  const at = (i) => computeLiveHandCue({ lesson: single, activeNotes: single.notes, cursorIdx: i })
  check('single f5 keep []', eqArr(at(0).leftKeepFingers, []), JSON.stringify(at(0).leftKeepFingers))
  check('single f6 keep [1]', eqArr(at(1).leftKeepFingers, [1]), JSON.stringify(at(1).leftKeepFingers))
  check('single f7 keep [1,2]', eqArr(at(2).leftKeepFingers, [1, 2]), JSON.stringify(at(2).leftKeepFingers))
  check('single f8 keep [1,2,3]', eqArr(at(3).leftKeepFingers, [1, 2, 3]), JSON.stringify(at(3).leftKeepFingers))
  check('single f8 left says keep', at(3).leftAction.includes('保留') && at(3).leftAction.includes('不抬'), at(3).leftAction)
  check('single position 5-8', at(0).positionTag.includes('5–8品'), at(0).positionTag)
  check('single right finger m', at(1).rightAction.includes('m指') && at(1).rightAction.includes('2弦'), at(1).rightAction)
}

console.log('== computeLiveHandCue: cross-string next preview ==')
{
  const two = lessonById('s1-two-string')
  const cue = computeLiveHandCue({ lesson: two, activeNotes: two.notes, cursorIdx: 3 })
  check('cross-string preview', cue.nextPreview.includes('准备换到 1弦') && cue.nextPreview.includes('1弦5品'), cue.nextPreview)
}

console.log('== computeLiveHandCue: chord_check Em ==')
{
  const emLesson = lessonById('s2-chord-em')
  const notes = buildChordCheckNotes(['Em'])
  const cue = computeLiveHandCue({
    lesson: emLesson,
    activeNotes: notes,
    cursorIdx: 1, // 5弦2品
    activeChord: chordByName('Em'),
  })
  check('Em keep fingers [2,3]', eqArr(cue.leftKeepFingers, [2, 3]), JSON.stringify(cue.leftKeepFingers))
  check('Em left lists fingering', cue.leftAction.includes('2指按5弦2品') && cue.leftAction.includes('3指按4弦2品'), cue.leftAction)
  check('Em right slow-pluck 5弦', cue.rightAction.includes('慢拨') && cue.rightAction.includes('5弦'), cue.rightAction)
  check('Em next is 4弦', cue.nextPreview.includes('下一根') && cue.nextPreview.includes('4弦'), cue.nextPreview)
}

console.log('== computeLiveHandCue: Am<->C keep fingers + strum directions ==')
{
  const sw = lessonById('s2-switch-am-c')
  const cue = computeLiveHandCue({
    lesson: sw,
    activeNotes: [],
    cursorIdx: 0,
    switchTargetChord: chordByName('Am'),
    switchNextChord: chordByName('C'),
    anchorStrings: [2, 4],
  })
  check('Am<->C keep [1,2]', eqArr(cue.leftKeepFingers, [1, 2]), JSON.stringify(cue.leftKeepFingers))
  check('Am<->C left says pin keep fingers', cue.leftAction.includes('保留 1/2') && cue.leftAction.includes('钉住不动'), cue.leftAction)
  check('Am<->C right starts at root 5弦', cue.rightAction.includes('5弦根音'), cue.rightAction)
  check('Am<->C next previews C', cue.nextPreview.includes('C'), cue.nextPreview)

  const strumLesson = lessonById('s3-strum-quarter')
  const dCue = computeLiveHandCue({
    lesson: strumLesson,
    activeNotes: [],
    cursorIdx: 0,
    activeChord: chordByName('Em'),
    activeStrum: { beat: 0, dir: 'D', barIdx: 0, chordName: 'Em' },
    nextStrum: { beat: 1, dir: 'D', barIdx: 0, chordName: 'Am' },
  })
  check('strum down prompt', dCue.rightAction.includes('下扫 ↓') && dCue.rightAction.includes('6弦根音'), dCue.rightAction)
  check('strum next chord-change prompt', dCue.nextPreview.includes('换 Am') && dCue.nextPreview.includes('提前松指'), dCue.nextPreview)

  const uCue = computeLiveHandCue({
    lesson: strumLesson,
    activeNotes: [],
    cursorIdx: 0,
    activeChord: chordByName('Em'),
    activeStrum: { beat: 0, dir: 'U', barIdx: 0, chordName: 'Em' },
    nextStrum: null,
  })
  check('strum up prompt', uCue.rightAction.includes('上扫 ↑') && uCue.rightAction.includes('1–3'), uCue.rightAction)
}

console.log('== computeLiveHandCue: arpeggio chord held ==')
{
  const arpLesson = lessonById('s3-arp-53231323')
  const notes = build532132Notes('C', true)
  const cue = computeLiveHandCue({
    lesson: arpLesson,
    activeNotes: notes,
    cursorIdx: 0,
    activeChord: chordByName('C'),
  })
  check('arp C keep [1,2,3]', eqArr(cue.leftKeepFingers, [1, 2, 3]), JSON.stringify(cue.leftKeepFingers))
  check('arp left says hold C', cue.leftAction.includes('按住 C 和弦不动'), cue.leftAction)
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

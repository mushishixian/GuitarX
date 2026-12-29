/**
 * Live hand-placement coaching + action-level error diagnosis for beginner
 * lessons. Pure TypeScript (only relative `.ts` imports, no DOM / storage),
 * so it is fully unit-testable in Node.
 *
 * Borrowed from mature beginner methods (JustinGuitar anchor/keep fingers,
 * Yousician/Rocksmith directional fingering correction): every diagnosis is
 * translated into a physical action the learner can do right now — move the
 * finger left/right by N frets, shift the picking hand up/down by N strings,
 * keep fingers pinned, etc.
 */
import {
  OPEN_CHORDS,
  OPEN_MIDI,
  leftFingerFor,
  midiToNoteName,
  type ChordShape,
  type Lesson,
  type PracticeNote,
  type StrumBeat,
} from './lessons.ts'

export type NoteDiagnosisReason =
  | 'match'
  | 'match_cents_warn'
  | 'muted'
  | 'open_not_fretted'
  | 'fret_low'
  | 'fret_high'
  | 'wrong_string_same_fret'
  | 'wrong_open_string'
  | 'wrong_other'

export interface NoteAttemptDiagnosis {
  kind: 'ok' | 'warn' | 'bad'
  reason: NoteDiagnosisReason
  headline: string
  actionTip: string
}

export interface ExpectedNoteLike {
  stringIdx: number
  fret: number
  midi: number
  leftFinger: number | null
  finger?: string
}

export interface DetectedNoteLike {
  midi: number | null
  cents: number | null
  clarity: number
  passCents?: number
}

/** Nearest string (by index distance) in `candidates` to `expectedIdx`. */
function nearestString(candidates: number[], expectedIdx: number): number | null {
  if (candidates.length === 0) return null
  return candidates.reduce((best, s) =>
    Math.abs(s - expectedIdx) < Math.abs(best - expectedIdx) ? s : best,
  candidates[0])
}

export function diagnoseNoteAttempt(
  expected: ExpectedNoteLike,
  detected: DetectedNoteLike,
  options?: { standby?: boolean },
): NoteAttemptDiagnosis {
  const passCents = detected.passCents ?? 35
  const strNo = 6 - expected.stringIdx
  const pos = expected.fret === 0 ? `${strNo}弦空弦` : `${strNo}弦${expected.fret}品`
  const lfText = expected.leftFinger ? `左${expected.leftFinger}指` : '左手'
  const standby = options?.standby === true

  // 1. Muted / not sounded.
  if (detected.midi === null || detected.clarity < 0.72) {
    if (expected.fret === 0) {
      return {
        kind: 'bad',
        reason: 'muted',
        headline: `⚠ ${pos} 闷音了`,
        actionTip: `检查左手是否无意碰哑 ${pos} —— 左手离开这根弦，只用右手把它拨亮再拨`,
      }
    }
    return {
      kind: 'bad',
      reason: 'muted',
      headline: `⚠ ${pos} 没按响（闷音）`,
      actionTip: `拇指抵住琴颈背面正中，${lfText} 指尖垂直立起贴近 ${expected.fret}品品格右端、紧贴靠琴体一侧品丝内侧按实再拨`,
    }
  }

  const detectedMidi: number = detected.midi
  const cents = detected.cents ?? 0

  // 2. Pitch match.
  if (detectedMidi === expected.midi && Math.abs(cents) <= passCents) {
    if (detected.cents !== null && Math.abs(detected.cents) > 18) {
      const signed = `${detected.cents > 0 ? '+' : ''}${Math.round(detected.cents)}c`
      const dir = detected.cents > 0 ? '偏高' : '偏低'
      return {
        kind: 'warn',
        reason: 'match_cents_warn',
        headline: `✓ ${pos} 命中，但音准${dir} ${signed}`,
        actionTip: `音准${dir} ${signed}：垂直按弦别把弦推弯，指尖立起轻压就够了`,
      }
    }
    if (standby) {
      return {
        kind: 'ok',
        reason: 'match',
        headline: `✓ 试音已对准 ${pos}`,
        actionTip: '手型到位！按 Space 或点「跟弹学懂」正式开始',
      }
    }
    const centsText =
      detected.cents !== null ? ` (${detected.cents > 0 ? '+' : ''}${Math.round(detected.cents)}c)` : ''
    return {
      kind: 'ok',
      reason: 'match',
      headline: `✓ ${pos} ${midiToNoteName(expected.midi)}${centsText}`,
      actionTip: '',
    }
  }

  // 3. Same string but not fretted (rang open).
  if (expected.fret > 0 && detectedMidi === OPEN_MIDI[expected.stringIdx]) {
    return {
      kind: 'bad',
      reason: 'open_not_fretted',
      headline: `弹出空弦了：要按 ${pos}`,
      actionTip: `左手还没按下去 → 用 ${lfText} 按实 ${pos} 再拨`,
    }
  }

  const diff = detectedMidi - expected.midi

  // 4. Same string, off by 1–3 frets.
  if (
    expected.fret > 0 &&
    Math.abs(diff) >= 1 &&
    Math.abs(diff) <= 3 &&
    expected.fret + diff >= 1 &&
    expected.fret + diff <= 15
  ) {
    if (diff < 0) {
      return {
        kind: 'bad',
        reason: 'fret_low',
        headline: `按偏左了 ${-diff} 品：按成 ${expected.fret + diff} 品了`,
        actionTip: `${lfText} 往琴体方向右移 ${-diff} 格到 ${expected.fret} 品再拨`,
      }
    }
    return {
      kind: 'bad',
      reason: 'fret_high',
      headline: `按偏右了 ${diff} 品：按成 ${expected.fret + diff} 品了`,
      actionTip: `${lfText} 往琴头方向左移 ${diff} 格到 ${expected.fret} 品再拨`,
    }
  }

  // 5. Same fret, wrong string.
  const sameFretCandidates: number[] = []
  for (let s = 0; s <= 5; s++) {
    if (s !== expected.stringIdx && OPEN_MIDI[s] + expected.fret === detectedMidi) {
      sameFretCandidates.push(s)
    }
  }
  const sameFretString = nearestString(sameFretCandidates, expected.stringIdx)
  if (sameFretString !== null) {
    const direction =
      sameFretString > expected.stringIdx ? '向上（更粗的弦）' : '向下（更细的弦）'
    return {
      kind: 'bad',
      reason: 'wrong_string_same_fret',
      headline: `拨错弦了：拨到 ${6 - sameFretString}弦了，要 ${pos}`,
      actionTip: `拨到 ${6 - sameFretString}弦了 → 往${direction}移 ${Math.abs(sameFretString - expected.stringIdx)} 根到 ${strNo}弦再拨`,
    }
  }

  // 6. Wrong open string nearby.
  const openCandidates: number[] = []
  for (let s = 0; s <= 5; s++) {
    if (s !== expected.stringIdx && OPEN_MIDI[s] === detectedMidi) {
      openCandidates.push(s)
    }
  }
  const openString = nearestString(openCandidates, expected.stringIdx)
  if (openString !== null) {
    const direction = openString > expected.stringIdx ? '向上（更粗的弦）' : '向下（更细的弦）'
    const fretHint =
      expected.fret === 0 ? '这根是空弦，左手不用按' : `左手 ${lfText} 按实 ${pos}`
    return {
      kind: 'bad',
      reason: 'wrong_open_string',
      headline: `误拨邻近空弦 ${6 - openString}弦了，要 ${pos}`,
      actionTip: `往${direction}移 ${Math.abs(openString - expected.stringIdx)} 根到 ${strNo}弦，${fretHint}再拨`,
    }
  }

  // 7. Fallback.
  return {
    kind: 'bad',
    reason: 'wrong_other',
    headline: `弹成了 ${midiToNoteName(detectedMidi)}（${diff < 0 ? '偏低' : '偏高'}），要 ${pos} ${midiToNoteName(expected.midi)}`,
    actionTip: `回到 ${pos}：${lfText} 找准位置，右手拨准 ${strNo}弦再拨一次`,
  }
}

export interface FinalizeNoiseLike {
  buzzRatio: number
  bleedRatio: number
  bleedMidi: number | null
  minBodyClarity: number
  clarity: number
}

export function diagnoseFinalizeNoise(
  expected: { stringIdx: number; fret: number },
  fin: FinalizeNoiseLike,
): { kind: 'buzz' | 'bleed'; headline: string; actionTip: string } | null {
  const strNo = 6 - expected.stringIdx
  const pos = expected.fret === 0 ? `${strNo}弦空弦` : `${strNo}弦${expected.fret}品`

  if (fin.buzzRatio >= 0.25 || (fin.minBodyClarity < 0.72 && fin.clarity < 0.84)) {
    return {
      kind: 'buzz',
      headline: `⚠ ${pos}轻微打品`,
      actionTip: '指尖往品格右端、靠琴体一侧品丝内侧挪 2–3mm 并垂直按实再拨',
    }
  }
  if (fin.bleedRatio >= 0.3) {
    const bleedName = fin.bleedMidi !== null ? midiToNoteName(fin.bleedMidi) : '邻弦'
    return {
      kind: 'bleed',
      headline: `⚠ ${pos}带出 ${bleedName} 串弦余音`,
      actionTip: '换弦时右手轻靠已弹过的低音弦止音，别让邻弦跟着响',
    }
  }
  return null
}

// ─────────────────────────────────────────────────────────────────────────────
// Live hand cue (此刻摆手指令)
// ─────────────────────────────────────────────────────────────────────────────

export interface LiveHandCue {
  positionTag: string
  leftAction: string
  leftKeepFingers: number[]
  rightAction: string
  nextPreview: string
  postureReminder: string
}

export interface LiveHandCueInput {
  lesson: Lesson
  activeNotes: PracticeNote[]
  cursorIdx: number
  activeChord?: ChordShape | null
  activeStrum?: StrumBeat | null
  nextStrum?: StrumBeat | null
  switchTargetChord?: ChordShape | null
  switchNextChord?: ChordShape | null
  anchorStrings?: number[] | null
  /** Optional explicit switch target index (0/1) when switchTargetChord is not passed. */
  switchTargetIdx?: 0 | 1
}

const POSTURE = '拇指抵琴颈背面正中 · 手腕放松，指尖垂直立起贴品格右端紧贴靠琴体一侧品丝内侧'

function barOf(note: PracticeNote, idx: number): number {
  return note.barIdx ?? Math.floor(idx / 4)
}

function uniqueSorted(nums: number[]): number[] {
  return [...new Set(nums)].sort((a, b) => a - b)
}

function chordFingers(chord: ChordShape): number[] {
  return uniqueSorted(chord.fingers.filter((f): f is number => f !== null))
}

/** Human-readable per-finger chord fingering, e.g. "1指按2弦1品 · 2指按4弦2品". */
function describeChordFingers(chord: ChordShape): string {
  const parts: string[] = []
  chord.frets.forEach((fret, s) => {
    if (fret === null || fret === 0) return
    const finger = chord.fingers[s]
    if (finger === null || finger === undefined) return
    parts.push(`${finger}指按${6 - s}弦${fret}品`)
  })
  return parts.join(' · ')
}

function positionTagForNotes(notes: PracticeNote[]): string {
  const fretted = notes.filter((n) => n.fret > 0).map((n) => n.fret)
  if (fretted.length === 0) return '全空弦把位 · 左手不按'
  const min = Math.min(...fretted)
  const max = Math.max(...fretted)
  if (max <= 3) return '1–3品第一把位'
  if (min >= 5 && max <= 8) return '5–8品中把位'
  if (min >= 9) return '9–12品高把位'
  return `${min}–${max}品把位`
}

function positionTagForChord(): string {
  return '1–3品第一把位 · 开放和弦'
}

function rightFingerLabel(finger: string | undefined, strNo: number): string {
  switch (finger) {
    case 'p':
      return `右 p指(拇指)向下拨 ${strNo}弦`
    case 'i':
      return `右 i指(食指)轻勾 ${strNo}弦`
    case 'm':
      return `右 m指(中指)轻勾 ${strNo}弦`
    case 'a':
      return `右 a指(无名指)轻勾 ${strNo}弦`
    default:
      return `右手拨 ${strNo}弦`
  }
}

function findChord(name: string | undefined | null): ChordShape | null {
  if (!name) return null
  return OPEN_CHORDS.find((c) => c.name === name) ?? null
}

function describeNoteForPreview(note: PracticeNote, notes: PracticeNote[]): string {
  const strNo = 6 - note.stringIdx
  const pos = note.fret === 0 ? `${strNo}弦空弦` : `${strNo}弦${note.fret}品`
  const lf = leftFingerFor(note, notes)
  const lfText = lf ? `左${lf}指` : ''
  const rf = note.finger ? `右${note.finger}指` : ''
  return [pos, lfText, rf].filter(Boolean).join(' ')
}

export function computeLiveHandCue(input: LiveHandCueInput): LiveHandCue {
  const { lesson, activeNotes } = input
  const cursorIdx =
    activeNotes.length > 0
      ? Math.max(0, Math.min(input.cursorIdx, activeNotes.length - 1))
      : Math.max(0, input.cursorIdx)
  const curNote: PracticeNote | undefined = activeNotes[cursorIdx]
  const nextNote: PracticeNote | undefined = activeNotes[cursorIdx + 1]

  // ── chord_switch ──────────────────────────────────────────────────────────
  if (lesson.kind === 'chord_switch') {
    let target: ChordShape | null = input.switchTargetChord ?? null
    let next: ChordShape | null = input.switchNextChord ?? null
    if (!target && lesson.switchPair) {
      const idx = input.switchTargetIdx ?? 0
      target = findChord(lesson.switchPair[idx])
      next = findChord(lesson.switchPair[idx === 0 ? 1 : 0])
    }
    const targetChord = target ?? input.activeChord ?? null
    let keep: number[] = []
    if (targetChord && input.anchorStrings && input.anchorStrings.length > 0) {
      const fingers = input.anchorStrings
        .map((s) => targetChord.fingers[s])
        .filter((f): f is number => f !== null && f !== undefined)
      keep = uniqueSorted(fingers)
    }
    const fingering = targetChord ? describeChordFingers(targetChord) : ''
    const keepText =
      keep.length > 0
        ? `保留 ${keep.join('/')} 指钉住不动（${keep.map((f) => `左${f}指`).join('、')}按住不抬，只移动其它手指）`
        : '手指在空中先摆好完整手型，再一起落下按实'
    const rootStrNo = targetChord ? 6 - targetChord.rootString : 5
    return {
      positionTag: positionTagForChord(),
      leftAction: targetChord
        ? `按 ${targetChord.name}：${fingering}。${keepText}`
        : `按当前目标和弦。${keepText}`,
      leftKeepFingers: keep,
      rightAction: `右手从 ${rootStrNo}弦根音开始下扫 ↓，把整个和弦扫响`,
      nextPreview: next
        ? `下一拍切到 ${next.name}：提前想好 ${next.name} 手型，扫完${keep.length > 0 ? '保留指不动、只挪其它指' : '立刻换手型'}`
        : '扫响后准备切到下一个和弦',
      postureReminder: POSTURE,
    }
  }

  // ── strum ─────────────────────────────────────────────────────────────────
  if (lesson.kind === 'strum') {
    const activeStrum = input.activeStrum ?? null
    const chord =
      input.activeChord ?? findChord(activeStrum?.chordName) ?? findChord(lesson.progression?.[0])
    const keep = chord ? chordFingers(chord) : []
    const fingering = chord ? describeChordFingers(chord) : ''
    let rightAction = '右手按节拍扫弦'
    if (chord && activeStrum) {
      if (activeStrum.dir === 'D') {
        const rootStrNo = 6 - chord.rootString
        const mutedStrs: string[] = []
        if (chord.frets[0] === null) mutedStrs.push('6弦')
        if (chord.frets[1] === null) mutedStrs.push('5弦')
        const avoid = mutedStrs.length > 0 ? `，从根音开始扫、避开 ${mutedStrs.join('/')}（×不弹）` : ''
        rightAction = `下扫 ↓：从 ${rootStrNo}弦根音扫向 1弦${avoid}`
      } else {
        rightAction = '上扫 ↑：手腕轻拂 1–3 高音弦，别碰低音弦'
      }
    }
    let nextPreview = '下一拍继续当前和弦律动'
    const nextStrum = input.nextStrum ?? null
    if (nextStrum) {
      if (activeStrum && nextStrum.chordName !== activeStrum.chordName) {
        nextPreview = `下一拍换 ${nextStrum.chordName}：提前松指准备换 ${nextStrum.chordName} 和弦，手腕别停`
      } else {
        nextPreview = `下一拍 ${nextStrum.dir === 'U' ? '上扫 ↑' : '下扫 ↓'} ${nextStrum.chordName}`
      }
    }
    return {
      positionTag: positionTagForChord(),
      leftAction: chord
        ? `按住 ${chord.name} 不动：${fingering}（左手别松）`
        : '按住当前和弦不动',
      leftKeepFingers: keep,
      rightAction,
      nextPreview,
      postureReminder: POSTURE,
    }
  }

  // ── chord_check ───────────────────────────────────────────────────────────
  if (lesson.kind === 'chord_check') {
    const chord =
      input.activeChord ?? findChord(curNote?.chordName) ?? findChord(lesson.chordNames?.[0])
    const keep = chord ? chordFingers(chord) : []
    const fingering = chord ? describeChordFingers(chord) : ''
    let curDesc = ''
    if (curNote) {
      const strNo = 6 - curNote.stringIdx
      if (curNote.fret === 0) {
        curDesc = `当前验 ${strNo}弦空弦：左手别碰哑这根弦，拨亮它`
      } else {
        const lf = leftFingerFor(curNote, activeNotes)
        curDesc = `当前验 ${strNo}弦${curNote.fret}品${lf ? `（左${lf}指）` : ''}：慢拨听是否清晰不闷`
      }
    }
    let nextPreview = '下一根逐弦验完收尾停稳'
    if (nextNote) {
      const nStrNo = 6 - nextNote.stringIdx
      const sameChord = !nextNote.chordName || nextNote.chordName === curNote?.chordName
      nextPreview = sameChord
        ? `下一根拨 ${nStrNo}弦${nextNote.fret === 0 ? '空弦' : `${nextNote.fret}品`}`
        : `下一根进入 ${nextNote.chordName} 的 ${nStrNo}弦，提前换好手型`
    }
    return {
      positionTag: positionTagForChord(),
      leftAction: chord
        ? `按住 ${chord.name} 整个和弦不动：${fingering}。${curDesc}`
        : curDesc || '按住和弦不动',
      leftKeepFingers: keep,
      rightAction: curNote
        ? `右手慢拨 ${6 - curNote.stringIdx}弦这根，听是否清晰不闷`
        : '右手慢拨当前弦，听是否清晰不闷',
      nextPreview,
      postureReminder: POSTURE,
    }
  }

  // ── single_note / arpeggio ────────────────────────────────────────────────
  const positionTag = positionTagForNotes(activeNotes)
  if (!curNote) {
    return {
      positionTag,
      leftAction: '左手放松待命',
      leftKeepFingers: [],
      rightAction: '右手待命，准备拨响第一个音',
      nextPreview: '',
      postureReminder: POSTURE,
    }
  }

  const strNo = 6 - curNote.stringIdx
  const curLf = leftFingerFor(curNote, activeNotes)
  const chord = input.activeChord ?? findChord(curNote.chordName)

  let leftKeepFingers: number[] = []
  let leftAction: string
  if (chord) {
    leftKeepFingers = chordFingers(chord)
    const fingering = describeChordFingers(chord)
    const fingerList = leftKeepFingers.map((f) => `左${f}指`).join('、')
    const curPos =
      curNote.fret === 0 ? `${strNo}弦空弦` : `${strNo}弦${curNote.fret}品`
    leftAction = `按住 ${chord.name} 和弦不动（${fingerList}：${fingering}），当前拨 ${curPos}`
  } else if (curNote.fret === 0) {
    leftAction = `左手不按：拨 ${strNo}弦空弦，别碰哑这根弦`
  } else {
    // Keep-finger walkback: same bar + same string, consecutively ascending frets.
    const keep: number[] = []
    let expectedFret = curNote.fret
    const curBar = barOf(curNote, cursorIdx)
    for (let j = cursorIdx - 1; j >= 0; j--) {
      const prev = activeNotes[j]
      if (prev.stringIdx !== curNote.stringIdx) break
      if (barOf(prev, j) !== curBar) break
      if (prev.fret !== expectedFret - 1 || prev.fret <= 0) break
      const pf = leftFingerFor(prev, activeNotes)
      if (pf !== null) keep.push(pf)
      expectedFret = prev.fret
    }
    keep.sort((a, b) => a - b)
    leftKeepFingers = keep
    const lfText = curLf ? `左${curLf}指` : '左手'
    leftAction =
      keep.length > 0
        ? `${lfText}按实 ${strNo}弦${curNote.fret}品（贴品格右端垂直按，紧贴靠琴体一侧品丝内侧），前面 ${keep.join('/')}指保留不抬、钉住别动`
        : `${lfText}按实 ${strNo}弦${curNote.fret}品（指尖垂直立起、贴品格右端紧贴靠琴体一侧品丝内侧）`
  }

  const rightAction = rightFingerLabel(curNote.finger, strNo)

  let nextPreview = '这是最后一个音，拨完收尾停稳'
  if (nextNote) {
    const nStrNo = 6 - nextNote.stringIdx
    const desc = describeNoteForPreview(nextNote, activeNotes)
    nextPreview =
      nextNote.stringIdx !== curNote.stringIdx
        ? `下一拍：${desc} —— 准备换到 ${nStrNo}弦`
        : `下一拍：${desc}`
  }

  return {
    positionTag,
    leftAction,
    leftKeepFingers,
    rightAction,
    nextPreview,
    postureReminder: POSTURE,
  }
}

/**
 * Lesson definitions, open chords, scale generators, Spider Walk (爬格子)
 * patterns, 53231323 / 532132 fingerpicking presets, chord checks,
 * chord switching drills, and strumming patterns.
 * Pure TypeScript (no DOM imports).
 */
import { scalePitchClasses } from '../music/theory.ts'

export const OPEN_MIDI = [40, 45, 50, 55, 59, 64] as const // 6弦 E2 .. 1弦 E4
export const DISPLAY_LABELS = ['e', 'B', 'G', 'D', 'A', 'E'] as const // top 1弦 -> bottom 6弦
export const PATTERN_STARTS = [5, 8, 10, 12, 3] as const
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

export function midiToNoteName(midi: number): string {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
}

export function midiToPcName(midi: number): string {
  return NOTE_NAMES[((midi % 12) + 12) % 12]
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

export const SCALES = [
  { id: 'pent', label: '五声音阶', name: 'A小调五声音阶', tonalName: 'A minor pentatonic' },
  { id: 'major', label: '自然大调', name: 'A自然大调', tonalName: 'A major' },
  { id: 'minor', label: '自然小调', name: 'A自然小调', tonalName: 'A minor' },
  { id: 'blues', label: '布鲁斯', name: 'A布鲁斯音阶', tonalName: 'A blues' },
].map((s) => ({ ...s, pcs: scalePitchClasses(s.tonalName) }))

export type ScaleId = (typeof SCALES)[number]['id']
export type PracticeMode = 'follow' | 'speed' | 'sight'
export type EvalKind = 'spider' | 'f532132'
export type LessonKind = 'single_note' | 'chord_check' | 'chord_switch' | 'arpeggio' | 'strum'
export type TravisStepId = 'step1' | 'step2' | 'step3'

export interface PracticeNote {
  midi: number
  fret: number
  /** 0 = 6弦 (low E) ... 5 = 1弦 (high E) */
  stringIdx: number
  /** right-hand finger: p (thumb), i, m, a */
  finger?: string
  /** beat offset within the loop (quarter = 1) */
  beat?: number
  voice?: 'bass' | 'treble'
  accent?: boolean
  /** explicit left-hand finger 1-4 */
  leftFinger?: number
  /** bar index for multi-bar exercises */
  barIdx?: number
  /** chord symbol for chord-change evaluation */
  chordName?: string
  /** display slot label e.g. '5', '3', '2', '1' */
  slotLabel?: string
}

export interface StrumBeat {
  beat: number
  dir: 'D' | 'U'
  accent?: boolean
  barIdx: number
  chordName: string
}

export function beatOf(note: PracticeNote, idx: number): number {
  return note.beat ?? idx * 0.5
}

export function leftFingerFor(note: PracticeNote, notes: PracticeNote[]): number | null {
  if (note.leftFinger !== undefined) return note.leftFinger
  if (note.fret === 0) return null
  const fretted = notes.filter((x) => x.fret > 0)
  const positionStart = fretted.length ? Math.min(...fretted.map((x) => x.fret)) : 0
  return Math.min(4, Math.max(1, note.fret - positionStart + 1))
}

export interface ChordShape {
  name: string
  /** frets indexed by stringIdx (0 = 6弦 low E), null = muted */
  frets: Array<number | null>
  fingers: Array<number | null>
  /** root string index for bass thumb (0 = 6弦, 1 = 5弦, 2 = 4弦) */
  rootString: number
}

export const OPEN_CHORDS: ChordShape[] = [
  { name: 'Em', frets: [0, 2, 2, 0, 0, 0], fingers: [null, 2, 3, null, null, null], rootString: 0 },
  { name: 'Am', frets: [null, 0, 2, 2, 1, 0], fingers: [null, null, 2, 3, 1, null], rootString: 1 },
  { name: 'C', frets: [null, 3, 2, 0, 1, 0], fingers: [null, 3, 2, null, 1, null], rootString: 1 },
  { name: 'G', frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, null, null, null, 3], rootString: 0 },
  { name: 'D', frets: [null, null, 0, 2, 3, 2], fingers: [null, null, null, 1, 3, 2], rootString: 2 },
  { name: 'Dm', frets: [null, null, 0, 2, 3, 1], fingers: [null, null, null, 2, 3, 1], rootString: 2 },
]

export type ArpPatternId = 'pima' | 'waltz' | 'travis'

export const ARP_PATTERNS: Array<{ id: ArpPatternId; label: string; beatsPerBar: number }> = [
  { id: 'pima', label: '分解 p-i-m-a（4/4）', beatsPerBar: 4 },
  { id: 'waltz', label: '华尔兹（3/4）', beatsPerBar: 3 },
  { id: 'travis', label: 'Travis 交替低音（4/4）', beatsPerBar: 4 },
]

// ── Spider Walk (爬格子) patterns ────────────────────────────────────────────
export type SpiderPatternId =
  | '1234-up'
  | '1234-round'
  | '4321-down'
  | '1324-cross'
  | '1423-pinky'
  | '1243-ring-pinky'
  | '2341-offset'

export interface SpiderPatternDef {
  id: SpiderPatternId
  label: string
  shortLabel: string
  desc: string
  order: readonly number[]
  strings: readonly number[]
}

export const SPIDER_PATTERNS: SpiderPatternDef[] = [
  {
    id: '1234-up',
    label: '1-2-3-4 顺序上行',
    shortLabel: '1-2-3-4 上行',
    desc: '6弦 → 1弦，重点检查基础节奏均匀度、小指力度与换弦卡顿',
    order: [1, 2, 3, 4],
    strings: [0, 1, 2, 3, 4, 5],
  },
  {
    id: '1234-round',
    label: '1-2-3-4 完整往返',
    shortLabel: '1-2-3-4 往返',
    desc: '6弦 → 1弦 → 6弦（倒序回落），完整耐力与稳定性评估',
    order: [1, 2, 3, 4],
    strings: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0],
  },
  {
    id: '4321-down',
    label: '4-3-2-1 倒序下行',
    shortLabel: '4-3-2-1 下行',
    desc: '1弦 → 6弦，考验小指领头落弦的准确度与抬指连贯度',
    order: [4, 3, 2, 1],
    strings: [5, 4, 3, 2, 1, 0],
  },
  {
    id: '1324-cross',
    label: '1-3-2-4 跨指强化',
    shortLabel: '1-3-2-4 跨指',
    desc: '打破顺指惯性，专测无名指与中指独立性',
    order: [1, 3, 2, 4],
    strings: [0, 1, 2, 3, 4, 5],
  },
  {
    id: '1423-pinky',
    label: '1-4-2-3 小指强化',
    shortLabel: '1-4-2-3 小指',
    desc: '高频拉扯小指跨度，专测 4指 延迟与力度衰减',
    order: [1, 4, 2, 3],
    strings: [0, 1, 2, 3, 4, 5],
  },
  {
    id: '1243-ring-pinky',
    label: '1-2-4-3 弱指分离',
    shortLabel: '1-2-4-3 弱指',
    desc: '专项训练无名指与小指的独立切换，避免粘连打品',
    order: [1, 2, 4, 3],
    strings: [0, 1, 2, 3, 4, 5],
  },
  {
    id: '2341-offset',
    label: '2-3-4-1 错位起手',
    shortLabel: '2-3-4-1 错位',
    desc: '由中指起手、食指收尾，打破固定首拍依赖与换弦惯性',
    order: [2, 3, 4, 1],
    strings: [0, 1, 2, 3, 4, 5],
  },
]

export function buildSpiderNotes(
  patternId: SpiderPatternId,
  startFret: number,
  subdivision: 'quarter' | 'eighth',
  customStrings?: readonly number[],
  options?: { fullNeck?: boolean },
): PracticeNote[] {
  const def = SPIDER_PATTERNS.find((p) => p.id === patternId) ?? SPIDER_PATTERNS[0]
  const beatStep = subdivision === 'eighth' ? 0.5 : 1
  const out: PracticeNote[] = []
  let idx = 0

  if (options?.fullNeck) {
    let fullStrings: readonly number[]
    if (customStrings && customStrings.length > 0) {
      fullStrings =
        patternId === '4321-down' ? [...customStrings].sort((a, b) => b - a) : customStrings
    } else if (patternId === '1234-round') {
      // Snake full-neck keeps only the forward string pass per position.
      fullStrings = def.strings.slice(0, 6)
    } else {
      fullStrings = def.strings
    }
    const positions = patternId === '4321-down' ? [9, 5, 1] : [1, 5, 9]
    let barIdx = 0
    positions.forEach((posStartFret, posIdx) => {
      const fingers =
        patternId === '1234-round' ? (posIdx === 1 ? [4, 3, 2, 1] : [1, 2, 3, 4]) : def.order
      fullStrings.forEach((stringIdx) => {
        fingers.forEach((leftFinger, j) => {
          const fret = posStartFret + (leftFinger - 1)
          out.push({
            midi: OPEN_MIDI[stringIdx] + fret,
            fret,
            stringIdx,
            leftFinger,
            finger: idx % 2 === 0 ? 'i' : 'm',
            beat: idx * beatStep,
            voice: stringIdx <= 2 ? 'bass' : 'treble',
            accent: j === 0,
            barIdx,
            slotLabel: `${leftFinger}`,
          })
          idx++
        })
        barIdx++
      })
    })
    return out
  }

  let strings: readonly number[] = def.strings
  let roundFlipIdx = 6
  if (customStrings && customStrings.length > 0) {
    if (patternId === '1234-round') {
      strings = [...customStrings, ...customStrings.slice(0, -1).reverse()]
      roundFlipIdx = customStrings.length
    } else if (patternId === '4321-down') {
      strings = [...customStrings].sort((a, b) => b - a)
    } else {
      strings = customStrings
    }
  }
  strings.forEach((stringIdx, barIdx) => {
    const descending = patternId === '1234-round' && barIdx >= roundFlipIdx
    const fingers = descending ? [4, 3, 2, 1] : def.order
    fingers.forEach((leftFinger, j) => {
      const fret = startFret + (leftFinger - 1)
      out.push({
        midi: OPEN_MIDI[stringIdx] + fret,
        fret,
        stringIdx,
        leftFinger,
        finger: idx % 2 === 0 ? 'i' : 'm',
        beat: idx * beatStep,
        voice: stringIdx <= 2 ? 'bass' : 'treble',
        accent: j === 0,
        barIdx,
        slotLabel: `${leftFinger}`,
      })
      idx++
    })
  })
  return out
}

// ── 532132 & 53231323 Fingerpicking presets ──────────────────────────────────
export type F532132PresetId = 'open' | 'C' | 'Am' | 'C-G-Am-Em' | 'C-Am-Dm-G'

export interface F532132PresetDef {
  id: F532132PresetId
  label: string
  desc: string
  progression: readonly string[] // 'OPEN' means open strings
}

export const F532132_PRESETS: F532132PresetDef[] = [
  {
    id: 'open',
    label: '纯空弦',
    desc: '右手定置专项：左手不按弦，纯测 p-i-m-a 节奏均匀度与音量平衡',
    progression: ['OPEN', 'OPEN'],
  },
  {
    id: 'C',
    label: 'C 和弦循环',
    desc: '按住 C 和弦练 2 小节，检查 2弦1品 与 5弦3品 清晰度及高低音平衡',
    progression: ['C', 'C'],
  },
  {
    id: 'Am',
    label: 'Am 和弦循环',
    desc: '按住 Am 和弦练 2 小节，检查均匀度与无名指音量',
    progression: ['Am', 'Am'],
  },
  {
    id: 'C-G-Am-Em',
    label: 'C – G – Am – Em',
    desc: '经典指弹四和弦进行，重点评估换和弦卡顿与跨小节衔接',
    progression: ['C', 'G', 'Am', 'Em'],
  },
  {
    id: 'C-Am-Dm-G',
    label: 'C – Am – Dm – G',
    desc: '常见指弹分解和声进行，检验低音切换与右手稳定度',
    progression: ['C', 'Am', 'Dm', 'G'],
  },
]

export function build532132Notes(
  presetId: F532132PresetId,
  useChordRootBass: boolean,
): PracticeNote[] {
  const preset = F532132_PRESETS.find((p) => p.id === presetId) ?? F532132_PRESETS[0]
  const out: PracticeNote[] = []
  let idx = 0
  preset.progression.forEach((chordName, barIdx) => {
    const isOpen = chordName === 'OPEN'
    const chord = isOpen ? null : (OPEN_CHORDS.find((c) => c.name === chordName) ?? null)
    const bassString = isOpen
      ? 1 // 5弦
      : useChordRootBass && chord
        ? chord.rootString
        : chord && chord.frets[1] !== null
          ? 1
          : (chord?.rootString ?? 1)
    const slots: Array<{ stringIdx: number; finger: string; slotLabel: string; voice: 'bass' | 'treble'; accent?: boolean }> = [
      { stringIdx: bassString, finger: 'p', slotLabel: `${6 - bassString}`, voice: 'bass', accent: true },
      { stringIdx: 3, finger: 'i', slotLabel: '3', voice: 'treble' },
      { stringIdx: 4, finger: 'm', slotLabel: '2', voice: 'treble' },
      { stringIdx: 5, finger: 'a', slotLabel: '1', voice: 'treble', accent: true },
      { stringIdx: 3, finger: 'i', slotLabel: '3', voice: 'treble' },
      { stringIdx: 4, finger: 'm', slotLabel: '2', voice: 'treble' },
    ]
    slots.forEach((slot) => {
      const rawFret = isOpen ? 0 : (chord?.frets[slot.stringIdx] ?? 0)
      const fret = rawFret === null ? 0 : rawFret
      const leftFinger = isOpen ? undefined : (chord?.fingers[slot.stringIdx] ?? undefined)
      out.push({
        midi: OPEN_MIDI[slot.stringIdx] + fret,
        fret,
        stringIdx: slot.stringIdx,
        finger: slot.finger,
        leftFinger,
        beat: idx * 0.5, // 8th-note feel (3 beats per bar = 6 eighth notes)
        voice: slot.voice,
        accent: slot.accent,
        barIdx,
        chordName: isOpen ? '空弦' : chordName,
        slotLabel: slot.slotLabel,
      })
      idx++
    })
  })
  return out
}

export function build53231323Notes(
  presetId: F532132PresetId,
  useChordRootBass: boolean,
): PracticeNote[] {
  const preset = F532132_PRESETS.find((p) => p.id === presetId) ?? F532132_PRESETS[0]
  const out: PracticeNote[] = []
  let idx = 0
  preset.progression.forEach((chordName, barIdx) => {
    const isOpen = chordName === 'OPEN'
    const chord = isOpen ? null : (OPEN_CHORDS.find((c) => c.name === chordName) ?? null)
    const bassString = isOpen
      ? 1
      : useChordRootBass && chord
        ? chord.rootString
        : chord && chord.frets[1] !== null
          ? 1
          : (chord?.rootString ?? 1)
    const slots: Array<{ stringIdx: number; finger: string; slotLabel: string; voice: 'bass' | 'treble'; accent?: boolean }> = [
      { stringIdx: bassString, finger: 'p', slotLabel: `${6 - bassString}`, voice: 'bass', accent: true },
      { stringIdx: 3, finger: 'i', slotLabel: '3', voice: 'treble' },
      { stringIdx: 4, finger: 'm', slotLabel: '2', voice: 'treble' },
      { stringIdx: 3, finger: 'i', slotLabel: '3', voice: 'treble' },
      { stringIdx: 5, finger: 'a', slotLabel: '1', voice: 'treble', accent: true },
      { stringIdx: 3, finger: 'i', slotLabel: '3', voice: 'treble' },
      { stringIdx: 4, finger: 'm', slotLabel: '2', voice: 'treble' },
      { stringIdx: 3, finger: 'i', slotLabel: '3', voice: 'treble' },
    ]
    slots.forEach((slot) => {
      const rawFret = isOpen ? 0 : (chord?.frets[slot.stringIdx] ?? 0)
      const fret = rawFret === null ? 0 : rawFret
      const leftFinger = isOpen ? undefined : (chord?.fingers[slot.stringIdx] ?? undefined)
      out.push({
        midi: OPEN_MIDI[slot.stringIdx] + fret,
        fret,
        stringIdx: slot.stringIdx,
        finger: slot.finger,
        leftFinger,
        beat: idx * 0.5, // 8th-note feel (4 beats per bar = 8 eighth notes)
        voice: slot.voice,
        accent: slot.accent,
        barIdx,
        chordName: isOpen ? '空弦' : chordName,
        slotLabel: slot.slotLabel,
      })
      idx++
    })
  })
  return out
}

export function buildChordCheckNotes(chordNames: string[]): PracticeNote[] {
  const out: PracticeNote[] = []
  let idx = 0
  chordNames.forEach((name, barIdx) => {
    const chord = OPEN_CHORDS.find((c) => c.name === name)
    if (!chord) return
    chord.frets.forEach((fret, stringIdx) => {
      if (fret === null) return
      out.push({
        midi: OPEN_MIDI[stringIdx] + fret,
        fret,
        stringIdx,
        leftFinger: chord.fingers[stringIdx] ?? undefined,
        finger: stringIdx <= 2 ? 'p' : stringIdx === 3 ? 'i' : stringIdx === 4 ? 'm' : 'a',
        beat: idx,
        voice: stringIdx <= 2 ? 'bass' : 'treble',
        accent: stringIdx === chord.rootString,
        barIdx,
        chordName: chord.name,
        slotLabel: `${6 - stringIdx}弦`,
      })
      idx++
    })
  })
  return out
}

export function buildStrumEvents(
  progression: string[],
  pattern: Array<{ beatOffset: number; dir: 'D' | 'U'; accent?: boolean }>,
  beatsPerBar = 4,
): StrumBeat[] {
  const out: StrumBeat[] = []
  progression.forEach((chordName, barIdx) => {
    pattern.forEach((step) => {
      out.push({
        beat: barIdx * beatsPerBar + step.beatOffset,
        dir: step.dir,
        accent: step.accent,
        barIdx,
        chordName,
      })
    })
  })
  return out
}

export function buildTravisNotes(step: TravisStepId): PracticeNote[] {
  if (step === 'step1') {
    return [0, 1].flatMap((bar) => [
      n(1, 0, 'p', { beat: bar * 4, voice: 'bass', accent: true, barIdx: bar, chordName: 'Am' }),
      n(2, 2, 'p', { beat: bar * 4 + 1, voice: 'bass', leftFinger: 2, barIdx: bar, chordName: 'Am' }),
      n(1, 0, 'p', { beat: bar * 4 + 2, voice: 'bass', barIdx: bar, chordName: 'Am' }),
      n(2, 2, 'p', { beat: bar * 4 + 3, voice: 'bass', leftFinger: 2, barIdx: bar, chordName: 'Am' }),
    ])
  }
  if (step === 'step2') {
    return [
      n(1, 0, 'p', { beat: 0, voice: 'bass', accent: true, barIdx: 0, chordName: 'Am' }),
      n(3, 0, 'i', { beat: 0.5, voice: 'treble', barIdx: 0, chordName: 'Am' }),
      n(2, 2, 'p', { beat: 1, voice: 'bass', leftFinger: 2, barIdx: 0, chordName: 'Am' }),
      n(3, 0, 'i', { beat: 1.5, voice: 'treble', barIdx: 0, chordName: 'Am' }),
      n(1, 0, 'p', { beat: 2, voice: 'bass', barIdx: 0, chordName: 'Am' }),
      n(3, 0, 'i', { beat: 2.5, voice: 'treble', barIdx: 0, chordName: 'Am' }),
      n(2, 2, 'p', { beat: 3, voice: 'bass', leftFinger: 2, barIdx: 0, chordName: 'Am' }),
      n(3, 0, 'i', { beat: 3.5, voice: 'treble', barIdx: 0, chordName: 'Am' }),
    ]
  }
  return [
    n(1, 0, 'p', { beat: 0, voice: 'bass', accent: true, barIdx: 0, chordName: 'Am' }),
    n(3, 0, 'i', { beat: 0.5, barIdx: 0, chordName: 'Am' }),
    n(2, 2, 'p', { beat: 1, voice: 'bass', leftFinger: 2, barIdx: 0, chordName: 'Am' }),
    n(4, 0, 'm', { beat: 1.5, barIdx: 0, chordName: 'Am' }),
    n(5, 0, 'a', { beat: 2, accent: true, barIdx: 0, chordName: 'Am' }),
    n(3, 0, 'i', { beat: 2.5, barIdx: 0, chordName: 'Am' }),
    n(2, 2, 'p', { beat: 3, voice: 'bass', leftFinger: 2, barIdx: 0, chordName: 'Am' }),
    n(4, 0, 'm', { beat: 3.5, barIdx: 0, chordName: 'Am' }),
  ]
}

// ── Lesson Catalog ───────────────────────────────────────────────────────────
export interface LessonGuide {
  /** 这节课是干什么的 / 为什么要练它 */
  purpose: string
  /** 本课你将学会什么 */
  whatYouLearn: string[]
  /** 照着做：手型与弹奏步骤 */
  steps: string[]
  /** 新手常见错误与自查 */
  commonMistakes: string[]
  /** 过关标准 */
  passCriteria: string
}

export interface Lesson {
  id: string
  /** 0 = 触弦与右手定置, 1 = 左手按品与指弹旋律, 2 = 指弹和弦指型与保留指, 3 = 指弹分解、Travis 与独奏小品, 4 = 选修扩展（音阶与扫弦律动） */
  module: number
  kind: LessonKind
  beatsPerBar: number
  title: string
  desc: string
  targetBpm: number
  tips: string[]
  guide: LessonGuide
  evalKind?: EvalKind
  scale?: boolean
  elective?: boolean
  chordArp?: boolean
  strum?: boolean
  arp53231323?: boolean
  travisStage?: boolean
  chordNames?: string[]
  switchPair?: [string, string]
  switchTargetPerMin?: number
  progression?: string[]
  strumPattern?: Array<{ beatOffset: number; dir: 'D' | 'U'; accent?: boolean }>
  notes?: PracticeNote[]
}

export const STAGES = [
  { title: '触弦与右手定置', goal: '确认声卡信号、认清 6 根空弦，建立指弹右手 p-i-m-a 分工与拇指独立拨弦' },
  { title: '左手按品与指弹旋律', goal: '左手立指按实不打品，右手 i-m 交替弹出颗粒分明的指弹旋律声部' },
  { title: '指弹和弦指型与保留指', goal: '把 5 个核心指型每根弦按透不闷音，练熟保留指衔接以维持指弹余音不断' },
  { title: '指弹分解、Travis 与独奏小品', goal: '掌握四指分解、拇指独立交替低音（Travis）与经典指弹独奏小品，真正弹起指弹曲' },
  { title: '选修扩展（音阶与扫弦律动）', goal: '按需选修：拓展指板音阶 Solo，或补充扫弦律动作为指弹扫拍热身' },
] as const

function n(stringIdx: number, fret: number, finger: string, extra?: Partial<PracticeNote>): PracticeNote {
  return { midi: OPEN_MIDI[stringIdx] + fret, fret, stringIdx, finger, ...extra }
}

export function chordArpBar(chord: ChordShape, pattern: ArpPatternId, startBeat: number, barIdx: number): PracticeNote[] {
  const root = chord.rootString
  const otherBass = root + 1 < 6 && chord.frets[root + 1] !== null ? root + 1 : root
  const at = (stringIdx: number, finger: string, beatOff: number, accent = false): PracticeNote | null => {
    const fret = chord.frets[stringIdx]
    if (fret === null || fret === undefined) return null
    return n(stringIdx, fret, finger, {
      beat: startBeat + beatOff,
      voice: finger === 'p' ? 'bass' : 'treble',
      accent,
      leftFinger: chord.fingers[stringIdx] ?? undefined,
      barIdx,
      chordName: chord.name,
      slotLabel: `${6 - stringIdx}`,
    })
  }
  const slots: Array<[number, string, number, boolean?]> =
    pattern === 'waltz'
      ? [
          [root, 'p', 0, true],
          [3, 'i', 0.5],
          [4, 'm', 1],
          [5, 'a', 1.5, true],
          [4, 'm', 2],
          [3, 'i', 2.5],
        ]
      : pattern === 'travis'
        ? [
            [root, 'p', 0, true],
            [3, 'i', 0.5],
            [otherBass, 'p', 1],
            [4, 'm', 1.5],
            [5, 'a', 2, true],
            [3, 'i', 2.5],
            [otherBass, 'p', 3],
            [4, 'm', 3.5],
          ]
        : [
            [root, 'p', 0, true],
            [3, 'i', 0.5],
            [4, 'm', 1],
            [5, 'a', 1.5, true],
            [root, 'p', 2],
            [3, 'i', 2.5],
            [4, 'm', 3],
            [5, 'a', 3.5, true],
          ]
  return slots
    .map(([s, f, b, a]) => at(s, f, b, a))
    .filter((x): x is PracticeNote => x !== null)
}

export function chordArpNotes(progression: string[], pattern: ArpPatternId): PracticeNote[] {
  const beatsPerBar = ARP_PATTERNS.find((p) => p.id === pattern)?.beatsPerBar ?? 4
  return progression.flatMap((name, i) => {
    const chord = OPEN_CHORDS.find((c) => c.name === name)
    return chord ? chordArpBar(chord, pattern, i * beatsPerBar, i) : []
  })
}

export function strumNotes(progression: string[]): PracticeNote[] {
  return progression.flatMap((name, bar) => {
    const chord = OPEN_CHORDS.find((c) => c.name === name)
    if (!chord) return []
    const root = chord.rootString
    return chord.frets.flatMap((fret, stringIdx) => {
      if (fret === null) return []
      const isRoot = stringIdx === root
      return [
        n(stringIdx, fret, isRoot ? 'p' : '', {
          beat: bar * 2,
          voice: isRoot ? 'bass' : 'treble',
          accent: isRoot,
          leftFinger: chord.fingers[stringIdx] ?? undefined,
          barIdx: bar,
          chordName: chord.name,
        }),
      ]
    })
  })
}

export function generateScaleNotes(pcs: readonly number[], startFret: number): PracticeNote[] {
  const set = new Set(pcs)
  const notes: PracticeNote[] = []
  OPEN_MIDI.forEach((open, stringIdx) => {
    let taken = 0
    for (let fret = startFret; fret <= 12 && taken < 2; fret++) {
      const midi = open + fret
      if (set.has(midi % 12)) {
        notes.push({ midi, fret, stringIdx, finger: notes.length % 2 === 0 ? 'i' : 'm', beat: notes.length * 0.5 })
        taken++
      }
    }
  })
  return notes
}

export const LESSONS: Lesson[] = [
  // Stage 0: 触弦与右手定置
  {
    id: 's0-open-check',
    module: 0,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '6 根空弦认弦试音',
    desc: '左手不按弦，从最粗的 6 弦（E2）一路拨到最细的 1 弦（e4）再折返，确认声卡与弦序。',
    targetBpm: 60,
    tips: [
      '六线谱最上面是 1 弦（最细），最下面是 6 弦（最粗）',
      '右手放松拨响空弦，看到界面立刻变绿就算通过',
    ],
    guide: {
      purpose: '这是你的第 0 课：建立“看谱 → 找弦 → 拨响 → 软件识别”的完整闭环，同时确认声卡和吉他已经准备就绪。',
      whatYouLearn: [
        '分清吉他 6 根弦的编号：最粗的是 6 弦（E2），最细的是 1 弦（e4）',
        '看懂六线谱方向：屏幕最上面的线代表最细的 1 弦，数字 0 代表空弦（左手不按）',
        '学会使用本软件的 3 步练法：示范听音 → 跟弹学懂 → 循环/稳拍验收',
      ],
      steps: [
        '右手轻搭在琴桥上方，左手完全离开指板（今天不用按弦）',
        '点下方「跟弹学懂」，看紫色亮圈在哪一根弦，就用右手大拇指或食指拨响那根弦',
        '每拨响一根，音符会变绿并自动跳到下一根；全部 11 个音走完即过关',
      ],
      commonMistakes: [
        '把 1 弦和 6 弦看反：记住“眼睛往下看是粗弦（6弦），往上看是细弦（1弦）”',
        '同时碰响两根弦：一次只拨亮圈提示的那一根，拨完可用手轻止音再拨下一根',
      ],
      passCriteria: '跟弹模式完整命中 11/11 音，或 60 BPM 稳拍命中 ≥ 9 音',
    },
    notes: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1, 0].map((s, i) =>
      n(s, 0, s <= 2 ? 'p' : 'i', { beat: i, barIdx: Math.floor(i / 4) }),
    ),
  },
  {
    id: 's0-right-hand',
    module: 0,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '右手定置 p-i-m-a 空弦分解',
    desc: '拇指 p 管 5 弦低音，食指 i / 中指 m / 无名指 a 各守 3 / 2 / 1 弦，建立右手分工。',
    targetBpm: 60,
    tips: [
      '每根手指只负责自己那根弦，拨完轻搭回琴弦上方',
      '无名指 a 天生较弱，注意稍微多给一点力',
    ],
    guide: {
      purpose: '今后弹分解和弦、指弹曲全靠右手四根手指的分工。今天把每根手指“固定管哪根弦”的肌肉记忆建立起来。',
      whatYouLearn: [
        '认识右手指号：p = 大拇指，i = 食指，m = 中指，a = 无名指（小指通常不用）',
        '建立默认手位：p 管 6/5/4 低音弦，i 专管 3 弦，m 专管 2 弦，a 专管 1 弦',
      ],
      steps: [
        '先做静态手型：把 p 轻放 5 弦，i 放 3 弦，m 放 2 弦，a 放 1 弦，手腕自然拱起',
        '按 p → i → m → a 顺序依次勾响琴弦，手指往掌心方向勾弦，不要整只手往上拔',
        '先用「跟弹学懂」确认每根手指都能响亮清晰，再开「循环练习」连弹 3 遍',
      ],
      commonMistakes: [
        '全部用大拇指一根指头拨：一定要强迫 i / m / a 分工，否则后面没法提速',
        'a 指（无名指）声音比前面小一半：拨 1 弦时有意识多用一点力',
      ],
      passCriteria: '60 BPM 下稳拍完成两小节 p-i-m-a 均匀拨弦（命中 ≥ 7/8）',
    },
    notes: [
      n(1, 0, 'p', { beat: 0, voice: 'bass', accent: true, barIdx: 0 }),
      n(3, 0, 'i', { beat: 1, barIdx: 0 }),
      n(4, 0, 'm', { beat: 2, barIdx: 0 }),
      n(5, 0, 'a', { beat: 3, accent: true, barIdx: 0 }),
      n(1, 0, 'p', { beat: 4, voice: 'bass', accent: true, barIdx: 1 }),
      n(3, 0, 'i', { beat: 5, barIdx: 1 }),
      n(4, 0, 'm', { beat: 6, barIdx: 1 }),
      n(5, 0, 'a', { beat: 7, accent: true, barIdx: 1 }),
    ],
  },
  {
    id: 's0-thumb-bass',
    module: 0,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '拇指低音 6–5–4 弦独立轮替',
    desc: '只练右手大拇指 p 在 6 / 5 / 4 三根低音弦上轮替拨弦，i / m / a 轻搭高音弦保持静止，建立指弹低音声部的独立性。',
    targetBpm: 60,
    tips: [
      '只有拇指 p 动：i / m / a 轻搭在高音弦上方保持静止，不跟着摆',
      '拇指在 6–5–4 弦上来回走位，落到哪根就稳稳拨响哪根，强拍（6 弦）略重',
    ],
    guide: {
      purpose:
        '现代指弹的低音声部全靠右手拇指独立承担。先不练高音指，只把“拇指在 6–5–4 三根低音弦稳定轮替”练成自动化，后面 Travis 交替低音和独奏小品才有稳固地基。',
      whatYouLearn: [
        '认准拇指管辖范围：6 弦（stringIdx 0）、5 弦（1）、4 弦（2）三根低音弦',
        'i / m / a 三指轻搭高音弦待命、保持静止，练出“拇指动、高音指不动”的分工',
        '指弹低音轮替的强弱结构：每小节首拍 6 弦根音带 accent，其余低音音量略低、保持连贯',
      ],
      steps: [
        '右手摆好定置：p 悬在 6 弦上方，i 搭 3 弦、m 搭 2 弦、a 搭 1 弦，手腕自然拱起',
        '按 6–5–4–5 轮替拨响（第一小节），第二小节按 6–4–5–4 轮替，拇指每次换弦都短距离移位、不要整手大幅晃动',
        '先用「跟弹学懂」确认每一下都是拇指发声，再开「循环练习」以 60 BPM 连弹两小节',
      ],
      commonMistakes: [
        '整只手跟着拇指一起左右晃、高音指也跟着摆：固定手腕，只让拇指关节在三根弦之间短距离切换',
        '拇指拨到 4 弦时顺带蹭响 3 弦：拨完可用拇指侧面轻止音，下一记再干净落弦',
      ],
      passCriteria: '60 BPM 稳拍完成两小节拇指轮替（命中 ≥ 7/8），且 i / m / a 全程不误发声',
    },
    notes: [
      n(0, 0, 'p', { beat: 0, voice: 'bass', accent: true, barIdx: 0 }),
      n(1, 0, 'p', { beat: 1, voice: 'bass', barIdx: 0 }),
      n(2, 0, 'p', { beat: 2, voice: 'bass', barIdx: 0 }),
      n(1, 0, 'p', { beat: 3, voice: 'bass', barIdx: 0 }),
      n(0, 0, 'p', { beat: 4, voice: 'bass', accent: true, barIdx: 1 }),
      n(2, 0, 'p', { beat: 5, voice: 'bass', barIdx: 1 }),
      n(1, 0, 'p', { beat: 6, voice: 'bass', barIdx: 1 }),
      n(2, 0, 'p', { beat: 7, voice: 'bass', barIdx: 1 }),
    ],
  },
  {
    id: 's0-ima-roll',
    module: 0,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '高音弦 i–m–a 滚动与旋律触弦',
    desc: '专注高音三指滚动：食指 i 管 3 弦、中指 m 管 2 弦、无名指 a 管 1 弦，练 a 指突出旋律音的触弦控制。',
    targetBpm: 64,
    tips: [
      '滚动顺序固定：i（3 弦）→ m（2 弦）→ a（1 弦）→ m（2 弦），不要跳指',
      'a 指拨 1 弦时略加重，让它成为听得清的旋律音；其余两指保持柔和均匀',
    ],
    guide: {
      purpose:
        '指弹的高音旋律声部由 i–m–a 三指共同承担，a 指尤其负责把旋律音“唱”出来。这一课把高音滚动的触弦手感单独练稳，为后面分解与独奏小品打底。',
      whatYouLearn: [
        '确认 stringIdx 对应弦号：3 弦 = 3、2 弦 = 4、1 弦 = 5，不要把六线谱上下看反',
        '练出 i → m → a → m 的连续滚动勾弦，手指往掌心方向勾、不要整只手往外拔',
        '学会用力度分层：a 指旋律音略突出，i / m 两指做柔和的和声衬底',
      ],
      steps: [
        '右手定置：i 放 3 弦、m 放 2 弦、a 放 1 弦，拇指 p 轻搭低音弦待命不发声',
        '按 i（3 弦）→ m（2 弦）→ a（1 弦，accent）→ m（2 弦）连弹一小节，再原样重复第二小节',
        '先用「跟弹学懂」逐根确认发声，再开「循环练习」以 64 BPM 连弹，重点听 a 指是否明显更亮',
      ],
      commonMistakes: [
        'a 指（无名指）天生偏弱、声音发闷：拨 1 弦时有意识多送一点力，并用指尖而非指肚勾弦',
        '滚动时手腕跟着上下浮动导致节奏晃：固定手腕位置，只让三根手指在各自的弦上轮流勾响',
      ],
      passCriteria: '64 BPM 稳拍完成两小节 i–m–a–m 滚动（命中 ≥ 7/8），a 指旋律音清晰可闻',
    },
    notes: [
      n(3, 0, 'i', { beat: 0, barIdx: 0 }),
      n(4, 0, 'm', { beat: 1, barIdx: 0 }),
      n(5, 0, 'a', { beat: 2, accent: true, barIdx: 0 }),
      n(4, 0, 'm', { beat: 3, barIdx: 0 }),
      n(3, 0, 'i', { beat: 4, barIdx: 1 }),
      n(4, 0, 'm', { beat: 5, barIdx: 1 }),
      n(5, 0, 'a', { beat: 6, accent: true, barIdx: 1 }),
      n(4, 0, 'm', { beat: 7, barIdx: 1 }),
    ],
  },

  // Stage 1: 左手按品与指弹旋律
  {
    id: 's1-single-string',
    module: 1,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '单弦 1-2-3-4 按品入门',
    desc: '只在 2 弦第 5–8 品练习四指按实，先不跨弦，专心解决打品与闷音。',
    targetBpm: 60,
    tips: [
      '指尖垂直立起，尽量贴品格右端、紧贴靠琴体一侧品丝内侧按弦（不要按在品格正中间）',
      '下一根手指落下前，前面按住的手指尽量保留不抬',
    ],
    guide: {
      purpose: '左手第一次真正上弦按品！刻意选在品格更窄的 5–8 品、而且只弹 2 弦一根弦，让你专心把“按实不打品”这件事练明白。',
      whatYouLearn: [
        '左手指号：1 = 食指，2 = 中指，3 = 无名指，4 = 小指（“一指一品”）',
        '按弦黄金位置：指尖贴品格右端、紧贴靠琴体一侧品丝内侧一点点，最省力、最不打品',
        '保留指概念：从 1 指按到 4 指时，前面的手指按着不动，不要弹一个抬一个',
      ],
      steps: [
        '左手大拇指抵在琴颈背面正中，手心不要贴死琴颈',
        '1 指按 2 弦 5 品，拨响后保留不抬；依次加按 2 指 6 品、3 指 7 品、4 指 8 品',
        '第二小节再按 3 → 2 → 1 依次抬指回落，开启「循环练习」慢速反复',
      ],
      commonMistakes: [
        '按出“滋滋”打品声或闷音：多半是按在品格太靠左（靠琴头）的地方，往品格右端（靠琴体品丝内侧）挪 3 毫米',
        '小指（4指）躺平压闷琴弦：手腕稍微往前送一点，用指尖肉垫垂直压弦',
      ],
      passCriteria: '无打品闷音走完 8 音，60 BPM 稳拍命中 ≥ 7/8',
    },
    notes: [
      n(4, 5, 'i', { beat: 0, leftFinger: 1, barIdx: 0, accent: true }),
      n(4, 6, 'm', { beat: 1, leftFinger: 2, barIdx: 0 }),
      n(4, 7, 'i', { beat: 2, leftFinger: 3, barIdx: 0 }),
      n(4, 8, 'm', { beat: 3, leftFinger: 4, barIdx: 0 }),
      n(4, 7, 'i', { beat: 4, leftFinger: 3, barIdx: 1, accent: true }),
      n(4, 6, 'm', { beat: 5, leftFinger: 2, barIdx: 1 }),
      n(4, 5, 'i', { beat: 6, leftFinger: 1, barIdx: 1 }),
      n(4, 5, 'm', { beat: 7, leftFinger: 1, barIdx: 1 }),
    ],
  },
  {
    id: 's1-two-string',
    module: 1,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '两弦跨弦单音练习',
    desc: '在 2 弦和 1 弦的第 5–8 品来回切换，体会跨弦时左手指尖提前就位。',
    targetBpm: 64,
    tips: [
      '从 2 弦换到 1 弦时，食指提前微移到 1 弦 5 品上方',
      '右手用 i-m 交替拨弦，保持颗粒感均匀',
    ],
    guide: {
      purpose: '单弦练稳后，加入“从 2 弦换到 1 弦”的跨弦动作，训练左右手同步切换时不卡拍。',
      whatYouLearn: [
        '左手跨弦时“小幅度抬指”：手指离弦不要超过 1 厘米',
        '右手 i（食指）和 m（中指）像走路一样交替拨弦，不连续用同一根手指',
      ],
      steps: [
        '第 1 小节在 2 弦上依次弹 5-6-7-8 品',
        '刚弹完 2 弦 8 品，食指（1指）立刻瞄准 1 弦 5 品准备落下',
        '先用慢速 70%（约 45 BPM）开「循环练习」，第 1 小节到第 2 小节不断拍为止',
      ],
      commonMistakes: [
        '换到 1 弦时明显停顿半秒：试着在弹第 1 小节最后两音时，眼睛先看 1 弦 5 品',
        '右手拨错弦：跨弦瞬间右手也要跟着从 2 弦移到 1 弦',
      ],
      passCriteria: '64 BPM 稳拍模式下两小节衔接流畅，命中 ≥ 7/8',
    },
    notes: [
      n(4, 5, 'i', { beat: 0, leftFinger: 1, barIdx: 0, accent: true }),
      n(4, 6, 'm', { beat: 1, leftFinger: 2, barIdx: 0 }),
      n(4, 7, 'i', { beat: 2, leftFinger: 3, barIdx: 0 }),
      n(4, 8, 'm', { beat: 3, leftFinger: 4, barIdx: 0 }),
      n(5, 5, 'i', { beat: 4, leftFinger: 1, barIdx: 1, accent: true }),
      n(5, 6, 'm', { beat: 5, leftFinger: 2, barIdx: 1 }),
      n(5, 7, 'i', { beat: 6, leftFinger: 3, barIdx: 1 }),
      n(5, 8, 'm', { beat: 7, leftFinger: 4, barIdx: 1 }),
    ],
  },
  {
    id: 's1-ode-to-joy',
    module: 1,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '指弹单音旋律：《欢乐颂》',
    desc: '第一把位 C 大调（只用 1–2 弦 0–3 品），用指弹单音触弦弹出旋律声部！',
    targetBpm: 72,
    tips: [
      '1 品用食指(1)、2 品用中指(2)、3 品用无名指(3)，空弦不按',
      '先用「跟弹学懂」弹熟音位，再切「稳拍验收」跟节拍连弹',
    ],
    guide: {
      purpose: '用前两课学会的左手按品与右手 i-m 交替触弦，直接弹出你的第一段完整指弹单音旋律！同时认识吉他最常用的 1–3 品音位（C4、D4、E4、F4、G4）。',
      whatYouLearn: [
        '第一把位规律：1 品归食指(1)、2 品归中指(2)、3 品归无名指(3)',
        '记住 5 个核心高音：2弦1品=C4、2弦3品=D4、1弦空弦=E4、1弦1品=F4、1弦3品=G4',
      ],
      steps: [
        '先点「示范听音」，在心里哼出《欢乐颂》的熟悉旋律',
        '用「跟弹学懂」不计时走完 4 小节，重点练顺第 3 小节 2弦1品(C) → 2弦3品(D) → 1弦空弦(E)',
        '哪一小节卡壳，就点六线谱上的「第X小节」标签单独循环那 1 小节，练熟再「稳拍验收」',
      ],
      commonMistakes: [
        '全部用一根食指满指板乱跑：严格遵守 1 品用 1 指、3 品用 3 指',
        '第 4 小节倒数第二音（1弦空弦 E）后面的 D4 时值较短，别把最后两音弹糊',
      ],
      passCriteria: '72 BPM 稳拍模式下连贯弹完 4 小节（命中 ≥ 12/15 音）',
    },
    notes: [
      n(5, 0, 'm', { beat: 0, barIdx: 0, accent: true }),
      n(5, 0, 'i', { beat: 1, barIdx: 0 }),
      n(5, 1, 'm', { beat: 2, leftFinger: 1, barIdx: 0 }),
      n(5, 3, 'i', { beat: 3, leftFinger: 3, barIdx: 0 }),
      n(5, 3, 'm', { beat: 4, leftFinger: 3, barIdx: 1, accent: true }),
      n(5, 1, 'i', { beat: 5, leftFinger: 1, barIdx: 1 }),
      n(5, 0, 'm', { beat: 6, barIdx: 1 }),
      n(4, 3, 'i', { beat: 7, leftFinger: 3, barIdx: 1 }),
      n(4, 1, 'm', { beat: 8, leftFinger: 1, barIdx: 2, accent: true }),
      n(4, 1, 'i', { beat: 9, leftFinger: 1, barIdx: 2 }),
      n(4, 3, 'm', { beat: 10, leftFinger: 3, barIdx: 2 }),
      n(5, 0, 'i', { beat: 11, barIdx: 2 }),
      n(5, 0, 'm', { beat: 12, barIdx: 3, accent: true }),
      n(4, 3, 'i', { beat: 13.5, leftFinger: 3, barIdx: 3 }),
      n(4, 3, 'm', { beat: 14, leftFinger: 3, barIdx: 3 }),
    ],
  },
  {
    id: 's1-twinkle',
    module: 1,
    kind: 'single_note',
    beatsPerBar: 4,
    title: '指弹跨弦旋律：《小星星》',
    desc: '第一把位 G 大调（3–1 弦 0–3 品），用指弹跨弦触弦练习旋律声部的连贯度。',
    targetBpm: 72,
    tips: [
      '2 弦 3 品是 D4（无名指），2 弦 1 品是 C4（食指），3 弦 2 品是 A3（中指）',
      '每小节最后一拍留足两拍时值，别抢拍',
    ],
    guide: {
      purpose: '把指弹旋律范围扩展到 3 弦（G3、A3），巩固跨弦跳转的颗粒感和长音保持（二分音符占满两拍）。',
      whatYouLearn: [
        '新增 3 弦音位：3 弦空弦=G3、3 弦 2 品(中指)=A3',
        '学会在 3 弦、2 弦、1 弦之间大幅度跨弦找音',
      ],
      steps: [
        '先听一遍示范，注意第 2 小节和第 4 小节的结尾长音要留出两拍',
        '跟弹一遍确认 3 弦 2 品（中指按 A3）和 2 弦 3 品（无名指按 D4）的切换',
        '用「稳拍验收」跟节拍器弹完 4 小节，做到长音稳、不抢拍',
      ],
      commonMistakes: [
        '第 1 小节从 3 弦空弦直接跳到 2 弦 3 品时按不准：无名指提前悬停在 2 弦 3 品上方',
        '结尾长音只等了 1 拍就急着弹下一小节：心里数完“1-2-3-4”再换小节',
      ],
      passCriteria: '72 BPM 稳拍模式下命中 ≥ 12/14 音',
    },
    notes: [
      n(3, 0, 'i', { beat: 0, barIdx: 0, accent: true }),
      n(3, 0, 'm', { beat: 1, barIdx: 0 }),
      n(4, 3, 'i', { beat: 2, leftFinger: 3, barIdx: 0 }),
      n(4, 3, 'm', { beat: 3, leftFinger: 3, barIdx: 0 }),
      n(5, 0, 'i', { beat: 4, barIdx: 1, accent: true }),
      n(5, 0, 'm', { beat: 5, barIdx: 1 }),
      n(4, 3, 'i', { beat: 6, leftFinger: 3, barIdx: 1 }),
      n(4, 1, 'm', { beat: 8, leftFinger: 1, barIdx: 2, accent: true }),
      n(4, 1, 'i', { beat: 9, leftFinger: 1, barIdx: 2 }),
      n(4, 0, 'm', { beat: 10, barIdx: 2 }),
      n(4, 0, 'i', { beat: 11, barIdx: 2 }),
      n(3, 2, 'm', { beat: 12, leftFinger: 2, barIdx: 3, accent: true }),
      n(3, 2, 'i', { beat: 13, leftFinger: 2, barIdx: 3 }),
      n(3, 0, 'm', { beat: 14, barIdx: 3 }),
    ],
  },

  // Stage 2: 指弹和弦指型与保留指
  {
    id: 's2-chord-em',
    module: 2,
    kind: 'chord_check',
    beatsPerBar: 4,
    chordNames: ['Em'],
    title: 'Em 指弹指型 · 逐弦验音',
    desc: '指弹入门两指指型：中指(2)按 5 弦 2 品，无名指(3)按 4 弦 2 品，靠分解拨弦与余音共振出声，从 6 弦到 1 弦逐根检查不闷音——任何一根弦按闷都会破坏指弹和声层。',
    targetBpm: 56,
    tips: [
      '指尖立起来，避免无名指指腹碰到下面 3 弦空弦',
      '逐根拨响，哪根发黄/提示闷音就微调手指角度再拨一次',
    ],
    guide: {
      purpose:
        '指弹靠分解拨弦与余音共振出声，和弦指型是分解和声的根基。从最友好的两指指型 Em 开始，并学会用「逐弦验音」把每根闷弦揪出来——任何一根弦按闷，都会在指弹分解里留下一个突兀的空洞。',
      whatYouLearn: [
        '看懂横版和弦图（与主指板一致）：左侧 ← 琴头、右侧 琴体 →，最上是 1 弦最细、最下是 6 弦最粗，○=空弦，×=不弹，彩色圆点里的数字是左手指号',
        '掌握 Em 指弹指型：2 指（中指）按 5 弦 2 品、3 指（无名指）按 4 弦 2 品，其余 4 根弦全部空弦，分解时余音才能层层叠起',
      ],
      steps: [
        '看着左侧大图按好 Em，左手手指尽量立起，虎口和琴颈底部留出一点空隙',
        '点击「开始逐弦验音」，从 6 弦到 1 弦一根根慢拨（每根弦清晰响亮再拨下一根）',
        '如果右侧某根弦标黄提示闷音，不要松开整个和弦，只微调那根手指的角度再拨一次',
      ],
      commonMistakes: [
        '4 弦无名指指腹躺倒碰哑 3 弦空弦：把左手手腕稍微往前顶出指板下方',
        '5 弦中指离品丝太远导致打品：让无名指贴近 2 品丝，中指紧挨在它上方',
      ],
      passCriteria: '6 根弦逐根检查全部变绿通过（6/6 清晰）',
    },
  },
  {
    id: 's2-chord-am',
    module: 2,
    kind: 'chord_check',
    beatsPerBar: 4,
    chordNames: ['Am'],
    title: 'Am 指弹指型 · 逐弦验音',
    desc: '指弹小调指型：5 弦起弹（6 弦不碰），食指(1)按 2 弦 1 品，中指(2) 4 弦 2 品，无名指(3) 3 弦 2 品，分解拨弦时每根弦都要透亮留住余音。',
    targetBpm: 56,
    tips: [
      '食指按 2 弦 1 品时最容易碰哑 1 弦空弦，虎口留出空隙把手指立起来',
      '从 5 弦开始往下逐根验音',
    ],
    guide: {
      purpose:
        'Am 是指弹分解与独奏小品里出镜率最高的小调指型，手型和 Em 几乎一样，只是整体下移一根弦再加食指。指弹分解时刻意留住 1 弦空弦的透亮音色，与低音声部形成连贯的和声层。',
      whatYouLearn: [
        '理解“× 不弹”标记：Am 顶部 6 弦有 ×，代表根音在 5 弦，从 5 弦开始弹',
        '掌握 Am 按法：1 指 2 弦 1 品、2 指 4 弦 2 品、3 指 3 弦 2 品',
      ],
      steps: [
        '先按 Em 的方式把 2/3 指放到 4 弦、3 弦的 2 品，再把 1 指立起放到 2 弦 1 品',
        '点「开始逐弦验音」，从 5 弦开始一根根向下拨响到 1 弦',
        '重点检查 1 弦空弦能不能清脆响亮（最容易被食指下缘碰哑）',
      ],
      commonMistakes: [
        '1 弦响不出来（闷音）：食指第一关节弯曲立起来，用指尖顶端而不是指肚按 2 弦',
        '3 弦发闷：无名指紧贴 2 品丝，中指略靠左一点给无名指让位',
      ],
      passCriteria: '5 弦到 1 弦全部 5 根弦逐根变绿清晰通过',
    },
  },
  {
    id: 's2-chord-c',
    module: 2,
    kind: 'chord_check',
    beatsPerBar: 4,
    chordNames: ['C'],
    title: 'C 指弹指型 · 逐弦验音',
    desc: '指弹大调核心指型：5 弦起弹，无名指(3) 5 弦 3 品、中指(2) 4 弦 2 品、食指(1) 2 弦 1 品（3 弦、1 弦空弦），分解时靠空弦余音撑起和声层。',
    targetBpm: 56,
    tips: [
      '无名指按 5 弦 3 品容易压闷 4 弦，左手手腕稍微往前顶一点',
      '中指在 4 弦 2 品，小心别碰到 3 弦空弦',
    ],
    guide: {
      purpose:
        'C 是新手第一个“跨度较大”的三指指弹指型，必须保证横跨 3 个品格时中间的 3 弦和 1 弦空弦依然透亮——指弹分解一旦有一根空弦被碰闷，整层和声的余音共振立刻断裂。',
      whatYouLearn: [
        '掌握 C 和弦标准指法：3 指 5 弦 3 品、2 指 4 弦 2 品、1 指 2 弦 1 品（6 弦 × 不弹）',
        '学会通过“左手拇指下移到琴颈背脊”来打开跨指幅度',
      ],
      steps: [
        '按顺序先放 3 指（5 弦 3 品），再放 2 指（4 弦 2 品），最后立起 1 指（2 弦 1 品）',
        '点「开始逐弦验音」，从 5 弦根音（C3）逐根拨到 1 弦',
        '如果 3 弦或 1 弦闷音，检查是不是手掌贴住琴颈导致手指倾斜',
      ],
      commonMistakes: [
        '3 弦空弦被 2 指碰哑、1 弦空弦被 1 指碰哑：把大拇指往琴颈下方移一点，指尖自然就立直了',
        '5 弦 3 品（3 指）按虚打品：让左手腕轻微向琴头方向旋转倾斜',
      ],
      passCriteria: '5 弦到 1 弦全部 5 根弦逐根变绿通过',
    },
  },
  {
    id: 's2-chord-gd',
    module: 2,
    kind: 'chord_check',
    beatsPerBar: 4,
    chordNames: ['G', 'D'],
    title: 'G 与 D 指弹指型 · 逐弦验音',
    desc: '补齐最后两个指弹核心指型：G（6 弦起，六根全响撑起分解低音与余音）和 D（4 弦起，不要按闷 1 弦）。',
    targetBpm: 56,
    tips: [
      'G 和弦注意 6 弦 3 品与 1 弦 3 品都按实',
      'D 和弦无名指按 2 弦 3 品时别碰到 1 弦 2 品的中指',
    ],
    guide: {
      purpose:
        '凑齐现代指弹入门最核心的“五大开放指型”（Em、Am、C、G、D）。过完这课，你就能把任意指型放进指弹分解与独奏小品里靠余音连贯地弹下去。',
      whatYouLearn: [
        'G 和弦按法：2 指 6 弦 3 品、1 指 5 弦 2 品、3 指 1 弦 3 品（6 根全响）',
        'D 和弦按法：1 指 3 弦 2 品、3 指 2 弦 3 品、2 指 1 弦 2 品（6、5 弦 × 不弹，从 4 弦起）',
      ],
      steps: [
        '先逐根验完 G 和弦的 6 根弦，再自动进入 D 和弦的 4 根弦验音',
        '弹 D 和弦时，重点盯住 1 弦 2 品不能被上面的 3 指挡住发闷',
      ],
      commonMistakes: [
        'G 和弦 1 弦 3 品按不响：3 指用指尖垂直向下压，不要向外侧歪',
        'D 和弦 1 弦闷音：2 指（1弦2品）和 3 指（2弦3品）之间留出小缝隙',
      ],
      passCriteria: 'G（6 根）与 D（4 根）共 10 根弦全部验音通过',
    },
  },
  {
    id: 's2-switch-em-am',
    module: 2,
    kind: 'chord_switch',
    beatsPerBar: 4,
    switchPair: ['Em', 'Am'],
    switchTargetPerMin: 30,
    title: '指弹指型切换：Em ↔ Am',
    desc: '中指和无名指保持“双指队形”整体下移一根弦，再加上食指，换指型时不断指弹余音！',
    targetBpm: 60,
    tips: [
      '中指和无名指同时移动，不要一根一根找位置',
      '目标：1 分钟内干净切换 30 次以上',
    ],
    guide: {
      purpose:
        '单个指型按得再透，切换时余音断了就弹不成完整的指弹曲。从手型最像的 Em ↔ Am 开始练“同步落指”，让分解和声在换指型时不断层。',
      whatYouLearn: [
        '两和弦切换核心诀窍：中指(2)和无名指(3)当作一个整体同时平移，不要一根根放',
        '学会看切换速度：每分钟干净切换 30 次（平均 2 秒内完成）就能在慢速指弹分解里连贯衔接、不丢余音',
      ],
      steps: [
        '先点「自由切换」，看屏幕上哪个指型高亮就按好它并用拇指分解拨响一次，软件会自动切到下一个目标',
        '练顺手后点「60 秒挑战」，计时开始后在 1 分钟内尽量又快又干净地来回切换',
      ],
      commonMistakes: [
        '换 Am 时先放食指再慢吞吞找中指：试着三根手指在空中先摆好手型再一起落弦',
        '分解拨得太虚导致软件判别不清：每次换好后用拇指干净拨响根音、低音余音要留住即可',
      ],
      passCriteria: '60 秒挑战内完成 ≥ 20 次干净切换（熟练目标 30 次/分）',
    },
  },
  {
    id: 's2-switch-am-c',
    module: 2,
    kind: 'chord_switch',
    beatsPerBar: 4,
    switchPair: ['Am', 'C'],
    switchTargetPerMin: 30,
    title: '指弹指型切换：Am ↔ C（保留指）',
    desc: '食指(2弦1品)和中指(4弦2品)完全不动！只抬无名指在 3弦2品 与 5弦3品 之间切换，余音连贯不断层。',
    targetBpm: 60,
    tips: [
      '把食指和中指死死钉在弦上当“支点”，只动无名指',
      '这是吉他手最早学会的省力换和弦技巧',
    ],
    guide: {
      purpose:
        '体会指弹最省力的“保留指（支点指）”换指型法：和弦图里橙色标出的食指与中指全程不要抬起，余音不断、分解和声自然连贯！',
      whatYouLearn: [
        'Am 和 C 共用食指（2 弦 1 品）与中指（4 弦 2 品），换和弦时这两根手指一动不动',
        '只需要移动无名指（3 指）：Am 时按 3 弦 2 品，切 C 时跨过 4 弦按到 5 弦 3 品',
      ],
      steps: [
        '按好 Am，先用「自由切换」用拇指分解拨响一次',
        '保持食指和中指死死按住不动，只抬起无名指伸向 5 弦 3 品，立刻变成 C 指型并分解拨响',
        '练顺后挑战「60 秒挑战」，体会几乎零延迟、余音连贯的极速切换',
      ],
      commonMistakes: [
        '习惯性把 3 根手指全部抬起来重新按：强迫自己把食指和中指当成钉子钉在指板上',
      ],
      passCriteria: '60 秒挑战内完成 ≥ 20 次干净切换（熟练目标 30 次/分）',
    },
  },
  {
    id: 's2-switch-c-g',
    module: 2,
    kind: 'chord_switch',
    beatsPerBar: 4,
    switchPair: ['C', 'G'],
    switchTargetPerMin: 28,
    title: '指弹指型切换：C ↔ G',
    desc: '中指与无名指同时向低音弦（6/5 弦）平移扩展，练熟指弹分解最常用的 C↔G 指型转换。',
    targetBpm: 60,
    tips: [
      '从 C 换 G 时，先找 6 弦 3 品和 5 弦 2 品，无名指顺势落到 1 弦 3 品',
      '提前在脑子里预想下一个和弦的手型',
    ],
    guide: {
      purpose:
        'C ↔ G 是指弹分解中跨度最大的经典指型转换之一，练过这关，C–G–Am–Em 四指型循环就难不倒你了，余音也能一路连贯下去。',
      whatYouLearn: [
        '没有保留指时如何靠“先找低音弦锚点”快速对齐指型',
        '切换时先落低音弦（6/5 弦）手指，因为指弹分解往往先由拇指弹低音根音',
      ],
      steps: [
        '先用「自由切换」慢速练 10 次，感受手指从“斜向收缩（C）”到“上下张开（G）”的张力变化',
        '切入「60 秒挑战」，每次分解拨响确认软件识别成功后再切下一个',
      ],
      commonMistakes: [
        'G 和弦小指/无名指漏掉 1 弦 3 品导致音色不对：换 G 时让无名指顺势扣住 1 弦',
        '急着抢拨没按实就下手：宁可慢半拍按实再拨，确保每次切换都干净有效、余音不断',
      ],
      passCriteria: '60 秒挑战内完成 ≥ 20 次干净切换（熟练目标 28 次/分）',
    },
  },

  // Stage 3: 指弹分解、Travis 与独奏小品
  {
    id: 's3-arp-53231323',
    module: 3,
    kind: 'arpeggio',
    beatsPerBar: 4,
    arp53231323: true,
    title: '4/4 指弹分解 · 53231323',
    desc: '现代指弹最常用的 4/4 拍四指分解型，支持空弦、单和弦与四和弦进行，多音防串扰实时检测，靠分解和声与余音连贯出声。',
    targetBpm: 68,
    tips: [
      '强拍（根音 p 和 1 弦 a）略重，中间 3-2 弦轻柔稳定',
      '可先选「纯空弦」练稳右手，再切「C – G – Am – Em」',
    ],
    guide: {
      purpose:
        '现代指弹的核心分解型：右手 p-i-m-a 四指分工，在保持余音共振不断的同时把每个声部颗颗分明地拨出来，是抒情指弹独奏小品的地基。',
      whatYouLearn: [
        '记住 8 个八分音符指序：根音(p) - 3(i) - 2(m) - 3(i) - 1(a) - 3(i) - 2(m) - 3(i)',
        '学会根音随和弦切换：C/Am 用 p 弹 5 弦，G/Em 用 p 弹 6 弦，Dm 用 p 弹 4 弦',
      ],
      steps: [
        '建议先在上方组合条选「纯空弦」，开「循环练习」把右手 8 下拨弦练成自动反射',
        '再切「C 和弦循环」检查左手按住不动时高音弦是否依然清晰',
        '最后切「C – G – Am – Em」完成完整四和弦指弹分解',
      ],
      commonMistakes: [
        '高音 1 弦(a) 或 2 弦(m) 声音太轻被低音盖住：弹到 1 弦时稍微加重',
        '换和弦前最后一下 3 弦(i) 还没拨完就提前松开左手：高音空弦刚好能给你争取一点点换和弦缓冲时间',
      ],
      passCriteria: '稳拍验收命中 ≥ 80%，四弦音色清晰无明显闷音',
    },
  },
  {
    id: 's3-arp-532132',
    module: 3,
    kind: 'arpeggio',
    beatsPerBar: 3,
    evalKind: 'f532132',
    title: '3/4 指弹分解 · 532132 质量评估',
    desc: '三拍子经典指弹分解（已修正为标准 3/4 拍节拍器）：实时评估四指音量平衡、节奏均匀度与指型衔接。',
    targetBpm: 66,
    tips: [
      '先选「纯空弦」单独检查右手，再切到 C–G–Am–Em 测换和弦',
      '数着 “1-and-2-and-3-and” 六颗音等距，防“跛脚 532132”',
    ],
    guide: {
      purpose:
        '掌握三拍子（3/4 拍）抒情指弹最常用的 532132 分解，并用专业声学评估检查自己有没有“跛脚节奏”或无名指音量发虚。',
      whatYouLearn: [
        '理解 3/4 拍：每小节 3 拍、共 6 个八分音符（数“1-2-3-4-5-6”均匀颗粒感）',
        '通过评估报告找出哪根手指音量偏弱、哪次换和弦拖慢了节奏',
      ],
      steps: [
        '先选「纯空弦」做一次 532132 稳拍体检，看右手四指音量差是否均匀',
        '再切「C – G – Am – Em」测真实指弹分解下的换指型连贯度与余音衔接',
        '如果报告提示某小节卡顿，直接点报告里的「只循环第 X 小节」专项突破',
      ],
      commonMistakes: [
        '把 532132 弹成“长短长短”的跛脚拍（前面快、最后 3-2 抢拍）：开着 3/4 节拍器稳住均匀度',
      ],
      passCriteria: '综合评估得分 ≥ 75 分（B 级以上）',
    },
  },
  {
    id: 's4-travis',
    module: 3,
    kind: 'arpeggio',
    beatsPerBar: 4,
    travisStage: true,
    title: 'Travis 交替低音指弹入门',
    desc: '指弹主线必修核心课（分步练）：先练拇指双低音交替 → 加入食指反拍 → 合成完整 Travis 图案，拇指独立交替低音是现代指弹的地基。',
    targetBpm: 64,
    tips: [
      '拇指像节拍器一样稳稳在 5 弦和 4 弦 2 品间交替',
      '高音指 a 在第 3 拍强拍落弦把旋律弹亮',
    ],
    guide: {
      purpose: '指弹吉他的分水岭技巧！让右手拇指(p)独立充当“低音贝斯手”，同时食指/中指/无名指在高音弦弹出旋律。',
      whatYouLearn: [
        '三阶渐进法：第 1 阶只练拇指 5-4-5-4 交替 → 第 2 阶加食指反拍 → 第 3 阶合成完整交替低音分解',
      ],
      steps: [
        '务必从上方选项的「第1阶 · Am 双低音」开始，开「循环练习」直到拇指完全自动化',
        '再依次解锁「第2阶」和「第3阶」',
      ],
      commonMistakes: [
        '一加入高音指，拇指低音就乱拍：退回上一阶稳住低音再往上加',
      ],
      passCriteria: '完成第 3 阶稳拍验收命中 ≥ 80%',
    },
  },
  {
    id: 's3-etude-romance',
    module: 3,
    kind: 'arpeggio',
    beatsPerBar: 3,
    title: '指弹独奏小品：《爱的罗曼史》入门段',
    desc: '世界第一指弹入门名曲（Em 调空弦和声，3/4 拍）：6 弦空弦低音由 p 打底，a 指在 1 弦弹出 7-7-7｜7-5-3｜3-2-0｜0-3-7 旋律线，m / i 在 2 / 3 弦空弦分解衬托，真正弹出一首完整的指弹独奏片段！',
    targetBpm: 60,
    tips: [
      '低音只用拇指 p 打在每小节首拍 6 弦空弦，稳稳落地后再弹高音旋律',
      'a 指拨 1 弦旋律时略加重，m / i 拨 2 / 3 弦空弦保持柔和，让旋律线浮在和声层之上',
      '左手只需沿 1 弦放松移动指尖按实 7 → 5 → 3 → 2 → 0 品，不需要按 5/4 弦；立指别碰哑旁边的 2 弦空弦即可',
    ],
    guide: {
      purpose:
        '把前面练好的拇指低音与高音滚动合起来，弹出一首世界公认的第一首指弹入门名曲片段。这一课练的是“低音打底 + 旋律在上 + 中间声部衬托”的完整指弹独奏声部连贯：这 4 小节是 Em 调空弦和声（6/3/2 弦全空弦），不是按住 Em 和弦来弹。',
      whatYouLearn: [
        '学会用 p 在 6 弦空弦打底、a 在 1 弦右手无名指带出旋律（7-7-7｜7-5-3｜3-2-0｜0-3-7 对应 1 弦 7/5/3/2/0 品）',
        '认清这 4 小节是 Em 调空弦和声：6/3/2 弦全是空弦，左手不需要按 5/4 弦、不要摆 Em 指型，只需沿 1 弦放松移动指尖、立起按实 7 → 5 → 3 → 2 → 0 品（7 品用 4 指、5 品用 2 指、3 品用 1 指），注意立指不要碰哑旁边的 2 弦空弦',
        '体会 3/4 拍指弹独奏的呼吸：一小节先落低音，再一颗颗把旋律音干净地拨出来',
      ],
      steps: [
        '左手不按 5/4 弦（不要按 Em 的 5/4 弦 2 品）：先单独练沿 1 弦放松移动指尖、立起按实 7 → 5 → 3 → 2 → 0 品（4 / 2 / 1 指），确认每个品都不打品、也不碰哑旁边的 2 弦空弦',
        '用「跟弹学懂」按小节慢练：每小节先 p 拨 6 弦空弦，再 a 拨 1 弦旋律、m / i 交替拨 2 / 3 弦空弦',
        '四小节连起来后开「循环练习」以 60 BPM 稳住 3/4 节拍，最后切「稳拍验收」完整弹一遍',
      ],
      commonMistakes: [
        '旋律音被低音盖住或弹得断断续续：a 指拨 1 弦时多送一点力，m / i 的衬托音放柔和，并让 6/3/2 弦空弦的余音自然留着',
        '误以为要按住 Em（5/4 弦 2 品）不松开再去按 1 弦 7 品：2 品到 7 品跨度根本按不到，这 4 小节根本不弹 5 弦和 4 弦，左手只需单指沿 1 弦放松移位；移位时指尖立起、别碰哑旁边的 2 弦空弦',
      ],
      passCriteria: '60 BPM 稳拍完整弹完 4 小节共 24 音（命中 ≥ 19/24），旋律音 7-7-7｜7-5-3｜3-2-0｜0-3-7 清晰可闻',
    },
    notes: [
      n(0, 0, 'p', { beat: 0, voice: 'bass', accent: true, barIdx: 0 }),
      n(5, 7, 'a', { beat: 0.5, voice: 'treble', accent: true, leftFinger: 4, barIdx: 0 }),
      n(4, 0, 'm', { beat: 1, barIdx: 0 }),
      n(3, 0, 'i', { beat: 1.5, barIdx: 0 }),
      n(5, 7, 'a', { beat: 2, voice: 'treble', leftFinger: 4, barIdx: 0 }),
      n(4, 0, 'm', { beat: 2.5, barIdx: 0 }),
      n(0, 0, 'p', { beat: 3, voice: 'bass', accent: true, barIdx: 1 }),
      n(5, 7, 'a', { beat: 3.5, voice: 'treble', accent: true, leftFinger: 4, barIdx: 1 }),
      n(4, 0, 'm', { beat: 4, barIdx: 1 }),
      n(5, 5, 'a', { beat: 4.5, voice: 'treble', leftFinger: 2, barIdx: 1 }),
      n(4, 0, 'm', { beat: 5, barIdx: 1 }),
      n(5, 3, 'a', { beat: 5.5, voice: 'treble', leftFinger: 1, barIdx: 1 }),
      n(0, 0, 'p', { beat: 6, voice: 'bass', accent: true, barIdx: 2 }),
      n(5, 3, 'a', { beat: 6.5, voice: 'treble', accent: true, leftFinger: 1, barIdx: 2 }),
      n(4, 0, 'm', { beat: 7, barIdx: 2 }),
      n(5, 2, 'a', { beat: 7.5, voice: 'treble', leftFinger: 1, barIdx: 2 }),
      n(4, 0, 'm', { beat: 8, barIdx: 2 }),
      n(5, 0, 'a', { beat: 8.5, voice: 'treble', barIdx: 2 }),
      n(0, 0, 'p', { beat: 9, voice: 'bass', accent: true, barIdx: 3 }),
      n(5, 0, 'a', { beat: 9.5, voice: 'treble', accent: true, barIdx: 3 }),
      n(4, 0, 'm', { beat: 10, barIdx: 3 }),
      n(5, 3, 'a', { beat: 10.5, voice: 'treble', leftFinger: 1, barIdx: 3 }),
      n(4, 0, 'm', { beat: 11, barIdx: 3 }),
      n(5, 7, 'a', { beat: 11.5, voice: 'treble', leftFinger: 4, barIdx: 3 }),
    ],
  },
  {
    id: 's3-etude-canon',
    module: 3,
    kind: 'arpeggio',
    beatsPerBar: 4,
    title: '指弹独奏小品：《卡农》C 调分解进行',
    desc: '经典 C → G → Am → Em 四小节指弹分解小品：左手按住和弦维持低音与和声余音，右手用 p-i-m-a 带出高音旋律线，一首弹下去余音连贯不断。',
    targetBpm: 66,
    tips: [
      '每小节首拍先由 p 落下该和弦的根音低音（C 用 5 弦 3 品、G 用 6 弦 3 品、Am 用 5 弦空弦、Em 用 6 弦空弦）',
      '换和弦时左手靠保留指平移整个指型，不要逐根找位置；右手 p-i-m-a 滚动保持高音旋律线',
    ],
    guide: {
      purpose:
        '用《卡农》最经典的 C–G–Am–Em 四和弦循环，把 Stage 2 学好的指型与保留指真正放进一首完整的指弹分解小品里。这一课的关键不是按得快，而是换指型时低音与余音不断层。',
      whatYouLearn: [
        '认准四小节根音低音：C 的 5 弦 3 品、G 的 6 弦 3 品、Am 的 5 弦空弦、Em 的 6 弦空弦，均由拇指 p 在首拍落下',
        '练熟 Am ↔ C 的食指与中指保留指平移、以及向 G / Em 扩大指型时靠低音锚点快速对齐',
        '右手 p-i-m-a 在按住指型的同时带出高音旋律线（a 指 1 弦音略突出），形成低音 + 和声 + 旋律三层声部',
      ],
      steps: [
        '先单独练四个指型的落指与换指型，用「跟弹学懂」一小节一小节确认每根弦都透亮不闷',
        '四小节连起来开「循环练习」以 66 BPM 按 C → G → Am → Em 顺序弹，重点听小节交界处余音是否连贯',
        '最后切「稳拍验收」完整弹完 4 小节共 32 音，换和弦慢一点也没关系，右手分解节奏不要停',
      ],
      commonMistakes: [
        '换到 G 或 Em 时左手逐根找弦导致一拍空白：先找低音根音锚点（G 的 6 弦 3 品、Em 的 6 弦空弦），其余手指顺势跟上',
        '高音旋律线被低音盖住：a 指拨 1 弦时略加重，p 的低音首拍有力但不要盖过后面七颗分解音',
      ],
      passCriteria: '66 BPM 稳拍完整弹完 4 小节共 32 音（命中 ≥ 26/32），四个小节交界处余音连贯、无明显断层',
    },
    notes: [
      n(1, 3, 'p', { beat: 0, voice: 'bass', accent: true, leftFinger: 3, barIdx: 0, chordName: 'C' }),
      n(3, 0, 'i', { beat: 0.5, barIdx: 0, chordName: 'C' }),
      n(4, 1, 'm', { beat: 1, leftFinger: 1, barIdx: 0, chordName: 'C' }),
      n(5, 0, 'a', { beat: 1.5, voice: 'treble', accent: true, barIdx: 0, chordName: 'C' }),
      n(4, 1, 'm', { beat: 2, leftFinger: 1, barIdx: 0, chordName: 'C' }),
      n(3, 0, 'i', { beat: 2.5, barIdx: 0, chordName: 'C' }),
      n(5, 0, 'a', { beat: 3, voice: 'treble', barIdx: 0, chordName: 'C' }),
      n(4, 1, 'm', { beat: 3.5, leftFinger: 1, barIdx: 0, chordName: 'C' }),
      n(0, 3, 'p', { beat: 4, voice: 'bass', accent: true, leftFinger: 2, barIdx: 1, chordName: 'G' }),
      n(3, 0, 'i', { beat: 4.5, barIdx: 1, chordName: 'G' }),
      n(4, 0, 'm', { beat: 5, barIdx: 1, chordName: 'G' }),
      n(5, 3, 'a', { beat: 5.5, voice: 'treble', accent: true, leftFinger: 3, barIdx: 1, chordName: 'G' }),
      n(4, 0, 'm', { beat: 6, barIdx: 1, chordName: 'G' }),
      n(3, 0, 'i', { beat: 6.5, barIdx: 1, chordName: 'G' }),
      n(5, 3, 'a', { beat: 7, voice: 'treble', leftFinger: 3, barIdx: 1, chordName: 'G' }),
      n(4, 0, 'm', { beat: 7.5, barIdx: 1, chordName: 'G' }),
      n(1, 0, 'p', { beat: 8, voice: 'bass', accent: true, barIdx: 2, chordName: 'Am' }),
      n(3, 2, 'i', { beat: 8.5, leftFinger: 3, barIdx: 2, chordName: 'Am' }),
      n(4, 1, 'm', { beat: 9, leftFinger: 1, barIdx: 2, chordName: 'Am' }),
      n(5, 0, 'a', { beat: 9.5, voice: 'treble', accent: true, barIdx: 2, chordName: 'Am' }),
      n(4, 1, 'm', { beat: 10, leftFinger: 1, barIdx: 2, chordName: 'Am' }),
      n(3, 2, 'i', { beat: 10.5, leftFinger: 3, barIdx: 2, chordName: 'Am' }),
      n(4, 1, 'm', { beat: 11, leftFinger: 1, barIdx: 2, chordName: 'Am' }),
      n(3, 2, 'i', { beat: 11.5, leftFinger: 3, barIdx: 2, chordName: 'Am' }),
      n(0, 0, 'p', { beat: 12, voice: 'bass', accent: true, barIdx: 3, chordName: 'Em' }),
      n(3, 0, 'i', { beat: 12.5, barIdx: 3, chordName: 'Em' }),
      n(4, 0, 'm', { beat: 13, barIdx: 3, chordName: 'Em' }),
      n(5, 0, 'a', { beat: 13.5, voice: 'treble', accent: true, barIdx: 3, chordName: 'Em' }),
      n(4, 0, 'm', { beat: 14, barIdx: 3, chordName: 'Em' }),
      n(3, 0, 'i', { beat: 14.5, barIdx: 3, chordName: 'Em' }),
      n(2, 2, 'p', { beat: 15, voice: 'bass', leftFinger: 3, barIdx: 3, chordName: 'Em' }),
      n(3, 0, 'i', { beat: 15.5, barIdx: 3, chordName: 'Em' }),
    ],
  },

  // Stage 4: 选修扩展（音阶与扫弦律动）
  {
    id: 's4-scale',
    module: 4,
    kind: 'single_note',
    beatsPerBar: 4,
    scale: true,
    title: '音阶与 Solo 把位实验室',
    desc: '自由切换五声音阶、自然大/小调、布鲁斯音阶及 5 个把位，熟悉指板横向与纵向音位。',
    targetBpm: 72,
    tips: [
      '右手严格 i–m 交替拨弦',
      '左手保持一指一品，大跨度把位可先从 5 品开始',
    ],
    guide: {
      purpose: '想弹电吉他 Solo 或即兴旋律？这里把最常用的五声音阶、自然大小调、布鲁斯音阶拆成了 5 个把位模块供你自由刷熟。',
      whatYouLearn: [
        'A 小调五声音阶第 1 把位（5 品起）等经典指型',
        '上下行跨弦时的交替拨弦（i-m 或下上交替拨片）稳定性',
      ],
      steps: [
        '先选「五声音阶 + 5品」，点「跟弹学懂」把指型走熟',
        '开「循环练习」+「稳拍验收」逐步提速，练熟后切换 8 品、10 品等其他把位',
      ],
      commonMistakes: [
        '只记数字不听音高：弹的同时注意听每个音在音阶里的色彩（尤其是布鲁斯音阶的蓝调音）',
      ],
      passCriteria: '72 BPM 稳拍模式下命中 ≥ 80%',
    },
  },
  {
    id: 's3-strum-quarter',
    module: 4,
    kind: 'strum',
    beatsPerBar: 4,
    progression: ['Em', 'Am', 'C', 'G'],
    strumPattern: [
      { beatOffset: 0, dir: 'D', accent: true },
      { beatOffset: 1, dir: 'D' },
      { beatOffset: 2, dir: 'D', accent: true },
      { beatOffset: 3, dir: 'D' },
    ],
    title: '选修 · 四分全下扫律动（Em–Am–C–G）',
    desc: '选修扩展：每拍稳稳向下扫一次（1-2-3-4），作为指弹扫拍热身练换指型前第 4 拍不断拍，不计入指弹主线进度。',
    targetBpm: 68,
    tips: [
      '第 4 拍扫完手腕顺势抬起时，左手同时松弦换下一个和弦',
      '右手手臂像钟摆一样保持匀速上下摆动',
    ],
    guide: {
      purpose:
        '选修扩展课（不计入指弹主线进度）：把 Stage 2 练熟的 4 个指型放进 4/4 拍扫拍律动里热身，重点解决“一换指型右手就停下来等左手”的通病；指弹主线仍以分解与独奏小品为准。',
      whatYouLearn: [
        '看懂扫弦箭头谱：↓ = 从粗弦向细弦下扫，每个小节 4 拍',
        '选修扫拍技巧“抢半拍换指型”：第 4 拍扫完手腕回抬瞬间，左手立刻松开换下一个指型',
      ],
      steps: [
        '先听「示范听音」，感受 Em → Am → C → G 连续不断拍的律动',
        '切「慢 70%」或用「循环练习」，先开「跟弹学懂」确认每个和弦扫得清晰干净',
        '最后点「稳拍验收」，跟着节拍器每拍下扫一次；哪怕左手换慢了一点，右手也不要停',
      ],
      commonMistakes: [
        '换 C 或 Am 时顺手把 6 弦也大力扫进去导致声音浑浊：下扫起点稍微控制到 5 弦',
        '小节交界处拖拍：可点上方小节标签单独循环某一个小节反复练衔接',
      ],
      passCriteria: '68 BPM 稳拍命中 ≥ 12/16 拍且无明显错弦',
    },
  },
  {
    id: 's3-strum-folk',
    module: 4,
    kind: 'strum',
    beatsPerBar: 4,
    progression: ['C', 'G', 'Am', 'Em'],
    strumPattern: [
      { beatOffset: 0, dir: 'D', accent: true },
      { beatOffset: 1, dir: 'D' },
      { beatOffset: 1.5, dir: 'U' },
      { beatOffset: 2.5, dir: 'U', accent: true },
      { beatOffset: 3, dir: 'D' },
      { beatOffset: 3.5, dir: 'U' },
    ],
    title: '选修 · 切分扫弦律动（C–G–Am–Em）',
    desc: '选修扩展：经典 4/4 拍切分扫弦律动型——下 · 下上 · (空)上下上，作为节奏律动补充与指弹扫拍热身，不计入指弹主线进度。',
    targetBpm: 72,
    tips: [
      '第 2 拍半（2-and）空扫下去不碰弦，靠手腕律动带出切分感',
      '上扫只轻扫高音 1-3 弦即可，声音更清亮',
    ],
    guide: {
      purpose:
        '选修节奏律动课（不计入指弹主线进度）：学会 1645（C-G-Am-Em）切分扫弦律动，作为指弹之外的节奏补充与扫拍热身；指弹主线请优先完成 Stage 3 的分解与独奏小品。',
      whatYouLearn: [
        '掌握上扫 ↑ 技巧：手腕像甩水一样轻拂高音 1–3 弦，不要硬勾',
        '掌握“空扫”律动：口诀读作“下 — 下上 (空)上下上”，右手永远保持下上下上匀速摆动，第 3 拍下挥时故意不碰弦',
      ],
      steps: [
        '强烈建议先点「第1小节」按钮，开启「循环练习」，只按住 C 和弦把“下 - 下上 - (空)上下上”扫顺',
        '等右手不用脑子就能自动摆出节奏后，再切回「全部」挑战 4 个和弦连扫',
      ],
      commonMistakes: [
        '第 3 拍正拍忘记空扫导致右手方向反了：记住所有正拍（1、2、3、4）永远向下挥，所有反拍（&）永远向上挥',
        '上扫声音太重太刺耳：上扫只碰最细的 2–3 根弦就够了',
      ],
      passCriteria: '72 BPM 稳拍模式下连贯扫完 4 小节（清晰命中 ≥ 75%）',
    },
  },
]

export function getNextRecommendedLesson(completedIds: string[]): Lesson {
  const done = new Set(completedIds)
  for (const l of LESSONS) {
    if (l.module <= 3 && !done.has(l.id)) return l
  }
  return (
    LESSONS.find((l) => l.id === 's3-etude-romance') ??
    LESSONS.find((l) => l.id === 's4-travis') ??
    LESSONS[0]
  )
}

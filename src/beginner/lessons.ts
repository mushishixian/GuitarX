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
    desc: '经典流行四和弦进行，重点评估换和弦卡顿与跨小节衔接',
    progression: ['C', 'G', 'Am', 'Em'],
  },
  {
    id: 'C-Am-Dm-G',
    label: 'C – Am – Dm – G',
    desc: '常见分解伴奏进行，检验低音切换与右手稳定度',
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
  /** 0 = 开琴与认弦, 1 = 单音控制与入门旋律, 2 = 首批开放和弦, 3 = 基础伴奏与节奏, 4 = 专项体检与进阶 */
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
  { title: '开琴与认弦', goal: '确认声卡信号、认识 6 根空弦、看懂六线谱' },
  { title: '单音控制与旋律', goal: '单弦按实不打品，弹出你的第一段旋律' },
  { title: '首批开放和弦', goal: '逐根消灭闷弦，练熟 5 个核心和弦与流畅切换' },
  { title: '基础伴奏与节奏', goal: '把和弦放进稳定节奏，真正开始弹唱/伴奏' },
  { title: '专项体检与进阶', goal: '基本功深度体检，或按兴趣往指弹/Solo 进阶' },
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
  // Stage 0: 开琴与认弦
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
    title: '右手基础拨弦 p-i-m-a',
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

  // Stage 1: 单音控制与旋律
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
    title: '入门旋律：《欢乐颂》',
    desc: '第一把位 C 大调（只用 1–2 弦 0–3 品），弹出你的第一首经典旋律！',
    targetBpm: 72,
    tips: [
      '1 品用食指(1)、2 品用中指(2)、3 品用无名指(3)，空弦不按',
      '先用「跟弹学懂」弹熟音位，再切「稳拍验收」跟节拍连弹',
    ],
    guide: {
      purpose: '用前两课学会的单音按弦，直接弹出你的第一首完整旋律！同时认识吉他最常用的 1–3 品音位（C4、D4、E4、F4、G4）。',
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
    title: '入门旋律：《小星星》',
    desc: '第一把位 G 大调（3–1 弦 0–3 品），练习跨三根弦的旋律连贯度。',
    targetBpm: 72,
    tips: [
      '2 弦 3 品是 D4（无名指），2 弦 1 品是 C4（食指），3 弦 2 品是 A3（中指）',
      '每小节最后一拍留足两拍时值，别抢拍',
    ],
    guide: {
      purpose: '把旋律范围扩展到 3 弦（G3、A3），巩固跨弦跳转和长音保持（二分音符占满两拍）。',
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

  // Stage 2: 首批开放和弦
  {
    id: 's2-chord-em',
    module: 2,
    kind: 'chord_check',
    beatsPerBar: 4,
    chordNames: ['Em'],
    title: 'Em 和弦 · 逐弦验音',
    desc: '最简单的两指和弦：中指(2)按 5 弦 2 品，无名指(3)按 4 弦 2 品，从 6 弦到 1 弦逐根检查不闷音。',
    targetBpm: 56,
    tips: [
      '指尖立起来，避免无名指指腹碰到下面 3 弦空弦',
      '逐根拨响，哪根发黄/提示闷音就微调手指角度再拨一次',
    ],
    guide: {
      purpose: '进入吉他弹唱的核心——和弦！从最友好的两指和弦 Em 开始，并学会用「逐弦验音」把每根闷弦揪出来。',
      whatYouLearn: [
        '看懂竖版和弦图：左 6 弦右 1 弦，顶上 ○=空弦，×=不弹，彩色圆点里的数字是左手指号',
        '掌握 Em 按法：2 指（中指）按 5 弦 2 品、3 指（无名指）按 4 弦 2 品，其余 4 根弦全部空弦',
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
    title: 'Am 和弦 · 逐弦验音',
    desc: '5 弦起弹（6 弦尽量不碰），食指(1)按 2 弦 1 品，中指(2) 4 弦 2 品，无名指(3) 3 弦 2 品。',
    targetBpm: 56,
    tips: [
      '食指按 2 弦 1 品时最容易碰哑 1 弦空弦，虎口留出空隙把手指立起来',
      '从 5 弦开始往下逐根验音',
    ],
    guide: {
      purpose: 'Am 是流行歌里出镜率最高的小调和弦，手型和 Em 几乎一样，只是整体下移一根弦再加食指。',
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
    title: 'C 和弦 · 逐弦验音',
    desc: '5 弦起弹：无名指(3) 5 弦 3 品、中指(2) 4 弦 2 品、食指(1) 2 弦 1 品（3 弦、1 弦空弦）。',
    targetBpm: 56,
    tips: [
      '无名指按 5 弦 3 品容易压闷 4 弦，左手手腕稍微往前顶一点',
      '中指在 4 弦 2 品，小心别碰到 3 弦空弦',
    ],
    guide: {
      purpose: 'C 和弦是新手第一个“跨度较大”的三指和弦，必须保证横跨 3 个品格时中间的 3 弦和 1 弦空弦依然透亮。',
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
    title: 'G 与 D 和弦 · 逐弦验音',
    desc: '攻克最后两个常用开放和弦：G（6 弦起）与 D（4 弦起，不要按闷 1 弦）。',
    targetBpm: 56,
    tips: [
      'G 和弦注意 6 弦 3 品与 1 弦 3 品都按实',
      'D 和弦无名指按 2 弦 3 品时别碰到 1 弦 2 品的中指',
    ],
    guide: {
      purpose: '凑齐民谣最核心的“万能五大开放和弦”（Em、Am、C、G、D）。过完这课你就能弹唱绝大多数流行歌！',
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
    title: '两和弦切换：Em ↔ Am',
    desc: '中指和无名指保持“双指队形”整体下移一根弦，再加上食指！',
    targetBpm: 60,
    tips: [
      '中指和无名指同时移动，不要一根一根找位置',
      '目标：1 分钟内干净切换 30 次以上',
    ],
    guide: {
      purpose: '单个和弦按得再响，换不过去也没法弹歌。从手型最像的 Em ↔ Am 开始练“同步落指”。',
      whatYouLearn: [
        '两和弦切换核心诀窍：中指(2)和无名指(3)当作一个整体同时平移，不要一根根放',
        '学会看切换速度：每分钟干净切换 30 次（平均 2 秒内完成）就能顺畅伴奏慢歌',
      ],
      steps: [
        '先点「自由切换」，看屏幕上哪个和弦高亮就按好它并扫响一次，软件会自动切到下一个目标',
        '练顺手后点「60 秒挑战」，计时开始后在 1 分钟内尽量又快又干净地来回切换',
      ],
      commonMistakes: [
        '换 Am 时先放食指再慢吞吞找中指：试着三根手指在空中先摆好手型再一起落弦',
        '扫得太虚导致软件判别不清：每次换好后手腕干净往下扫一片即可',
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
    title: '两和弦切换：Am ↔ C（保留指）',
    desc: '食指(2弦1品)和中指(4弦2品)完全不动！只抬无名指在 3弦2品 与 5弦3品 之间切换。',
    targetBpm: 60,
    tips: [
      '把食指和中指死死钉在弦上当“支点”，只动无名指',
      '这是吉他手最早学会的省力换和弦技巧',
    ],
    guide: {
      purpose: '体会吉他最省力的“保留指（支点指）”换和弦法：和弦图里橙色标出的手指全程不要抬起！',
      whatYouLearn: [
        'Am 和 C 共用食指（2 弦 1 品）与中指（4 弦 2 品），换和弦时这两根手指一动不动',
        '只需要移动无名指（3 指）：Am 时按 3 弦 2 品，切 C 时跨过 4 弦按到 5 弦 3 品',
      ],
      steps: [
        '按好 Am，先用「自由切换」扫响一次',
        '保持食指和中指死死按住不动，只抬起无名指伸向 5 弦 3 品，立刻变成 C 和弦并扫响',
        '练顺后挑战「60 秒挑战」，体会几乎零延迟的极速切换',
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
    title: '两和弦切换：C ↔ G',
    desc: '中指与无名指同时向低音弦（6/5 弦）平移扩展，练熟弹唱最常用的 C-G 转换。',
    targetBpm: 60,
    tips: [
      '从 C 换 G 时，先找 6 弦 3 品和 5 弦 2 品，无名指顺势落到 1 弦 3 品',
      '提前在脑子里预想下一个和弦的手型',
    ],
    guide: {
      purpose: 'C ↔ G 是民谣弹唱中跨度最大的经典转换之一，练过这关，四和弦循环就难不倒你了。',
      whatYouLearn: [
        '没有保留指时如何靠“先找低音弦锚点”快速对齐指型',
        '切换时先落低音弦（6/5 弦）手指，因为扫弦/分解往往先弹低音',
      ],
      steps: [
        '先用「自由切换」慢速练 10 次，感受手指从“斜向收缩（C）”到“上下张开（G）”的张力变化',
        '切入「60 秒挑战」，每次扫响确认软件识别成功后再切下一个',
      ],
      commonMistakes: [
        'G 和弦小指/无名指漏掉 1 弦 3 品导致音色不对：换 G 时让无名指顺势扣住 1 弦',
        '急着抢扫没按实就下手：宁可慢半拍按实再扫，确保每次切换都干净有效',
      ],
      passCriteria: '60 秒挑战内完成 ≥ 20 次干净切换（熟练目标 28 次/分）',
    },
  },

  // Stage 3: 基础伴奏与节奏
  {
    id: 's3-strum-quarter',
    module: 3,
    kind: 'strum',
    beatsPerBar: 4,
    progression: ['Em', 'Am', 'C', 'G'],
    strumPattern: [
      { beatOffset: 0, dir: 'D', accent: true },
      { beatOffset: 1, dir: 'D' },
      { beatOffset: 2, dir: 'D', accent: true },
      { beatOffset: 3, dir: 'D' },
    ],
    title: '4/4 拍四分全下扫 · Em–Am–C–G',
    desc: '每拍稳稳向下扫一次（1-2-3-4），重点练换和弦前第 4 拍不断拍！',
    targetBpm: 68,
    tips: [
      '第 4 拍扫完手腕顺势抬起时，左手同时松弦换下一个和弦',
      '右手手臂像钟摆一样保持匀速上下摆动',
    ],
    guide: {
      purpose: '把 Stage 2 练熟的 4 个和弦放进真实的 4/4 拍伴奏律动里，重点解决“一换和弦右手就停下来等左手”的新手通病。',
      whatYouLearn: [
        '看懂扫弦箭头谱：↓ = 从粗弦向细弦下扫，每个小节 4 拍',
        '核心弹唱技巧“抢半拍换和弦”：第 4 拍扫完手腕回抬瞬间，左手立刻松开换下一个和弦',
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
    module: 3,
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
    title: '万能民谣扫弦 · C–G–Am–Em',
    desc: '最经典的 4/4 拍民谣扫弦型：下 · 下上 · (空)上下上，能伴奏几百首流行歌。',
    targetBpm: 72,
    tips: [
      '第 2 拍半（2-and）空扫下去不碰弦，靠手腕律动带出切分感',
      '上扫只轻扫高音 1-3 弦即可，声音更清亮',
    ],
    guide: {
      purpose: '学会被称为“民谣万能扫弦型”的 1645（C-G-Am-Em）伴奏。练会这一课，无数中文流行与民谣弹唱都可以直接上手！',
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
  {
    id: 's3-arp-53231323',
    module: 3,
    kind: 'arpeggio',
    beatsPerBar: 4,
    arp53231323: true,
    title: '4/4 万能分解 · 53231323',
    desc: '流行弹唱最常用的 4/4 拍分解伴奏型，支持空弦、单和弦与四和弦进行，多音防串扰实时检测。',
    targetBpm: 68,
    tips: [
      '强拍（根音 p 和 1 弦 a）略重，中间 3-2 弦轻柔稳定',
      '可先选「纯空弦」练稳右手，再切「C – G – Am – Em」',
    ],
    guide: {
      purpose: '与万能扫弦对应的“万能分解伴奏型”。适合抒情慢歌的主歌部分，让右手 p-i-m-a 在保持余音共振的同时颗颗分明。',
      whatYouLearn: [
        '记住 8 个八分音符指序：根音(p) - 3(i) - 2(m) - 3(i) - 1(a) - 3(i) - 2(m) - 3(i)',
        '学会根音随和弦切换：C/Am 用 p 弹 5 弦，G/Em 用 p 弹 6 弦，Dm 用 p 弹 4 弦',
      ],
      steps: [
        '建议先在上方组合条选「纯空弦」，开「循环练习」把右手 8 下拨弦练成自动反射',
        '再切「C 和弦循环」检查左手按住不动时高音弦是否依然清晰',
        '最后切「C – G – Am – Em」完成完整四和弦分解伴奏',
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
    title: '3/4 拍分解 · 532132 质量评估',
    desc: '三拍子经典分解伴奏（已修正为标准 3/4 拍节拍器）：实时评估四指音量平衡、节奏均匀度与和弦衔接。',
    targetBpm: 66,
    tips: [
      '先选「纯空弦」单独检查右手，再切到 C–G–Am–Em 测换和弦',
      '数着 “1-and-2-and-3-and” 六颗音等距，防“跛脚 532132”',
    ],
    guide: {
      purpose: '掌握三拍子（3/4 拍）抒情歌曲最常用的 532132 分解，并用专业声学评估检查自己有没有“跛脚节奏”或无名指音量发虚。',
      whatYouLearn: [
        '理解 3/4 拍：每小节 3 拍、共 6 个八分音符（数“1-2-3-4-5-6”均匀颗粒感）',
        '通过评估报告找出哪根手指音量偏弱、哪次换和弦拖慢了节奏',
      ],
      steps: [
        '先选「纯空弦」做一次 532132 稳拍体检，看右手四指音量差是否均匀',
        '再切「C – G – Am – Em」测真实伴奏下的换和弦连贯度',
        '如果报告提示某小节卡顿，直接点报告里的「只循环第 X 小节」专项突破',
      ],
      commonMistakes: [
        '把 532132 弹成“长短长短”的跛脚拍（前面快、最后 3-2 抢拍）：开着 3/4 节拍器稳住均匀度',
      ],
      passCriteria: '综合评估得分 ≥ 75 分（B 级以上）',
    },
  },

  // Stage 4: 专项体检与进阶
  {
    id: 's4-travis',
    module: 4,
    kind: 'arpeggio',
    beatsPerBar: 4,
    travisStage: true,
    title: 'Travis 交替低音指弹入门',
    desc: '进阶指弹分步练：先练拇指双低音交替 → 加入食指反拍 → 合成完整 Travis 图案。',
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
]

export function getNextRecommendedLesson(completedIds: string[]): Lesson {
  const done = new Set(completedIds)
  for (const l of LESSONS) {
    if (l.module <= 3 && !done.has(l.id)) return l
  }
  return LESSONS.find((l) => l.id === 's3-arp-532132') ?? LESSONS[0]
}

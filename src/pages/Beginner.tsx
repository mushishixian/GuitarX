import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  Bell,
  Check,
  Lock,
  ChevronDown,
  CircleUserRound,
  Mic,
  Pause,
  Play,
  Repeat,
} from 'lucide-react'

import { adaptiveWindowSize, detectPitch, frequencyToPitch } from '@/audio/pitch'
import { startGuitarInput, type GuitarInputHandle } from '@/audio/input'
import { detectChordName, scalePitchClasses } from '@/music/theory'
import { playNotes } from '@/audio/playback'
import { midiToFrequency } from '@/audio/synth'
import ThemeToggle from '@/components/ThemeToggle'
import AccentPicker from '@/components/AccentPicker'

// Open-string MIDI notes, low E (6弦) to high E (1弦).
const OPEN_MIDI = [40, 45, 50, 55, 59, 64]
const DISPLAY_LABELS = ['E', 'B', 'G', 'D', 'A', 'E'] // top (1弦) -> bottom (6弦)
const PATTERN_STARTS = [5, 8, 10, 12, 3]

const SCALES = [
  { id: 'all', label: '全部音阶', name: 'A小调五声音阶 (A Minor Pentatonic)', tonalName: 'A minor pentatonic' },
  { id: 'pent', label: '五声音阶 (Pentatonic)', name: 'A小调五声音阶 (A Minor Pentatonic)', tonalName: 'A minor pentatonic' },
  { id: 'major', label: '自然大调 (Major)', name: 'A自然大调 (A Major)', tonalName: 'A major' },
  { id: 'minor', label: '自然小调 (Minor)', name: 'A自然小调 (A Natural Minor)', tonalName: 'A minor' },
  { id: 'blues', label: '布鲁斯音阶 (Blues)', name: 'A布鲁斯音阶 (A Blues)', tonalName: 'A blues' },
  { id: 'caged', label: 'CAGED指型', name: 'A小调五声音阶 · CAGED指型', tonalName: 'A minor pentatonic' },
].map((s) => ({ ...s, pcs: scalePitchClasses(s.tonalName) }))

type ScaleId = (typeof SCALES)[number]['id']
type PracticeMode = 'follow' | 'speed' | 'sight'

interface ScaleNote {
  midi: number
  fret: number
  /** 0 = 6弦 (low E) ... 5 = 1弦 (high E) */
  stringIdx: number
  /** right-hand finger: p (thumb), i, m, a */
  finger?: string
  /** beat offset within the loop (quarter = 1); same-beat notes sound together */
  beat?: number
  /** bass (thumb) vs melody voice, for volume-balance feedback */
  voice?: 'bass' | 'treble'
  accent?: boolean
  /** explicit left-hand finger 1-4; falls back to position heuristic when unset */
  leftFinger?: number
}

function voiceOf(note: ScaleNote): 'bass' | 'treble' {
  return note.voice ?? (note.finger === 'p' ? 'bass' : 'treble')
}

/** Beat of a note; lessons without explicit beats are eighth-note sequences. */
function beatOf(note: ScaleNote, idx: number): number {
  return note.beat ?? idx * 0.5
}

/** Fingerstyle main path: 4 stages. The scale lesson is an elective side-lab, not on this path. */
const STAGES = [
  { title: '触弦与定置', goal: '右手四指各守一弦，拇指与高音指互不干扰' },
  { title: '拇指独立 · Travis 入门', goal: '拇指稳走低音，高音指只管分解，眼睛不用看右手' },
  { title: '开放和弦分解伴奏', goal: '左手换指型、右手图案不变，四个和弦连成循环' },
  { title: '双层与小品', goal: '低音打底 + 无名指旋律，完整弹一首短曲（即将推出）' },
] as const

function n(stringIdx: number, fret: number, finger: string, extra?: Partial<ScaleNote>): ScaleNote {
  return { midi: OPEN_MIDI[stringIdx] + fret, fret, stringIdx, finger, ...extra }
}

interface Lesson {
  id: string
  module: number
  title: string
  desc: string
  targetBpm: number
  pass: string
  tips?: string[]
  scale?: boolean
  /** warmup item: always available, not required to unlock the next lesson */
  warmup?: boolean
  /** elective side-lab lesson: always available, off the main path */
  elective?: boolean
  /** generated from OPEN_CHORDS × selected arpeggio pattern over `progression` */
  chordArp?: boolean
  progression?: string[]
  notes?: ScaleNote[]
  locked?: boolean
}

/** Open chords: frets/fingers indexed by stringIdx (0 = 6弦 low E), null = muted. */
interface ChordShape {
  name: string
  frets: Array<number | null>
  fingers: Array<number | null>
}

const OPEN_CHORDS: ChordShape[] = [
  { name: 'Em', frets: [0, 2, 2, 0, 0, 0], fingers: [null, 2, 3, null, null, null] },
  { name: 'Am', frets: [null, 0, 2, 2, 1, 0], fingers: [null, null, 2, 3, 1, null] },
  { name: 'C', frets: [null, 3, 0, 0, 1, 0], fingers: [null, 3, null, null, 1, null] },
  { name: 'G', frets: [3, 2, 0, 0, 0, 3], fingers: [1, 2, null, null, null, 4] },
  { name: 'D', frets: [null, null, 0, 2, 3, 2], fingers: [null, null, null, 1, 3, 2] },
  { name: 'Dm', frets: [null, null, 0, 2, 3, 1], fingers: [null, null, null, 2, 3, 1] },
]

type ArpPatternId = 'pima' | 'waltz' | 'travis'

const ARP_PATTERNS: Array<{ id: ArpPatternId; label: string; beatsPerBar: number }> = [
  { id: 'pima', label: '分解伴奏 p-i-m-a（4/4）', beatsPerBar: 4 },
  { id: 'waltz', label: '华尔兹分解（3/4）', beatsPerBar: 3 },
  { id: 'travis', label: 'Travis 交替低音（4/4）', beatsPerBar: 4 },
]

/** One bar of arpeggiated notes for a chord, starting at `startBeat`. */
function chordArpBar(chord: ChordShape, pattern: ArpPatternId, startBeat: number): ScaleNote[] {
  const root = chord.frets.findIndex((f) => f !== null)
  const otherBass = root + 1 < 6 && chord.frets[root + 1] !== null ? root + 1 : root
  const at = (stringIdx: number, finger: string, beatOff: number, accent = false): ScaleNote | null => {
    const fret = chord.frets[stringIdx]
    if (fret === null || fret === undefined) return null
    return n(stringIdx, fret, finger, {
      beat: startBeat + beatOff,
      voice: finger === 'p' ? 'bass' : 'treble',
      accent,
      leftFinger: chord.fingers[stringIdx] ?? undefined,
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
    .filter((x): x is ScaleNote => x !== null)
}

function chordArpNotes(progression: string[], pattern: ArpPatternId): ScaleNote[] {
  const beatsPerBar = ARP_PATTERNS.find((p) => p.id === pattern)?.beatsPerBar ?? 4
  return progression.flatMap((name, i) => {
    const chord = OPEN_CHORDS.find((c) => c.name === name)
    return chord ? chordArpBar(chord, pattern, i * beatsPerBar) : []
  })
}

/** Am shape notes used by the Travis scaffold lessons (root A string, other bass E on D string 2nd fret). */
const amChord = OPEN_CHORDS.find((c) => c.name === 'Am')!

const LESSONS: Lesson[] = [
  {
    id: 'm0-l1',
    module: 0,
    warmup: true,
    title: '空弦 i–m 交替热身',
    desc: '坐姿稳定，手腕放松；食指与中指交替弹空弦，从 6 弦走到 1 弦再返回，先求均匀不求快。',
    targetBpm: 60,
    pass: '上下行弹完无误音，偏差 ±35 音分内',
    tips: ['指尖触弦，靠手指第一个关节发力，不要点头', 'i、m 音量尽量一致，慢就是快'],
    notes: [0, 1, 2, 3, 4, 5, 4, 3, 2, 1].map((s, i) => n(s, 0, i % 2 === 0 ? 'i' : 'm')),
  },
  {
    id: 'm0-l2',
    module: 0,
    title: '右手定置 p-i-m-a 空弦分解',
    desc: '定置：拇指悬在 5 弦，食指落在 3 弦、中指 2 弦、无名指 1 弦上方待命，依次弹响建立四指分工。',
    targetBpm: 60,
    pass: '一轮 8 个音完整弹完，节奏不断',
    tips: ['拇指靠侧面发力，不要整只手晃', '无名指最弱，单独慢练多弹几遍', '弹完手指停回定置位置，不要满场跑'],
    notes: [n(1, 0, 'p'), n(3, 0, 'i'), n(4, 0, 'm'), n(5, 0, 'a'), n(1, 0, 'p'), n(3, 0, 'i'), n(4, 0, 'm'), n(5, 0, 'a')],
  },
  {
    id: 'm0-l3',
    module: 0,
    title: 'i–m–a 高音弦滚动',
    desc: '食指、中指、无名指依次在 3–2–1 弦滚动：i 落 3 弦、m 落 2 弦、a 落 1 弦，模拟指弹伴奏的高音层。',
    targetBpm: 60,
    pass: '滚动两轮不断拍，a 音清晰不断线',
    tips: ['每根手指只弹自己负责的那根弦', '无名指发力靠第一个关节，和 i、m 一样独立'],
    notes: [
      n(3, 0, 'i'), n(4, 0, 'm'), n(5, 0, 'a', { accent: true }),
      n(3, 0, 'i'), n(4, 0, 'm'), n(5, 0, 'a', { accent: true }),
    ],
  },
  {
    id: 'm0-l4',
    module: 0,
    title: 'p–a 捏音（同拍双音）',
    desc: '拇指弹 5 弦与无名指弹 1 弦同一拍一起响（pinch）：判定认可一组里的任一音高，重点是两指同时落下。',
    targetBpm: 60,
    pass: '连续 6 次捏音两指齐落，节奏不断',
    tips: ['拇指与无名指像捏住一样同时发力', '高音 1 弦不要抢拍，低音先落一点点即可'],
    notes: [0, 1, 2].flatMap((bar) => [
      n(1, 0, 'p', { beat: bar * 2, voice: 'bass', accent: true }),
      n(5, 0, 'a', { beat: bar * 2, voice: 'treble', accent: true }),
      n(0, 0, 'p', { beat: bar * 2 + 1, voice: 'bass' }),
      n(4, 0, 'm', { beat: bar * 2 + 1, voice: 'treble' }),
    ]),
  },
  {
    id: 'm1-l1',
    module: 1,
    title: 'i–m 交替单音（1 弦）',
    desc: '只在 1 弦上用食指和中指交替弹 5 品与 8 品两个音，练到不需要看手指的交替速度。',
    targetBpm: 72,
    pass: '交替一轮不断拍，误音率 <10%',
    tips: ['弹完一根手指立刻停回弦上方待命', '不要用手腕画圈，手指独立运动'],
    notes: [n(5, 5, 'i', { leftFinger: 1 }), n(5, 8, 'm', { leftFinger: 4 }), n(5, 5, 'i', { leftFinger: 1 }), n(5, 8, 'm', { leftFinger: 4 })],
  },
  {
    id: 'm1-l2',
    module: 1,
    title: '拇指低音 6-5-4 轮替（只练 p）',
    desc: 'Travis 热身：只用拇指在 6–5–4 弦轮替走低音根音，先把低音节奏练稳，再加高音手指。',
    targetBpm: 66,
    pass: '两轮轮替不断拍，拍点自己数得清',
    tips: ['拇指只在低音区 3 根弦内移动，不要越过 3 弦', '四拍一个循环：强拍落重音'],
    notes: [n(0, 0, 'p', { voice: 'bass', accent: true }), n(1, 0, 'p', { voice: 'bass' }), n(2, 0, 'p', { voice: 'bass' }), n(1, 0, 'p', { voice: 'bass' }), n(0, 0, 'p', { voice: 'bass', accent: true }), n(1, 0, 'p', { voice: 'bass' }), n(2, 0, 'p', { voice: 'bass' }), n(1, 0, 'p', { voice: 'bass' })],
  },
  {
    id: 'm1-l3',
    module: 1,
    elective: true,
    title: 'A 小调五声音阶 · 低/中/高把位练习',
    desc: '选修实验室：五声音阶上下行，右手用 i–m 交替，同时练左手伸展与跨弦。',
    targetBpm: 72,
    pass: '慢速上下行完整一遍，音准 ±25 音分内',
    scale: true,
  },
  {
    id: 'm2-l1',
    module: 1,
    title: 'Travis 第1阶 · 只弹拇指双低音（Am）',
    desc: '脚手架第一步：只用拇指在 Am 的根音（5 弦空弦）与另一根低音（4 弦 2 品 E）之间交替。',
    targetBpm: 60,
    pass: '双低音循环一轮不断拍，根音落强拍',
    tips: ['先只想拇指这一件事，数清拍再加高音', '另一根低音 E 按 Am 指型：中指按 4 弦 2 品'],
    notes: [0, 1].flatMap((bar) => [
      n(1, 0, 'p', { beat: bar * 4, voice: 'bass', accent: true, leftFinger: amChord.fingers[1] ?? undefined }),
      n(2, 2, 'p', { beat: bar * 4 + 1, voice: 'bass', leftFinger: 2 }),
      n(1, 0, 'p', { beat: bar * 4 + 2, voice: 'bass' }),
      n(2, 2, 'p', { beat: bar * 4 + 3, voice: 'bass', leftFinger: 2 }),
    ]),
  },
  {
    id: 'm2-l2',
    module: 1,
    title: 'Travis 第2阶 · 拇指 + 食指（Am）',
    desc: '第二步：拇指双低音不变，食指只补 3 弦空弦——高音层先只加一根手指。',
    targetBpm: 63,
    pass: '循环不断拍，低音不抢高音的拍',
    tips: ['食指只认 3 弦，弹完停回定置', '拇指节奏先走稳，食指跟在后面'],
    notes: [0, 1].flatMap((bar) => [
      n(1, 0, 'p', { beat: bar * 4, voice: 'bass', accent: true }),
      n(3, 0, 'i', { beat: bar * 4 + 0.5, voice: 'treble' }),
      n(2, 2, 'p', { beat: bar * 4 + 1, voice: 'bass', leftFinger: 2 }),
      n(3, 0, 'i', { beat: bar * 4 + 1.5, voice: 'treble' }),
      n(1, 0, 'p', { beat: bar * 4 + 2, voice: 'bass' }),
      n(3, 0, 'i', { beat: bar * 4 + 2.5, voice: 'treble' }),
      n(2, 2, 'p', { beat: bar * 4 + 3, voice: 'bass', leftFinger: 2 }),
      n(3, 0, 'i', { beat: bar * 4 + 3.5, voice: 'treble' }),
    ]),
  },
  {
    id: 'm2-l3',
    module: 1,
    title: 'Travis 第3阶 · 完整图案（Am）',
    desc: '第三步：拇指交替低音 + i–m–a 高音分解合成完整的 Travis 图案，低音拍与高音拍不要黏在一起。',
    targetBpm: 66,
    pass: '完整图案循环不断，低音拍点稳定',
    tips: ['无名指 a 落强拍时把旋律音弹亮', '拇指不要越过 3 弦，高音归手管'],
    notes: [
      n(1, 0, 'p', { beat: 0, voice: 'bass', accent: true }),
      n(3, 0, 'i', { beat: 0.5, voice: 'treble' }),
      n(2, 2, 'p', { beat: 1, voice: 'bass', leftFinger: 2 }),
      n(4, 0, 'm', { beat: 1.5, voice: 'treble' }),
      n(5, 0, 'a', { beat: 2, voice: 'treble', accent: true }),
      n(3, 0, 'i', { beat: 2.5, voice: 'treble' }),
      n(2, 2, 'p', { beat: 3, voice: 'bass', leftFinger: 2 }),
      n(4, 0, 'm', { beat: 3.5, voice: 'treble' }),
    ],
  },
  {
    id: 'm3-l0',
    module: 2,
    title: '单和弦分解 · Em',
    desc: '只用 Em 一个和弦把右手图案练熟：先单和弦，后面的课只换左手指型、右手保持不变。',
    targetBpm: 63,
    pass: '单和弦图案循环不断拍，低音根音落在强拍',
    tips: ['左手按住 Em 就别动，全部注意力给右手指序', '图案切换在下方课程设置里换'],
    chordArp: true,
    progression: ['Em', 'Em'],
  },
  {
    id: 'm2-l4',
    module: 2,
    title: 'C–G 和弦分解循环',
    desc: 'C 和弦与 G 和弦各用一组 p-i-m-a 分解连成循环，左手换和弦的同时右手模式保持一致。',
    targetBpm: 66,
    pass: '两个和弦循环一轮不断拍',
    tips: ['换和弦时高音模式先走，左手后跟', '分解要有呼吸感，不要一串平均音'],
    notes: [
      n(1, 3, 'p', { beat: 0, voice: 'bass', accent: true, leftFinger: 3 }), n(3, 0, 'i', { beat: 0.5 }), n(4, 1, 'm', { beat: 1, leftFinger: 1 }), n(5, 0, 'a', { beat: 1.5, accent: true }),
      n(0, 3, 'p', { beat: 2, voice: 'bass', leftFinger: 1 }), n(3, 0, 'i', { beat: 2.5 }), n(5, 0, 'a', { beat: 3, accent: true }), n(4, 0, 'm', { beat: 3.5 }),
    ],
  },
  {
    id: 'm3-l1',
    module: 2,
    title: '开放和弦分解伴奏 · Em–Am–C–G',
    desc: '用同一右手图案扫过 Em–Am–C–G 四个开放和弦：左手只换指型，右手模式保持一致。下方可切换图案。',
    targetBpm: 66,
    pass: '四个和弦循环一遍不断拍，换和弦处不卡顿',
    tips: ['换和弦提前半拍预备，右手不要停', '低音根音落在强拍，高音旋律音略突出'],
    chordArp: true,
    progression: ['Em', 'Am', 'C', 'G'],
  },
  {
    id: 'm3-l2',
    module: 2,
    title: 'D–Dm 指型切换分解',
    desc: 'D 与 Dm 只差一根手指（1 弦 2 品与 1 品）：保持右手图案不变，练左手最小移动量的换和弦。',
    targetBpm: 63,
    pass: 'D–Dm–G–Em 循环一遍不断拍，换指型处不闷弦',
    tips: ['D 到 Dm 只动 1 弦那根手指，其余三指不要松开', '闷弦多半是换指时压到了相邻弦'],
    chordArp: true,
    progression: ['D', 'Dm', 'G', 'Em'],
  },
  { id: 'm4-l1', module: 3, title: '旋律与伴奏双层（即将推出）', desc: '高音弦旋律与分解伴奏同时进行。', targetBpm: 66, pass: '—', locked: true },
  { id: 'm5-l1', module: 3, title: '击弦/勾弦/滑音（即将推出）', desc: '无起音音高变化的连音技巧。', targetBpm: 60, pass: '—', locked: true },
  { id: 'm6-l1', module: 3, title: '完整指弹作品（即将推出）', desc: '卡农进行上的指弹小品。', targetBpm: 80, pass: '—', locked: true },
]

const panel = 'rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4  '

function generateNotes(pcs: readonly number[], startFret: number): ScaleNote[] {
  const set = new Set(pcs)
  const notes: ScaleNote[] = []
  OPEN_MIDI.forEach((open, stringIdx) => {
    let taken = 0
    for (let fret = startFret; fret <= 12 && taken < 2; fret++) {
      const midi = open + fret
      if (set.has(midi % 12)) {
        notes.push({ midi, fret, stringIdx })
        taken++
      }
    }
  })
  return notes
}

function noteName(midi: number): string {
  return frequencyToPitch(midiToFrequency(midi)).note
}

type LabelMode = 'note' | 'fret' | 'none'

/** Left-hand finger (1-4): explicit when set, else position-relative fret; null for open strings. */
export function leftFingerFor(note: ScaleNote, notes: ScaleNote[]): number | null {
  if (note.leftFinger !== undefined) return note.leftFinger
  if (note.fret === 0) return null
  const fretted = notes.filter((n) => n.fret > 0)
  const positionStart = fretted.length ? Math.min(...fretted.map((n) => n.fret)) : 0
  return Math.min(4, Math.max(1, note.fret - positionStart + 1))
}

function Fretboard({
  notes,
  targetIdx,
  doneCount,
  highlightIdx,
  labelMode,
  showRightFinger,
  showLeftFinger,
}: {
  notes: ScaleNote[]
  targetIdx: number
  doneCount: number
  highlightIdx: number | null
  labelMode: LabelMode
  showRightFinger: boolean
  showLeftFinger: boolean
}) {
  const W = 780
  const H = 330
  const left = 44
  const right = W - 16
  const top = 34
  const rowGap = (H - top - 44) / 5
  const fretX = (fret: number) => left + ((right - left) * fret) / 12
  const rowY = (displayRow: number) => top + displayRow * rowGap
  const displayRowOf = (stringIdx: number) => 5 - stringIdx
  const leftFingerOf = (note: ScaleNote) => leftFingerFor(note, notes)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" aria-hidden>
      {Array.from({ length: 13 }, (_, fret) => (
        <g key={fret}>
          <line
            x1={fretX(fret)}
            y1={top - 6}
            x2={fretX(fret)}
            y2={top + 5 * rowGap + 6}
            stroke={fret === 0 ? '#a1a1aa' : 'var(--gauge-border)'}
            strokeWidth={fret === 0 ? 5 : 1.2}
          />
          <text x={fretX(fret)} y={top - 14} textAnchor="middle" fontSize="15" fill="var(--gauge-label)">
            {fret}
          </text>
        </g>
      ))}
      {DISPLAY_LABELS.map((label, row) => (
        <g key={row}>
          <line
            x1={left}
            y1={rowY(row)}
            x2={right}
            y2={rowY(row)}
            stroke="var(--gauge-border)"
            strokeWidth={row % 2 === 0 ? 1.4 : 1}
          />
          <text x={left - 14} y={rowY(row) + 6} textAnchor="end" fontSize="18" fill="var(--gauge-label)">
            {label}
          </text>
        </g>
      ))}
      {[3, 5, 7, 9].map((fret) => (
        <circle
          key={fret}
          cx={fretX(fret) - (right - left) / 24}
          cy={rowY(2.5)}
          r="7"
          fill="var(--gauge-tick)"
          opacity="0.55"
        />
      ))}
      {notes.map((note, i) => {
        // Open-string notes sit half a fret left of the nut; clamp so the circle isn't clipped.
        const cx = Math.max(21, fretX(note.fret) - (right - left) / 24)
        const cy = rowY(displayRowOf(note.stringIdx))
        const isTarget = highlightIdx === null ? i === targetIdx : i === highlightIdx
        const isDone = highlightIdx === null && i < doneCount
        return (
          <g key={`${note.stringIdx}-${note.fret}-${i}`}>
            <circle
              cx={cx}
              cy={cy}
              r="19"
              style={{ fill: isDone ? '#10b981' : 'var(--acc-hex)' }}
              opacity={isTarget || isDone ? 1 : 0.75}
            />
            {labelMode !== 'none' && (
              <text x={cx} y={cy + 6} textAnchor="middle" fontSize="19" fill="#fff">
                {labelMode === 'note' ? noteName(note.midi).replace(/\d+$/, '') : note.fret}
              </text>
            )}
            {showRightFinger && note.finger && (
              <g>
                <circle cx={cx + 17} cy={cy + 15} r="10" style={{ fill: 'var(--acc-hex)' }} stroke="#fff" strokeWidth="1.5" />
                <text
                  x={cx + 17}
                  y={cy + 19}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill="#fff"
                >
                  {note.finger}
                </text>
              </g>
            )}
            {showLeftFinger && leftFingerOf(note) !== null && (
              <text x={cx} y={cy + 36} textAnchor="middle" fontSize="16" fontWeight="600" fill="var(--gauge-label)">
                {leftFingerOf(note)}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function TabStaff({
  notes,
  playheadIdx,
}: {
  notes: ScaleNote[]
  playheadIdx: number
}) {
  const rowY = (displayRow: number) => 10 + displayRow * 15
  // Horizontal position follows beat (not index) so same-beat pinch notes align.
  const totalBeats = Math.max(0.5, ...notes.map((note, i) => beatOf(note, i) + 0.5))
  const xOf = (i: number) => 8 + (beatOf(notes[i], i) / totalBeats) * 86
  return (
    <div className="relative h-24" aria-hidden>
      {Array.from({ length: 6 }, (_, row) => (
        <span
          key={row}
          className="absolute left-10 right-2 h-px bg-[var(--track)] "
          style={{ top: rowY(row) }}
        />
      ))}
      <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[10px] leading-tight text-[var(--faint)]">
        T
        <br />A
        <br />B
      </span>
      {playheadIdx >= 0 && notes[playheadIdx] && (
        <span
          className="absolute top-0 h-full w-0.5 bg-[rgb(var(--acc))]"
          style={{ left: `${xOf(playheadIdx)}%` }}
        />
      )}
      {notes.map((note, i) => (
        <span
          key={i}
          className={`absolute -translate-x-1/2 text-sm ${
            i === playheadIdx ? 'font-bold text-[rgb(var(--acc))]' : 'text-[var(--faint)]'
          }`}
          style={{
            left: `${xOf(i)}%`,
            top: rowY(5 - note.stringIdx) - 8,
          }}
        >
          {note.fret}
          {note.finger && (
            <span className="block text-center text-[10px] leading-none text-[rgb(var(--acc))]">
              {note.finger}
            </span>
          )}
        </span>
      ))}
    </div>
  )
}

const COMPLETED_KEY = 'guitarx.beginner.completed'
const BPM_KEY = 'guitarx.beginner.bpm'

function loadCompleted(): string[] {
  try {
    const raw = localStorage.getItem(COMPLETED_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function loadBpmMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(BPM_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

function formatInputError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError') return '浏览器未授权音频权限：请点地址栏图标允许后重试。'
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return '未找到音频设备，请插好声卡后重试。'
    if (e.name === 'NotReadableError') return '声卡被其他程序占用，请关闭占用程序后重试。'
  }
  return e instanceof Error ? e.message : String(e)
}

interface JudgeFeedback {
  kind: 'correct' | 'wrong' | 'unclear'
  cents?: number
  detectedMidi?: number
  expectedMidi: number
  timingMs: number | null
}

interface RoundStats {
  correct: number
  wrong: number
  unclear: number
  avgAbsTimingMs: number | null
  bassAvg: number | null
  trebleAvg: number | null
}

function freshStats() {
  return { correct: 0, wrong: 0, unclear: 0, timing: [] as number[], bassPeak: [] as number[], treblePeak: [] as number[] }
}

export default function BeginnerPage() {
  const [scaleId, setScaleId] = useState<ScaleId>('pent')
  const [patternIdx, setPatternIdx] = useState(0)
  const [arpPattern, setArpPattern] = useState<ArpPatternId>('pima')
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('follow')
  const [currentIdx, setCurrentIdx] = useState(0)
  const [demoIdx, setDemoIdx] = useState<number | null>(null)
  const [feedback, setFeedback] = useState<JudgeFeedback | null>(null)
  const [roundStats, setRoundStats] = useState<RoundStats | null>(null)
  const [loop, setLoop] = useState(true)
  const [bpmByLesson, setBpmByLesson] = useState<Record<string, number>>(loadBpmMap)
  const [bpm, setBpm] = useState(() => loadBpmMap()['m0-l1'] ?? LESSONS[0].targetBpm)
  const [playing, setPlaying] = useState(false)
  const [liveRunning, setLiveRunning] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null)
  const [labelMode, setLabelMode] = useState<LabelMode>('note')
  const [showRightFinger, setShowRightFinger] = useState(true)
  const [showLeftFinger, setShowLeftFinger] = useState(true)
  const [selectedLessonId, setSelectedLessonId] = useState('m0-l1')
  /** Active stage tab in the vertical path rail. */
  const [openStage, setOpenStage] = useState(0)
  const [completedLessons, setCompletedLessons] = useState<string[]>(loadCompleted)

  const scale = SCALES.find((s) => s.id === scaleId) ?? SCALES[1]
  const lesson = LESSONS.find((l) => l.id === selectedLessonId) ?? LESSONS[0]
  const notes = useMemo<ScaleNote[]>(() => {
    if (lesson.scale) {
      return generateNotes(scale.pcs, PATTERN_STARTS[patternIdx]).map((note, i) => ({
        ...note,
        finger: i % 2 === 0 ? 'i' : 'm',
      }))
    }
    if (lesson.chordArp) return chordArpNotes(lesson.progression ?? [], arpPattern)
    return lesson.notes ?? []
  }, [lesson, scale, patternIdx, arpPattern])
  const orderedNotes = notes
  const totalBeats = notes.length ? Math.max(...notes.map((n, i) => beatOf(n, i) + 0.5)) : 0

  // Sequential unlock on the main path: a lesson opens once the previous
  // path lesson is done. Warmup and elective lessons are always open.
  const unlockedLessons = LESSONS.filter((l) => !l.locked && !l.warmup && !l.elective)
  const isUnlocked = (l: Lesson) => {
    if (l.locked) return false
    if (l.warmup || l.elective) return true
    const i = unlockedLessons.findIndex((x) => x.id === l.id)
    return i <= 0 || completedLessons.includes(unlockedLessons[i - 1].id)
  }

  useEffect(() => {
    try {
      localStorage.setItem(COMPLETED_KEY, JSON.stringify(completedLessons))
    } catch {
      // storage unavailable: progress just stays in-memory
    }
  }, [completedLessons])
  useEffect(() => {
    try {
      localStorage.setItem(BPM_KEY, JSON.stringify(bpmByLesson))
    } catch {
      // storage unavailable: BPM just stays in-memory
    }
  }, [bpmByLesson])

  const notesRef = useRef(orderedNotes)
  const idxRef = useRef(0)
  const loopRef = useRef(loop)
  const playingRef = useRef(playing)
  const modeRef = useRef(practiceMode)
  const bpmRef = useRef(bpm)
  const lessonIdRef = useRef(selectedLessonId)
  const totalBeatsRef = useRef(totalBeats)
  const statsRef = useRef(freshStats())
  const onsetRef = useRef<{ at: number; peak: number; lastMidi: number; stable: number } | null>(null)
  const armedRef = useRef(true)
  const prevRmsRef = useRef(0)
  const lastFreqRef = useRef(0)
  const anchorRef = useRef(0)
  const loopCountRef = useRef(0)
  const handleRef = useRef<GuitarInputHandle | null>(null)
  const rafRef = useRef(0)
  const frameRef = useRef(new Float32Array(8192))
  const aliveRef = useRef(true)
  const demoTimersRef = useRef<number[]>([])

  useEffect(() => {
    notesRef.current = orderedNotes
  }, [orderedNotes])
  useEffect(() => {
    loopRef.current = loop
  }, [loop])
  useEffect(() => {
    playingRef.current = playing
  }, [playing])
  useEffect(() => {
    modeRef.current = practiceMode
  }, [practiceMode])
  useEffect(() => {
    bpmRef.current = bpm
  }, [bpm])
  useEffect(() => {
    lessonIdRef.current = selectedLessonId
  }, [selectedLessonId])
  useEffect(() => {
    totalBeatsRef.current = totalBeats
  }, [totalBeats])
  useEffect(() => () => {
    aliveRef.current = false
    cancelAnimationFrame(rafRef.current)
    handleRef.current?.stop()
    handleRef.current = null
    demoTimersRef.current.forEach((t) => window.clearTimeout(t))
  }, [])

  const resetProgress = () => {
    idxRef.current = 0
    loopCountRef.current = 0
    statsRef.current = freshStats()
    onsetRef.current = null
    armedRef.current = true
    anchorRef.current = 0
    playingRef.current = false
    setPlaying(false)
    setCurrentIdx(0)
    setFeedback(null)
    setRoundStats(null)
    setDemoIdx(null)
    demoTimersRef.current.forEach((t) => window.clearTimeout(t))
    demoTimersRef.current = []
  }

  const snapshotStats = () => {
    const s = statsRef.current
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
    const avgAbs = avg(s.timing.map(Math.abs))
    setRoundStats({
      correct: s.correct,
      wrong: s.wrong,
      unclear: s.unclear,
      avgAbsTimingMs: avgAbs !== null ? Math.round(avgAbs) : null,
      bassAvg: avg(s.bassPeak),
      trebleAvg: avg(s.treblePeak),
    })
  }

  // Loop finished by playing through every note: grade it, and on a pass mark
  // the lesson complete and raise its stored BPM by 5.
  const finishLoop = () => {
    const s = statsRef.current
    const judged = s.correct + s.wrong + s.unclear
    const accuracy = judged > 0 ? s.correct / judged : 0
    const threshold = modeRef.current === 'speed' ? 0.7 : 0.8
    if (judged >= 1 && accuracy >= threshold) {
      const id = lessonIdRef.current
      setCompletedLessons((prev) => (prev.includes(id) ? prev : [...prev, id]))
      const next = Math.min(160, bpmRef.current + 5)
      if (next !== bpmRef.current) {
        setBpm(next)
        setBpmByLesson((prev) => ({ ...prev, [id]: next }))
      }
    }
    snapshotStats()
    loopCountRef.current++
    statsRef.current = freshStats()
    if (loopRef.current) {
      idxRef.current = 0
      setCurrentIdx(0)
    } else {
      idxRef.current = notesRef.current.length
      setCurrentIdx(notesRef.current.length)
      playingRef.current = false
      setPlaying(false)
    }
  }

  // Judge one onset against the expected note group (same-beat notes are one
  // pinch: monophonic pitch detection can only hear one of them, so any member
  // at the right pitch counts). Follow/sight wait for a correct pitch; speed
  // advances on every judged onset and records timing vs the count-in anchor.
  const judgeOnset = (detected: { frequency: number; midi: number } | null, onsetAt: number, peak: number) => {
    const list = notesRef.current
    const idx = idxRef.current
    if (idx >= list.length) return
    const group = [list[idx]]
    for (let j = idx + 1; j < list.length && Math.abs(beatOf(list[j], j) - beatOf(list[idx], idx)) < 0.01; j++) {
      group.push(list[j])
    }
    let bestCents: number | null = null
    if (detected) {
      for (const member of group) {
        const target = midiToFrequency(member.midi)
        // Fold an octave-up detector error back before comparing.
        for (const freq of [detected.frequency, detected.frequency / 2]) {
          const cents = 1200 * Math.log2(freq / target)
          if (bestCents === null || Math.abs(cents) < Math.abs(bestCents)) bestCents = cents
        }
      }
    }
    const correct = detected !== null && bestCents !== null && Math.abs(bestCents) <= 35
    let timingMs: number | null = null
    if (modeRef.current === 'speed' && anchorRef.current > 0) {
      const expectedAt =
        anchorRef.current +
        (loopCountRef.current * totalBeatsRef.current + beatOf(list[idx], idx)) * (60000 / bpmRef.current)
      timingMs = Math.round(onsetAt - expectedAt)
      statsRef.current.timing.push(timingMs)
    }
    const s = statsRef.current
    if (correct) s.correct++
    else if (detected) s.wrong++
    else s.unclear++
    ;(voiceOf(list[idx]) === 'bass' ? s.bassPeak : s.treblePeak).push(peak)
    setFeedback({
      kind: correct ? 'correct' : detected ? 'wrong' : 'unclear',
      cents: bestCents !== null ? Math.round(bestCents) : undefined,
      detectedMidi: detected?.midi,
      expectedMidi: list[idx].midi,
      timingMs,
    })
    snapshotStats()
    onsetRef.current = null
    if (correct || modeRef.current === 'speed') {
      const next = idx + group.length
      if (next >= list.length) finishLoop()
      else {
        idxRef.current = next
        setCurrentIdx(next)
      }
    }
  }

  const stopListen = () => {
    cancelAnimationFrame(rafRef.current)
    handleRef.current?.stop()
    handleRef.current = null
    setLiveRunning(false)
  }

  // Real sound-card input: onset = short-window RMS jump; pitch is judged
  // ~110ms after the attack once two frames agree (same path as Tuner).
  const startListen = async () => {
    if (handleRef.current) return
    setLiveError(null)
    let handle: GuitarInputHandle
    try {
      handle = await startGuitarInput()
    } catch (e) {
      if (aliveRef.current) setLiveError(formatInputError(e))
      return
    }
    if (!aliveRef.current) {
      handle.stop()
      return
    }
    handleRef.current = handle
    setLiveRunning(true)
    setDeviceLabel(handle.stream.getAudioTracks()[0]?.label || '声卡输入')
    // Permission may have eaten the speed count-in: re-anchor now that we can click.
    if (modeRef.current === 'speed' && playingRef.current) scheduleCountIn()
    const frame = frameRef.current
    let lastTryAt = 0
    const draw = (now: number) => {
      rafRef.current = requestAnimationFrame(draw)
      if (handleRef.current !== handle) return
      handle.analyser.getFloatTimeDomainData(frame)
      let sum = 0
      const tailStart = frame.length - 2048
      for (let i = tailStart; i < frame.length; i++) sum += (frame[i] ?? 0) ** 2
      const rms = Math.sqrt(sum / 2048)
      const gate = 0.012
      if (onsetRef.current && now - onsetRef.current.at < 300) {
        onsetRef.current.peak = Math.max(onsetRef.current.peak, rms)
      }
      if (armedRef.current && rms > gate && rms > prevRmsRef.current * 1.55) {
        onsetRef.current = { at: now, peak: rms, lastMidi: -1, stable: 0 }
        armedRef.current = false
      } else if (rms < gate * 0.55) {
        armedRef.current = true
      }
      prevRmsRef.current = rms
      const onset = onsetRef.current
      if (!onset) return
      if (!playingRef.current) {
        onsetRef.current = null
        return
      }
      if (now - onset.at > 650) {
        judgeOnset(null, onset.at, onset.peak)
        return
      }
      if (now - onset.at < 110 || now - lastTryAt < 50) return
      lastTryAt = now
      const expected = notesRef.current[idxRef.current]
      const fallbackFreq = expected ? midiToFrequency(expected.midi) : 82.4
      const windowSize = Math.min(frame.length, adaptiveWindowSize(handle.sampleRate, lastFreqRef.current || fallbackFreq))
      const detected = detectPitch(frame.subarray(frame.length - windowSize), handle.sampleRate, 0.72)
      if (!detected) return
      onset.stable = detected.midi === onset.lastMidi ? onset.stable + 1 : 1
      onset.lastMidi = detected.midi
      lastFreqRef.current = detected.frequency
      if (onset.stable >= 2) judgeOnset(detected, onset.at, onset.peak)
    }
    rafRef.current = requestAnimationFrame(draw)
  }

  // shortcut: changing BPM mid-run does not re-anchor the speed schedule; press 节拍连练 again to restart.
  const scheduleCountIn = () => {
    anchorRef.current = performance.now() + 4 * (60000 / bpmRef.current)
    const ctx = handleRef.current?.context
    if (!ctx) return
    const secPerBeat = 60 / bpmRef.current
    const t0 = ctx.currentTime + 0.08
    for (let i = 0; i < 4; i++) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.value = i === 0 ? 2000 : 1200
      const at = t0 + i * secPerBeat
      gain.gain.setValueAtTime(0.18, at)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.045)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 0.05)
    }
  }

  const playDemo = () => {
    demoTimersRef.current.forEach((t) => window.clearTimeout(t))
    demoTimersRef.current = []
    const secPerBeat = 60 / bpm
    void playNotes(
      orderedNotes.map((note, i) => ({
        freq: midiToFrequency(note.midi),
        atSec: beatOf(note, i) * secPerBeat,
        durSec: secPerBeat * 0.9,
      })),
    )
    orderedNotes.forEach((_, i) => {
      demoTimersRef.current.push(
        window.setTimeout(() => setDemoIdx(i), beatOf(orderedNotes[i], i) * secPerBeat * 1000),
      )
    })
    demoTimersRef.current.push(
      window.setTimeout(() => setDemoIdx(null), totalBeats * secPerBeat * 1000 + 100),
    )
  }

  const selectScale = (id: ScaleId) => {
    setScaleId(id)
    resetProgress()
  }

  const selectPattern = (idx: number) => {
    setPatternIdx(idx)
    resetProgress()
  }

  const selectLesson = (next: Lesson) => {
    if (next.locked || !isUnlocked(next)) return
    setSelectedLessonId(next.id)
    if (!next.elective) setOpenStage(next.module)
    setBpm(bpmByLesson[next.id] ?? next.targetBpm)
    resetProgress()
  }

  const scalePositions: Array<{ id: 'low' | 'mid' | 'high'; label: string; patterns: number[] }> = [
    { id: 'low', label: '低把位', patterns: [4] },
    { id: 'mid', label: '中把位', patterns: [0, 1] },
    { id: 'high', label: '高把位', patterns: [2, 3] },
  ]

  const activePositionId = lesson.scale
    ? scalePositions.find((p) => p.patterns.includes(patternIdx))?.id
    : null

  const goScalePosition = (patterns: readonly number[]) => {
    const next =
      patterns.length > 1 && patterns.includes(patternIdx)
        ? patterns[(patterns.indexOf(patternIdx) + 1) % patterns.length]
        : patterns[0]
    setSelectedLessonId('m1-l3')
    setPatternIdx(next)
    resetProgress()
  }

  const startPractice = (mode: PracticeMode) => {
    setPracticeMode(mode)
    modeRef.current = mode
    resetProgress()
    playingRef.current = true
    setPlaying(true)
    if (mode === 'speed') scheduleCountIn()
    if (!handleRef.current) void startListen()
  }

  const lessonChord =
    lesson.module >= 2 && lesson.notes ? detectChordName(lesson.notes.map((n) => n.midi)) : null

  const currentNote = orderedNotes[currentIdx]
  const progressPct =
    orderedNotes.length === 0
      ? 0
      : Math.min(100, Math.round((currentIdx / orderedNotes.length) * 100))

  const nextLesson = (() => {
    const i = unlockedLessons.findIndex((l) => l.id === lesson.id)
    return i >= 0 ? unlockedLessons[i + 1] : undefined
  })()

  // Practice as 3 steps of one lesson; sight-reading is a no-labels follow variant.
  const stepBtnClass = (active: boolean) =>
    `rounded-lg border px-3 py-2 text-sm transition-colors ${
      active
        ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
        : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--sunken)]    dark:hover:bg-[var(--sunken)]'
    }`
  const renderPracticeSteps = () => (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className={stepBtnClass(false)} onClick={playDemo}>
        1 示范试听
      </button>
      <button
        type="button"
        className={stepBtnClass(practiceMode === 'follow')}
        aria-pressed={practiceMode === 'follow'}
        onClick={() => startPractice('follow')}
      >
        2 跟弹
      </button>
      <button
        type="button"
        className={stepBtnClass(practiceMode === 'speed')}
        aria-pressed={practiceMode === 'speed'}
        onClick={() => startPractice('speed')}
      >
        3 节拍连练
      </button>
      <button
        type="button"
        className={stepBtnClass(practiceMode === 'sight')}
        aria-pressed={practiceMode === 'sight'}
        title="隐藏音名/品位标注，自己认指板"
        onClick={() => startPractice('sight')}
      >
        视奏（无标注）
      </button>
    </span>
  )

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-3  lg:px-6">
        <div className="min-w-0">
          <p className="text-xs text-[var(--faint)]">
            吉他入门 / 现代指弹 · {lesson.elective ? '选修 · 音阶与指板实验室' : STAGES[lesson.module].title} /
          </p>
          <p className="truncate font-medium">
            {lesson.scale
              ? `${scale.name.replace(/\(.*\)/, '').trim()} (Pattern ${patternIdx + 1})`
              : lesson.title}
          </p>
        </div>
        <button
          type="button"
          onClick={() => (liveRunning ? stopListen() : void startListen())}
          title={liveError ?? (liveRunning ? '点击停止声卡监听' : '点击开启声卡监听（线路输入）')}
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${
            liveError
              ? 'border-red-500/40 bg-red-500/10 text-red-500'
              : liveRunning
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)] hover:bg-[var(--track)]    dark:hover:bg-[var(--sunken)]'
          }`}
        >
          <Mic className="size-4 shrink-0" aria-hidden />
          <span className="truncate">
            {liveError
              ? `监听失败：${liveError}`
              : liveRunning
                ? `声卡监听中 · ${deviceLabel ?? '音频输入'}`
                : '开启声卡监听'}
          </span>
        </button>
        <span className="ml-auto flex items-center gap-2">
          <span className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-sm  ">
            <span className="text-[var(--faint)]">{bpm} BPM · 4/4 拍</span>
            <button
              type="button"
              onClick={() => setPlaying((v) => !v)}
              aria-label={playing ? '暂停' : '播放'}
              className="text-[var(--faint)] hover:text-[var(--text)]  dark:hover:text-white"
            >
              {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            </button>
            <input
              type="range"
              min={50}
              max={160}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="w-20 accent-[rgb(var(--acc))]"
              aria-label="速度 BPM"
            />
          </span>
          <span className="hidden rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-sm whitespace-nowrap text-[var(--muted)]    2xl:block">
            本轮进度：{progressPct}%
          </span>
          <AccentPicker />
          <ThemeToggle />
          <button type="button" className="rounded-lg p-1.5 text-[var(--faint)] hover:bg-[var(--track)]  dark:hover:bg-[var(--sunken)]">
            <Bell className="size-5" aria-hidden />
          </button>
          <button type="button" className="rounded-lg p-1.5 text-[var(--faint)] hover:bg-[var(--track)]  dark:hover:bg-[var(--sunken)]">
            <CircleUserRound className="size-5" aria-hidden />
          </button>
        </span>
      </header>

      <main className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:p-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[minmax(0,1fr)] xl:overflow-visible">
        <div className="flex min-h-0 min-w-0 flex-col gap-4 xl:flex-row">
          <section className={`${panel} flex w-full shrink-0 flex-col xl:w-52 xl:min-h-0`} aria-label="指弹学习路径">
            <h2 className="text-sm font-semibold">指弹学习路径</h2>
            <div className="mt-2 flex gap-1.5 overflow-x-auto xl:flex-col xl:overflow-visible" role="tablist" aria-label="学习阶段">
              {STAGES.map((stage, si) => {
                const main = LESSONS.filter((l) => l.module === si && !l.locked && !l.warmup && !l.elective)
                const done = main.filter((l) => completedLessons.includes(l.id)).length
                const selected = openStage === si
                return (
                  <button
                    key={stage.title}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setOpenStage(si)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-left transition-colors xl:w-full ${
                      selected
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)]'
                        : 'border-[var(--border)] hover:bg-[var(--sunken)]  dark:hover:bg-[var(--sunken)]'
                    }`}
                  >
                    <span className="block text-[11px] text-[var(--faint)]">
                      Stage {si + 1}{main.length > 0 ? ` · ${done}/${main.length}` : ''}
                    </span>
                    <span className="block text-[13px] font-medium whitespace-nowrap xl:whitespace-normal">{stage.title}</span>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 hidden text-xs text-[var(--faint)] xl:block">{STAGES[openStage]?.goal}</p>
            <div className="mt-2 flex max-h-56 min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-0.5 xl:max-h-none">
              {LESSONS.filter((l) => l.module === openStage && !l.elective).map((l) => {
                const lessonLocked = l.locked || !isUnlocked(l)
                return (
                  <button
                    key={l.id}
                    type="button"
                    disabled={lessonLocked}
                    title={l.locked ? '即将推出' : lessonLocked ? '完成上一课后解锁' : l.title}
                    onClick={() => selectLesson(l)}
                    className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1 text-left text-[13px] transition-colors ${
                      lessonLocked
                        ? 'cursor-not-allowed border-[var(--border)] text-[var(--ghost)] opacity-60  dark:text-[var(--ghost)]'
                        : selectedLessonId === l.id
                          ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                          : 'border-[var(--border)] hover:bg-[var(--sunken)]  dark:hover:bg-[var(--sunken)] '
                    }`}
                  >
                    {completedLessons.includes(l.id) ? (
                      <Check className="size-3.5 shrink-0 text-emerald-500" aria-hidden />
                    ) : lessonLocked ? (
                      <Lock className="size-3.5 shrink-0 text-[var(--ghost)]" aria-hidden />
                    ) : (
                      <span className="size-3.5 shrink-0" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{l.title}</span>
                    {l.warmup && (
                      <span className="shrink-0 rounded-full bg-[var(--sunken)] px-1.5 py-0.5 text-[10px] text-[var(--faint)] ">
                        热身
                      </span>
                    )}
                    {bpmByLesson[l.id] !== undefined && (
                      <span className="hidden shrink-0 text-xs text-[var(--faint)] min-[1500px]:inline ">
                        最佳 {bpmByLesson[l.id]}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            <div className="mt-2 border-t border-[var(--border)] pt-2 ">
              <h3 className="text-xs font-medium text-[var(--faint)]">选修 · 音阶与指板实验室</h3>
              <div className="mt-1.5 flex flex-col gap-1">
                {LESSONS.filter((l) => l.elective).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    title={l.title}
                    onClick={() => selectLesson(l)}
                    className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1 text-left text-[13px] transition-colors ${
                      selectedLessonId === l.id
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] hover:bg-[var(--sunken)]  dark:hover:bg-[var(--sunken)] '
                    }`}
                  >
                    {completedLessons.includes(l.id) ? (
                      <Check className="size-3.5 shrink-0 text-emerald-500" aria-hidden />
                    ) : (
                      <span className="size-3.5 shrink-0" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate">{l.title}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
          {lesson.scale ? (
          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">音阶专项练习 · 循环渐进</h2>
              <div className="flex flex-wrap gap-1">
                {SCALES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => selectScale(s.id)}
                    className={`rounded-md px-2.5 py-1 text-xs ${
                      scaleId === s.id
                        ? 'bg-[var(--track)] font-medium text-[var(--text)]  dark:text-white'
                        : 'text-[var(--faint)] hover:bg-[var(--track)]  dark:hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => selectPattern((patternIdx + 1) % PATTERN_STARTS.length)}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-2 text-sm  "
                title="点击切换指型"
              >
                当前音阶：{scale.name} · 第{patternIdx + 1}把位/指型 (Pattern {patternIdx + 1})
                <ChevronDown className="size-4 text-[var(--faint)]" aria-hidden />
              </button>
              <span className="ml-auto">{renderPracticeSteps()}</span>
            </div>
          </section>
          ) : (
          <section className={panel}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <div className="min-w-64 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold">{lesson.title}</h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] ${
                      completedLessons.includes(lesson.id)
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                        : 'bg-[rgb(var(--acc)/0.1)] text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                    }`}
                  >
                    {completedLessons.includes(lesson.id) ? '已完成' : '进行中'}
                  </span>
                  {lessonChord && (
                    <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--faint)]  ">
                      推测和弦：{lessonChord}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm text-[var(--faint)]" title={lesson.desc}>{lesson.desc}</p>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm ">
                <span className="text-xs text-[var(--faint)]">目标速度</span>
                <span className="font-semibold">{lesson.targetBpm} BPM</span>
                {bpmByLesson[lesson.id] !== undefined && (
                  <span className="text-xs text-[var(--faint)]">最佳 {bpmByLesson[lesson.id]}</span>
                )}
              </div>
              {renderPracticeSteps()}
            </div>
            {lesson.chordArp && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-sm">
                <span className="text-xs text-[var(--faint)]">
                  分解图案（{lesson.progression?.join(' – ')}）：
                </span>
                {ARP_PATTERNS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={arpPattern === p.id}
                    onClick={() => {
                      setArpPattern(p.id)
                      resetProgress()
                    }}
                    className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                      arpPattern === p.id
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]   dark:hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </section>
          )}

          <section className={`${panel} flex min-h-0 flex-1 flex-col`}>
            <div className="mb-2 flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
              <p
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
                  feedback?.kind === 'correct' || !feedback
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                    : 'bg-red-500/10 text-red-500'
                }`}
              >
                <span className={`size-1.5 rounded-full ${feedback && feedback.kind !== 'correct' ? 'bg-red-500' : 'bg-emerald-500'}`} />
                {feedback?.kind === 'correct'
                  ? `正确 · ${noteName(feedback.expectedMidi)}${feedback.cents !== undefined ? ` ${feedback.cents > 0 ? '+' : ''}${feedback.cents} 音分` : ''}${feedback.timingMs !== null && feedback.timingMs !== undefined ? ` · 节奏偏差 ${feedback.timingMs > 0 ? '+' : ''}${feedback.timingMs}ms` : ''}`
                  : feedback?.kind === 'wrong'
                    ? `弹的是 ${feedback.detectedMidi !== undefined ? noteName(feedback.detectedMidi) : '?'}，要 ${noteName(feedback.expectedMidi)}，再试一次`
                    : feedback?.kind === 'unclear'
                      ? '音高不清晰：可能没按实或闷弦了'
                      : currentNote
                        ? liveRunning
                          ? `正在弹奏：${noteName(currentNote.midi)}`
                          : '点「开启声卡监听」后照着弹，系统实时判定'
                        : '本轮已弹完，太棒了'}
              </p>
              {roundStats && (roundStats.correct + roundStats.wrong + roundStats.unclear) > 0 && (
                <span className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs whitespace-nowrap text-[var(--faint)]  ">
                  正确率 {Math.round((roundStats.correct / Math.max(1, roundStats.correct + roundStats.wrong + roundStats.unclear)) * 100)}%
                  {roundStats.avgAbsTimingMs !== null ? ` · 平均节奏偏差 ±${roundStats.avgAbsTimingMs}ms` : ''}
                  {roundStats.bassAvg !== null && roundStats.trebleAvg !== null && roundStats.trebleAvg > 0
                    ? ` · 低音/高音音量 ${(roundStats.bassAvg / roundStats.trebleAvg).toFixed(2)}`
                    : ''}
                </span>
              )}
              {showRightFinger && currentNote?.finger && (
                <span className="rounded-full border border-[rgb(var(--acc)/0.5)] bg-[rgb(var(--acc)/0.15)] px-2.5 py-1 text-sm font-semibold text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]">
                  右手 {currentNote.finger}
                </span>
              )}
              {showLeftFinger && currentNote && leftFingerFor(currentNote, notes) !== null && (
                <span className="rounded-full border border-[var(--border2)] px-2.5 py-1 text-sm font-semibold text-[var(--muted)]  ">
                  左手 {leftFingerFor(currentNote, notes)}
                </span>
              )}
              <p className="ml-auto rounded-full border border-[var(--border)] px-2.5 py-1 text-xs whitespace-nowrap text-[var(--faint)]  ">
                下一音：
                {currentNote ? (
                  <span className="text-emerald-500">{noteName(currentNote.midi)}</span>
                ) : (
                  '已弹完'
                )}
              </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {lesson.scale && (
              <span className="flex items-center gap-1 text-xs text-[var(--faint)]">
                音阶把位：
                {scalePositions.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => goScalePosition(pos.patterns)}
                    className={`rounded-md border px-2 py-1 transition-colors ${
                      activePositionId === pos.id
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] hover:bg-[var(--sunken)]  dark:hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </span>
              )}
              <span className="flex flex-wrap items-center gap-1 text-xs text-[var(--faint)]">
                标注：
                {(
                  [
                    ['note', '音名'],
                    ['fret', '品位'],
                    ['none', '无'],
                  ] as Array<[LabelMode, string]>
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={labelMode === value}
                    onClick={() => setLabelMode(value)}
                    className={`rounded-md border px-2 py-1 transition-colors ${
                      labelMode === value
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] hover:bg-[var(--sunken)]  dark:hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={showRightFinger}
                  onClick={() => setShowRightFinger((v) => !v)}
                  className={`rounded-md border px-2 py-1 transition-colors ${
                    showRightFinger
                      ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                      : 'border-[var(--border)] text-[var(--ghost)] hover:bg-[var(--sunken)]  dark:text-[var(--ghost)] dark:hover:bg-[var(--sunken)]'
                  }`}
                >
                  右手指 p/i/m/a
                </button>
                <button
                  type="button"
                  aria-pressed={showLeftFinger}
                  onClick={() => setShowLeftFinger((v) => !v)}
                  className={`rounded-md border px-2 py-1 transition-colors ${
                    showLeftFinger
                      ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))] dark:text-[rgb(var(--acc))]'
                      : 'border-[var(--border)] text-[var(--ghost)] hover:bg-[var(--sunken)]  dark:text-[var(--ghost)] dark:hover:bg-[var(--sunken)]'
                  }`}
                >
                  左手指 1–4
                </button>
              </span>
              </div>
            </div>
            <div className="min-h-[300px] flex-1">
            <Fretboard
              notes={notes}
              labelMode={practiceMode === 'sight' ? 'none' : labelMode}
              showRightFinger={showRightFinger}
              showLeftFinger={showLeftFinger}
              targetIdx={currentIdx}
              doneCount={currentIdx}
              highlightIdx={
                demoIdx !== null
                  ? (() => {
                      const at = orderedNotes[demoIdx]
                      return at
                        ? notes.findIndex(
                            (n) => n.midi === at.midi && n.stringIdx === at.stringIdx,
                          )
                        : null
                    })()
                  : null
              }
            />
            </div>
            <p className="text-center text-sm text-[var(--faint)]">
              {currentNote?.finger === 'p'
                ? '拇指 p：低音稳住落在强拍，音量略突出'
                : currentNote?.accent
                  ? '重音：把这根旋律弦弹亮一点'
                  : '手指弹完停回定置位置，靠第一个关节发力'}
            </p>
          </section>
          </div>
        </div>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <section className={panel}>
            <h2 className="font-semibold">练习要点与提示 (Practice Tips)</h2>
            {lesson.tips ? (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-[var(--muted)]">
                {lesson.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            ) : (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-[var(--muted)]">
                <li>
                  <span className="font-medium text-[var(--text)] dark:text-white">动作要领：</span>
                  拇指抵在琴颈后中部，手指垂直按弦
                </li>
                <li>
                  <span className="font-medium text-[var(--text)] dark:text-white">拨弦技巧：</span>
                  食指、中指交替（i–m），弹完停回弦上方待命
                </li>
                <li>
                  <span className="font-medium text-[var(--text)] dark:text-white">练习挑战：</span>
                  保持节奏连贯，误音率低于 5%
                </li>
              </ol>
            )}
            <div className="mt-4 space-y-1.5 border-t border-[var(--border)] pt-3 text-sm text-[var(--faint)]  ">
              <p>
                <span className="font-medium text-[var(--text)] dark:text-white">过关标准：</span>
                {lesson.pass}
                {bpmByLesson[lesson.id] !== undefined && `（最佳 ${bpmByLesson[lesson.id]} BPM）`}
              </p>
              {nextLesson ? (
                <p>
                  下一课：
                  <button
                    type="button"
                    disabled={!isUnlocked(nextLesson)}
                    onClick={() => selectLesson(nextLesson)}
                    className="font-medium text-[rgb(var(--acc))] underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-[var(--ghost)] disabled:no-underline dark:text-[rgb(var(--acc))]"
                  >
                    {nextLesson.title} →
                  </button>
                  {!isUnlocked(nextLesson) && '（过关后解锁）'}
                </p>
              ) : (
                !lesson.elective &&
                !lesson.warmup && <p>已学完当前主线课程，Stage 4「双层与小品」即将推出。</p>
              )}
            </div>
          </section>

          <section className={panel}>
            <TabStaff notes={orderedNotes} playheadIdx={Math.min(currentIdx, orderedNotes.length - 1)} />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3 text-sm text-[var(--faint)]  ">
              <span>
                速度练习：<span className="text-[var(--text)] dark:text-[var(--text)]">{bpm} BPM</span>（本课目标：{lesson.targetBpm} BPM，过关自动 +5）
              </span>
              <button
                type="button"
                onClick={() => setLoop((v) => !v)}
                className="ml-auto flex items-center gap-1.5"
                aria-pressed={loop}
              >
                <Repeat className="size-4" aria-hidden />
                循环
                <span
                  className={`relative h-5 w-9 rounded-full transition-colors ${loop ? 'bg-[rgb(var(--acc))]' : 'bg-[var(--track)] '}`}
                >
                  <span
                    className={`absolute top-0.5 size-4 rounded-full bg-[var(--panel)] transition-all ${loop ? 'left-4.5' : 'left-0.5'}`}
                  />
                </span>
              </button>
              <span className="flex items-center gap-1.5">
                <AudioLines className="size-4" aria-hidden />
                音频指库
              </span>
              <span>
                难度评分：
                <span className="ml-1 rounded-md bg-[var(--track)] px-1.5 py-0.5 text-[11px] text-[var(--muted)]  ">
                  入门 · Lvl 2
                </span>
              </span>
            </div>
          </section>
        </div>
      </main>
    </>
  )
}

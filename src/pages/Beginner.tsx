import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  Bell,
  Cable,
  Check,
  Lock,
  ChevronDown,
  CircleUserRound,
  Flame,
  Pause,
  Play,
  Repeat,
  Rocket,
} from 'lucide-react'

import { analyzeTone, frequencyToPitch } from '@/audio/pitch'
import { detectChordName, scalePitchClasses } from '@/music/theory'
import { playNotes } from '@/audio/playback'
import { midiToFrequency, pluckTone } from '@/audio/synth'
import ThemeToggle from '@/components/ThemeToggle'

const SAMPLE_RATE = 44100
// Open-string MIDI notes, low E (6弦) to high E (1弦).
const OPEN_MIDI = [40, 45, 50, 55, 59, 64]
const DISPLAY_LABELS = ['E', 'B', 'G', 'D', 'A', 'E'] // top (1弦) -> bottom (6弦)
const PATTERN_STARTS = [5, 8, 10, 12, 3]
const PATTERN_PROGRESS = ['Active, 82%', '未解锁 45%', '未解锁', '未解锁', '未解锁']
// PATTERN_STARTS order [5, 8, 10, 12, 3] -> position labels
const PATTERN_POS_LABEL = ['中把位', '中把位', '高把位', '高把位', '低把位']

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
}

const MODULES = [
  { title: '准备与触弦', locked: false },
  { title: '拨弦基本功', locked: false },
  { title: '拇指独立性 Travis', locked: false },
  { title: '和弦分解伴奏', locked: true },
  { title: '旋律与伴奏双层', locked: true },
  { title: '指弹技巧', locked: true },
  { title: '完整指弹作品', locked: true },
] as const

function n(stringIdx: number, fret: number, finger: string): ScaleNote {
  return { midi: OPEN_MIDI[stringIdx] + fret, fret, stringIdx, finger }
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
  notes?: ScaleNote[]
  locked?: boolean
}

const LESSONS: Lesson[] = [
  {
    id: 'm0-l1',
    module: 0,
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
    title: 'p-i-m-a 空弦分解',
    desc: '拇指落在 5 弦，食指 3 弦、中指 2 弦、无名指 1 弦，依次弹响，感受四根手指的分工。',
    targetBpm: 60,
    pass: '一轮 8 个音完整弹完，节奏不断',
    tips: ['拇指靠侧面发力，不要整只手晃', '无名指最弱，单独慢练多弹几遍'],
    notes: [n(1, 0, 'p'), n(3, 0, 'i'), n(4, 0, 'm'), n(5, 0, 'a'), n(1, 0, 'p'), n(3, 0, 'i'), n(4, 0, 'm'), n(5, 0, 'a')],
  },
  {
    id: 'm1-l1',
    module: 1,
    title: 'i–m 交替单音（1 弦）',
    desc: '只在 1 弦上用食指和中指交替弹 5 品与 8 品两个音，练到不需要看手指的交替速度。',
    targetBpm: 72,
    pass: '交替 16 次不断拍，误音率 <10%',
    tips: ['弹完一根手指立刻停回弦上方待命', '不要用手腕画圈，手指独立运动'],
    notes: [n(5, 5, 'i'), n(5, 8, 'm'), n(5, 5, 'i'), n(5, 8, 'm'), n(5, 5, 'i'), n(5, 8, 'm'), n(5, 5, 'i'), n(5, 8, 'm')],
  },
  {
    id: 'm1-l2',
    module: 1,
    title: 'A 小调五声音阶 · 低/中/高把位练习',
    desc: '左手把位热身：第五把位五声音阶上下行，右手用 i–m 交替，同时练左手伸展与跨弦。',
    targetBpm: 72,
    pass: '慢速上下行完整一遍，音准 ±25 音分内',
    scale: true,
  },
  {
    id: 'm2-l1',
    module: 2,
    title: 'Am 拇指交替低音（Travis 入门）',
    desc: '拇指在 5 弦与 4 弦（2 品 E）之间交替走低音，食指、中指、无名指在高音弦做分解——先慢到能同时想清两件事。',
    targetBpm: 66,
    pass: '低音拍点误差 <60ms，循环不断',
    tips: ['先只弹拇指的两个低音找节奏', '拇指不要越过 3 弦，高音归手管'],
    notes: [n(1, 0, 'p'), n(3, 0, 'i'), n(2, 2, 'p'), n(4, 0, 'm'), n(5, 0, 'a'), n(1, 0, 'p'), n(3, 0, 'i'), n(2, 2, 'p')],
  },
  {
    id: 'm2-l2',
    module: 2,
    title: 'C–G 和弦分解循环',
    desc: 'C 和弦与 G 和弦各用一组 p-i-m-a 分解连成循环，左手换和弦的同时右手模式保持一致。',
    targetBpm: 66,
    pass: '两个和弦循环 4 遍不断拍',
    tips: ['换和弦时高音模式先走，左手后跟', '分解要有呼吸感，不要一串平均音'],
    notes: [
      n(1, 3, 'p'), n(3, 0, 'i'), n(4, 1, 'm'), n(5, 0, 'a'),
      n(0, 3, 'p'), n(3, 0, 'i'), n(5, 0, 'a'), n(4, 0, 'm'),
    ],
  },
  { id: 'm3-l1', module: 3, title: '和弦分解伴奏（即将推出）', desc: 'Em–Am–C–G 进行的分解伴奏循环。', targetBpm: 72, pass: '—', locked: true },
  { id: 'm4-l1', module: 4, title: '旋律与伴奏双层（即将推出）', desc: '高音弦旋律与分解伴奏同时进行。', targetBpm: 66, pass: '—', locked: true },
  { id: 'm5-l1', module: 5, title: '击弦/勾弦/滑音（即将推出）', desc: '无起音音高变化的连音技巧。', targetBpm: 60, pass: '—', locked: true },
  { id: 'm6-l1', module: 6, title: '完整指弹作品（即将推出）', desc: '卡农进行上的指弹小品。', targetBpm: 80, pass: '—', locked: true },
]

const panel = 'rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60'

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

/** Left-hand finger (1-4) from position-relative fret; null for open strings. */
export function leftFingerFor(note: ScaleNote, notes: ScaleNote[]): number | null {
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
        const cx = fretX(note.fret) - (right - left) / 24
        const cy = rowY(displayRowOf(note.stringIdx))
        const isTarget = highlightIdx === null ? i === targetIdx : i === highlightIdx
        const isDone = highlightIdx === null && i < doneCount
        return (
          <g key={`${note.stringIdx}-${note.fret}-${i}`}>
            <circle
              cx={cx}
              cy={cy}
              r="19"
              fill={isDone ? '#10b981' : isTarget ? '#8b5cf6' : '#6366f1'}
              opacity={isTarget || isDone ? 1 : 0.75}
            />
            {labelMode !== 'none' && (
              <text x={cx} y={cy + 6} textAnchor="middle" fontSize="19" fill="#fff">
                {labelMode === 'note' ? noteName(note.midi).replace(/\d+$/, '') : note.fret}
              </text>
            )}
            {showRightFinger && note.finger && (
              <g>
                <circle cx={cx + 17} cy={cy + 15} r="10" fill="#7c3aed" stroke="#fff" strokeWidth="1.5" />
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
  return (
    <div className="relative h-24" aria-hidden>
      {Array.from({ length: 6 }, (_, row) => (
        <span
          key={row}
          className="absolute left-10 right-2 h-px bg-zinc-300 dark:bg-zinc-700"
          style={{ top: rowY(row) }}
        />
      ))}
      <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[10px] leading-tight text-zinc-500">
        T
        <br />A
        <br />B
      </span>
      {playheadIdx >= 0 && notes[playheadIdx] && (
        <span
          className="absolute top-0 h-full w-0.5 bg-violet-500"
          style={{ left: `${8 + (playheadIdx / Math.max(1, notes.length - 1)) * 86}%` }}
        />
      )}
      {notes.map((note, i) => (
        <span
          key={i}
          className={`absolute -translate-x-1/2 text-sm ${
            i === playheadIdx ? 'font-bold text-violet-500' : 'text-zinc-500 dark:text-zinc-400'
          }`}
          style={{
            left: `${8 + (i / Math.max(1, notes.length - 1)) * 86}%`,
            top: rowY(5 - note.stringIdx) - 8,
          }}
        >
          {note.fret}
          {note.finger && (
            <span className="block text-center text-[10px] leading-none text-violet-500">
              {note.finger}
            </span>
          )}
        </span>
      ))}
    </div>
  )
}

function PatternThumb({
  notes,
  start,
  active,
}: {
  notes: ScaleNote[]
  start: number
  active: boolean
}) {
  const inWindow = notes.filter((n) => n.fret >= start && n.fret < start + 5)
  return (
    <svg viewBox="0 0 100 64" className="w-full" aria-hidden>
      {Array.from({ length: 6 }, (_, row) => (
        <line key={`s${row}`} x1="8" y1={8 + row * 10} x2="92" y2={8 + row * 10} stroke="var(--gauge-border)" />
      ))}
      {Array.from({ length: 6 }, (_, col) => (
        <line key={`f${col}`} x1={8 + col * 16.8} y1="4" x2={8 + col * 16.8} y2="60" stroke="var(--gauge-border)" />
      ))}
      {inWindow.map((n) => (
        <circle
          key={`${n.stringIdx}-${n.fret}`}
          cx={8 + (n.fret - start + 0.5) * 16.8}
          cy={8 + (5 - n.stringIdx) * 10}
          r="4.5"
          fill={active ? '#8b5cf6' : '#6366f1'}
          opacity={active ? 1 : 0.7}
        />
      ))}
    </svg>
  )
}

export default function BeginnerPage() {
  const [scaleId, setScaleId] = useState<ScaleId>('pent')
  const [patternIdx, setPatternIdx] = useState(0)
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('follow')
  const [currentIdx, setCurrentIdx] = useState(0)
  const [demoIdx, setDemoIdx] = useState<number | null>(null)
  const [lastCorrect, setLastCorrect] = useState<boolean | null>(null)
  const [loopsDone, setLoopsDone] = useState(0)
  const [loop, setLoop] = useState(true)
  const [bpm, setBpm] = useState(92)
  const [playing, setPlaying] = useState(true)
  const [labelMode, setLabelMode] = useState<LabelMode>('note')
  const [showRightFinger, setShowRightFinger] = useState(true)
  const [showLeftFinger, setShowLeftFinger] = useState(true)
  const [selectedModule, setSelectedModule] = useState(0)
  const [selectedLessonId, setSelectedLessonId] = useState('m0-l1')
  const [completedLessons, setCompletedLessons] = useState<string[]>([])

  const scale = SCALES.find((s) => s.id === scaleId) ?? SCALES[1]
  const lesson = LESSONS.find((l) => l.id === selectedLessonId) ?? LESSONS[0]
  const notes = useMemo<ScaleNote[]>(() => {
    if (lesson.scale) {
      return generateNotes(scale.pcs, PATTERN_STARTS[patternIdx]).map((note, i) => ({
        ...note,
        finger: i % 2 === 0 ? 'i' : 'm',
      }))
    }
    return lesson.notes ?? []
  }, [lesson, scale, patternIdx])
  const orderedNotes = useMemo(
    () => (practiceMode === 'sight' ? [...notes].reverse() : notes),
    [notes, practiceMode],
  )

  const notesRef = useRef(orderedNotes)
  const idxRef = useRef(0)
  const loopRef = useRef(loop)
  useEffect(() => {
    notesRef.current = orderedNotes
  }, [orderedNotes])
  useEffect(() => {
    loopRef.current = loop
  }, [loop])

  const resetProgress = () => {
    idxRef.current = 0
    setCurrentIdx(0)
    setLastCorrect(null)
    setDemoIdx(null)
  }

  // Mock follow/speed/sight loop: pluck the expected note through the same
  // detection path the real sound-card input will use.
  useEffect(() => {
    if (!playing) return
    let step = 0
    const run = () => {
      const list = notesRef.current
      if (list.length === 0) return
      let idx = idxRef.current
      if (idx >= list.length) {
        if (loopRef.current) {
          idxRef.current = 0
          setLoopsDone((v) => v + 1)
          setCompletedLessons((prev) =>
            prev.includes(selectedLessonId) ? prev : [...prev, selectedLessonId],
          )
          idx = 0
        } else {
          return
        }
      }
      step++
      const expected = list[idx]
      const drift = ((step * 29) % 11) - 5
      const freq = midiToFrequency(expected.midi) * Math.pow(2, drift / 1200)
      const tone = pluckTone(freq, 0.5, SAMPLE_RATE)
      const detected = analyzeTone(tone, SAMPLE_RATE)
      const correct =
        detected !== null &&
        detected.midi === expected.midi &&
        Math.abs(detected.cents) <= 25
      setLastCorrect(correct)
      if (correct) {
        idxRef.current = idx + 1
        setCurrentIdx(idx + 1)
      }
    }
    run()
    const period = practiceMode === 'speed' ? 1000 : 2100
    const timer = setInterval(run, period)
    return () => clearInterval(timer)
  }, [playing, practiceMode, scaleId, patternIdx, selectedLessonId])

  const playDemo = () => {
    const stepSec = 60 / bpm / 2
    void playNotes(
      orderedNotes.map((n, i) => ({
        freq: midiToFrequency(n.midi),
        atSec: i * stepSec,
        durSec: stepSec,
      })),
    )
    orderedNotes.forEach((_, i) => {
      window.setTimeout(() => setDemoIdx(i), i * stepSec * 1000)
    })
    window.setTimeout(
      () => setDemoIdx(null),
      orderedNotes.length * stepSec * 1000 + 100,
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
    if (next.locked) return
    setSelectedLessonId(next.id)
    setSelectedModule(next.module)
    setPlaying(true)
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
    setSelectedLessonId('m1-l2')
    setSelectedModule(1)
    setPatternIdx(next)
    setPlaying(true)
    resetProgress()
  }

  const startPractice = (mode: PracticeMode) => {
    setPracticeMode(mode)
    setPlaying(true)
    resetProgress()
  }

  const lessonChord =
    lesson.module >= 2 && lesson.notes ? detectChordName(lesson.notes.map((n) => n.midi)) : null

  const currentNote = orderedNotes[currentIdx]
  const progressPct =
    orderedNotes.length === 0
      ? 0
      : Math.min(100, Math.round((currentIdx / orderedNotes.length) * 100))

  const practiceButtons: Array<[PracticeMode | 'demo', string]> = [
    ['demo', '示范试听'],
    ['follow', '跟弹练习（Follow）'],
    ['speed', '节拍连练（Speed Trainer）'],
    ['sight', '视奏挑战'],
  ]

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800 lg:px-6">
        <div className="min-w-0">
          <p className="text-xs text-zinc-500">
            吉他入门 / 现代指弹 · {MODULES[lesson.module].title} /
          </p>
          <p className="truncate font-medium">
            {lesson.scale
              ? `${scale.name.replace(/\(.*\)/, '').trim()} (Pattern ${patternIdx + 1})`
              : lesson.title}
          </p>
        </div>
        <span className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-1.5 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          <Cable className="size-4" aria-hidden />
          Focusrite Scarlett Solo · 实时音频识别
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
            <span className="text-zinc-500">{bpm} BPM · 4/4 拍</span>
            <button
              type="button"
              onClick={() => setPlaying((v) => !v)}
              aria-label={playing ? '暂停' : '播放'}
              className="text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-white"
            >
              {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            </button>
            <input
              type="range"
              min={50}
              max={160}
              value={bpm}
              onChange={(e) => setBpm(Number(e.target.value))}
              className="w-20 accent-violet-500"
              aria-label="速度 BPM"
            />
          </span>
          <span className="hidden rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 2xl:block">
            今日进度：{progressPct}%（已练 15 分钟）
          </span>
          <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-orange-500/30 bg-orange-500/10 px-3 py-1.5 text-sm text-orange-300 2xl:flex">
            <Flame className="size-4" aria-hidden />
            24天连练
          </span>
          <ThemeToggle />
          <button type="button" className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800">
            <Bell className="size-5" aria-hidden />
          </button>
          <button type="button" className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800">
            <CircleUserRound className="size-5" aria-hidden />
          </button>
        </span>
      </header>

      <main className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:p-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[minmax(0,1fr)] xl:overflow-visible">
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          <section className={panel}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">指弹课程路径 · 现代指弹</h2>
              <span className="text-xs text-zinc-500">右手 p / i / m / a · TAB 记谱</span>
            </div>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {MODULES.map((m, i) => {
                const total = LESSONS.filter((l) => l.module === i && !l.locked).length
                const done = LESSONS.filter(
                  (l) => l.module === i && completedLessons.includes(l.id),
                ).length
                return (
                  <button
                    key={m.title}
                    type="button"
                    disabled={m.locked}
                    onClick={() => setSelectedModule(i)}
                    className={`min-w-24 shrink-0 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      m.locked
                        ? 'cursor-not-allowed border-zinc-200 text-zinc-400 opacity-60 dark:border-zinc-800 dark:text-zinc-600'
                        : selectedModule === i
                          ? 'border-violet-500/70 bg-violet-500/10'
                          : 'border-zinc-200 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-1 text-[13px] font-medium whitespace-nowrap">
                      {m.title}
                      {m.locked ? (
                        <Lock className="size-3.5 text-zinc-400" aria-hidden />
                      ) : done === total && total > 0 ? (
                        <Check className="size-3.5 text-emerald-500" aria-hidden />
                      ) : null}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {LESSONS.filter((l) => l.module === selectedModule).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  disabled={l.locked}
                  onClick={() => selectLesson(l)}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                    l.locked
                      ? 'cursor-not-allowed border-zinc-200 text-zinc-400 dark:border-zinc-800 dark:text-zinc-600'
                      : selectedLessonId === l.id
                        ? 'border-violet-500/70 bg-violet-500/10 font-medium text-violet-600 dark:text-violet-300'
                        : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  {completedLessons.includes(l.id) ? (
                    <Check className="size-3.5 text-emerald-500" aria-hidden />
                  ) : l.locked ? (
                    <Lock className="size-3.5" aria-hidden />
                  ) : null}
                  {l.title}
                </button>
              ))}
            </div>
          </section>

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
                        ? 'bg-zinc-200 font-medium text-zinc-900 dark:bg-zinc-700 dark:text-white'
                        : 'text-zinc-500 hover:bg-zinc-200 dark:text-zinc-400 dark:hover:bg-zinc-800'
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
                className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                title="点击切换指型"
              >
                当前音阶：{scale.name} · 第{patternIdx + 1}把位/指型 (Pattern {patternIdx + 1})
                <ChevronDown className="size-4 text-zinc-500" aria-hidden />
              </button>
              <span className="ml-auto flex flex-wrap gap-2">
                {practiceButtons.map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      mode === 'demo' ? playDemo() : startPractice(mode)
                    }
                    className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                      practiceMode === mode
                        ? 'border-violet-500/60 bg-violet-500/10 text-violet-600 dark:text-violet-300'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </span>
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
                        : 'bg-violet-500/10 text-violet-600 dark:text-violet-300'
                    }`}
                  >
                    {completedLessons.includes(lesson.id) ? '已完成' : '进行中'}
                  </span>
                  {lessonChord && (
                    <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                      推测和弦：{lessonChord}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-1 text-sm text-zinc-500 dark:text-zinc-400" title={lesson.desc}>{lesson.desc}</p>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm dark:border-zinc-800">
                <span className="text-xs text-zinc-500">目标速度</span>
                <span className="font-semibold">{lesson.targetBpm} BPM</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-1.5 text-sm dark:border-zinc-800">
                <span className="text-xs text-zinc-500">过关标准</span>
                <span>{lesson.pass}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {practiceButtons.map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => (mode === 'demo' ? playDemo() : startPractice(mode))}
                    className={`rounded-lg border px-3 py-2 text-sm transition-colors ${
                      practiceMode === mode
                        ? 'border-violet-500/60 bg-violet-500/10 text-violet-600 dark:text-violet-300'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>
          )}

          <section className={`${panel} flex min-h-0 flex-1 flex-col`}>
            <div className="mb-2 flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
              <p
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
                  lastCorrect === false
                    ? 'bg-red-500/10 text-red-500'
                    : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                }`}
              >
                <span className={`size-1.5 rounded-full ${lastCorrect === false ? 'bg-red-500' : 'bg-emerald-500'}`} />
                {currentNote
                  ? `正在弹奏：${noteName(currentNote.midi)} · ${lastCorrect === false ? '音高有偏差，再试一次' : '音高正确'}`
                  : '本轮已弹完，太棒了'}
              </p>
              {showRightFinger && currentNote?.finger && (
                <span className="rounded-full border border-violet-500/50 bg-violet-500/15 px-2.5 py-1 text-sm font-semibold text-violet-600 dark:text-violet-300">
                  右手 {currentNote.finger}
                </span>
              )}
              {showLeftFinger && currentNote && leftFingerFor(currentNote, notes) !== null && (
                <span className="rounded-full border border-zinc-300 px-2.5 py-1 text-sm font-semibold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                  左手 {leftFingerFor(currentNote, notes)}
                </span>
              )}
              <p className="ml-auto rounded-full border border-zinc-200 px-2.5 py-1 text-xs whitespace-nowrap text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                听音识别：
                {orderedNotes.slice(0, 4).map((n) => noteName(n.midi)).join(' → ')}
                {currentNote && (
                  <>
                    {' '}(当前：<span className="text-emerald-500">{noteName(currentNote.midi)}</span> 准时)
                  </>
                )}
              </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
                音阶把位：
                {scalePositions.map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => goScalePosition(pos.patterns)}
                    className={`rounded-md border px-2 py-1 transition-colors ${
                      activePositionId === pos.id
                        ? 'border-violet-500/70 bg-violet-500/10 font-medium text-violet-600 dark:text-violet-300'
                        : 'border-zinc-200 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </span>
              <span className="flex flex-wrap items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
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
                        ? 'border-violet-500/70 bg-violet-500/10 font-medium text-violet-600 dark:text-violet-300'
                        : 'border-zinc-200 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800'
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
                      ? 'border-violet-500/70 bg-violet-500/10 font-medium text-violet-600 dark:text-violet-300'
                      : 'border-zinc-200 text-zinc-400 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-600 dark:hover:bg-zinc-800'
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
                      ? 'border-violet-500/70 bg-violet-500/10 font-medium text-violet-600 dark:text-violet-300'
                      : 'border-zinc-200 text-zinc-400 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-600 dark:hover:bg-zinc-800'
                  }`}
                >
                  左手指 1–4
                </button>
              </span>
              </div>
            </div>
            <div className="min-h-0 flex-1">
            <Fretboard
              notes={notes}
              labelMode={labelMode}
              showRightFinger={showRightFinger}
              showLeftFinger={showLeftFinger}
              targetIdx={
                practiceMode === 'sight'
                  ? notes.findIndex(
                      (n) => currentNote?.midi === n.midi && n.stringIdx === currentNote?.stringIdx,
                    )
                  : currentIdx
              }
              doneCount={practiceMode === 'sight' ? 0 : currentIdx}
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
            <p className="text-center text-sm text-zinc-500">
              ↓ ↑ ↓ ↑（交替拨弦 Alternate Picking）
            </p>
          </section>

        </div>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {lesson.scale && (
          <section className={panel}>
            <h2 className="font-semibold">五种指型切换 (Pattern Selector)</h2>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {PATTERN_STARTS.map((start, i) => (
                <button
                  key={start}
                  type="button"
                  onClick={() => selectPattern(i)}
                  className={`rounded-xl border p-2 transition-colors ${
                    i === patternIdx
                      ? 'border-violet-500/70 bg-violet-500/10'
                      : 'border-zinc-200 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  <PatternThumb
                    notes={generateNotes(SCALES[1].pcs, start)}
                    start={start}
                    active={i === patternIdx}
                  />
                  <span className="mt-1 block text-center text-xs font-medium">
                    指型 {i + 1}
                  </span>
                  <span className="block text-center text-[10px] text-zinc-500">
                    {PATTERN_POS_LABEL[i]} · {PATTERN_PROGRESS[i]}
                  </span>
                </button>
              ))}
            </div>
          </section>
          )}

          <section className={panel}>
            <h2 className="font-semibold">练习要点与提示 (Practice Tips)</h2>
            {lesson.tips ? (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-300">
                {lesson.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            ) : (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-zinc-600 dark:text-zinc-300">
                <li>
                  <span className="font-medium text-zinc-900 dark:text-white">动作要领：</span>
                  拇指抵在琴颈后中部，手指垂直按弦
                </li>
                <li>
                  <span className="font-medium text-zinc-900 dark:text-white">拨弦技巧：</span>
                  坚持下上一下上（Alternate Picking）
                </li>
                <li>
                  <span className="font-medium text-zinc-900 dark:text-white">练习挑战：</span>
                  保持节奏连贯，误音率低于 5%
                </li>
              </ol>
            )}
            <p className="mt-4 flex items-center gap-1.5 border-t border-zinc-200 pt-3 text-sm text-zinc-500 dark:border-zinc-800">
              <Rocket className="size-4" aria-hidden />
              今日目标：连续流畅弹奏 3 遍（已完成 {Math.min(3, loopsDone)}/3）
            </p>
          </section>

          <section className={panel}>
            <TabStaff notes={orderedNotes} playheadIdx={Math.min(currentIdx, orderedNotes.length - 1)} />
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-zinc-200 pt-3 text-sm text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <span>
                速度练习：<span className="text-zinc-800 dark:text-zinc-200">{bpm} BPM</span>（目标：110 BPM）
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
                  className={`relative h-5 w-9 rounded-full transition-colors ${loop ? 'bg-violet-600' : 'bg-zinc-300 dark:bg-zinc-700'}`}
                >
                  <span
                    className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${loop ? 'left-4.5' : 'left-0.5'}`}
                  />
                </span>
              </button>
              <span className="flex items-center gap-1.5">
                <AudioLines className="size-4" aria-hidden />
                音频指库
              </span>
              <span>
                难度评分：
                <span className="ml-1 rounded-md bg-zinc-200 px-1.5 py-0.5 text-[11px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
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

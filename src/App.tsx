import { useState } from 'react'
import {
  AudioWaveform,
  Bell,
  BookOpen,
  Cable,
  ChartColumn,
  ChevronDown,
  CircleUserRound,
  Disc3,
  Flame,
  Guitar,
  Home,
  Layers,
  Library,
  Music4,
  Play,
  Plus,
  Search,
  Settings,
  Timer,
  type LucideIcon,
} from 'lucide-react'

import ThemeToggle from '@/components/ThemeToggle'
import ArrangerPage from '@/pages/Arranger'
import AudioDebugPage from '@/pages/AudioDebug'
import BeginnerPage from '@/pages/Beginner'
import Metronome from '@/components/Metronome'
import TunerPage from '@/pages/Tuner'

const panel = 'rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4'

function NavItem({
  icon: Icon,
  label,
  en,
  active = false,
  dot = false,
  badge,
  onClick,
}: {
  icon: LucideIcon
  label: string
  en: string
  active?: boolean
  dot?: boolean
  badge?: string
  onClick?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ${
        active ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-white' : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800/60'
      }`}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">{label}</span>
        <span className="block truncate text-[11px] text-zinc-500">{en}</span>
      </span>
      {active && badge && (
        <span className="rounded-md bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-medium text-violet-500 dark:text-violet-300">
          {badge}
        </span>
      )}
      {dot && <span className="size-2 rounded-full bg-emerald-400" />}
    </button>
  )
}

function Waveform({
  seed,
  bars = 48,
  className = '',
  barClass = 'bg-violet-400/70',
}: {
  seed: number
  bars?: number
  className?: string
  barClass?: string
}) {
  const heights = Array.from({ length: bars }, (_, i) => {
    const v =
      Math.abs(Math.sin(seed + i * 1.7)) * 0.6 +
      Math.abs(Math.sin(i * 0.55 + seed * 2)) * 0.4
    return 15 + v * 85
  })
  return (
    <div className={`flex items-center gap-[2px] ${className}`} aria-hidden>
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[3px] flex-1 rounded-full ${barClass}`}
          style={{ height: `${h}%` }}
        />
      ))}
    </div>
  )
}

function TunerGauge() {
  const cx = 100
  const cy = 92
  const ticks = Array.from({ length: 17 }, (_, i) => -20 + i * 2.5)
  const point = (value: number, r: number) => {
    const a = (value * 3 * Math.PI) / 180
    return [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const
  }
  return (
    <svg viewBox="0 0 200 108" className="mx-auto h-16 w-56" aria-hidden>
      {ticks.map((v) => {
        const [x1, y1] = point(v, 58)
        const [x2, y2] = point(v, 68)
        return (
          <line
            key={v}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="var(--gauge-tick)"
            strokeWidth="1.5"
          />
        )
      })}
      {[-20, -10, 0, 10, 20].map((v) => {
        const [x, y] = point(v, 80)
        return (
          <text
            key={v}
            x={x}
            y={y}
            textAnchor="middle"
            fontSize="10"
            fill="var(--gauge-label)"
          >
            {v > 0 ? `+${v}` : v}
          </text>
        )
      })}
      <line x1={cx} y1={cy} x2={cx} y2={cy - 52} stroke="var(--gauge-needle)" strokeWidth="2.5" />
      <circle cx={cx} cy={cy} r="5" fill="var(--gauge-label)" />
    </svg>
  )
}

function Fretboard({ className = '' }: { className?: string }) {
  const strings = [10, 22, 34, 46, 58, 70]
  const frets = [10, 38, 66, 94, 122]
  const dots: Array<[number, number]> = [
    [24, 10],
    [24, 22],
    [52, 34],
    [80, 58],
    [80, 70],
    [108, 46],
  ]
  return (
    <svg viewBox="0 0 132 80" className={className} aria-hidden>
      {strings.map((y) => (
        <line key={y} x1="10" y1={y} x2="122" y2={y} stroke="#3f3f46" strokeWidth="1" />
      ))}
      {frets.map((x) => (
        <line key={x} x1={x} y1="10" x2={x} y2="70" stroke="#3f3f46" strokeWidth="1" />
      ))}
      {dots.map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="4.5" fill="var(--gauge-label)" />
      ))}
    </svg>
  )
}

function ChordDiagram() {
  const strings = [8, 20, 32, 44, 56, 68]
  const frets = [16, 38, 60, 82]
  const dots: Array<[number, number]> = [
    [49, 8],
    [49, 20],
    [27, 44],
    [16, 68],
  ]
  return (
    <div className="w-24 shrink-0">
      <div className="mb-1 flex justify-between px-1 text-[10px] text-zinc-500 dark:text-zinc-400">
        <span>X</span>
        <span>G</span>
        <span>F</span>
      </div>
      <svg viewBox="0 0 82 76" className="w-full" aria-hidden>
        {strings.map((y) => (
          <line key={y} x1="16" y1={y} x2="82" y2={y} stroke="#3f3f46" />
        ))}
        {frets.map((x) => (
          <line key={x} x1={x} y1="8" x2={x} y2="68" stroke="#3f3f46" />
        ))}
        {dots.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="4" fill="var(--gauge-needle)" />
        ))}
      </svg>
    </div>
  )
}

const weekBars = [
  { day: 'Mon', h: 45 },
  { day: 'Tue', h: 62 },
  { day: 'Wed', h: 52 },
  { day: 'Thu', h: 34 },
  { day: 'Fri', h: 55 },
  { day: 'Sat', h: 85 },
  { day: 'Sun', h: 48 },
]

const quickTools = [
  { label: '和弦字典', en: 'Chord Dictionary' },
  { label: '智能节拍器', en: 'Metronome' },
  { label: '拾音灵敏度', en: 'Mic Sensitivity' },
  { label: '录音回放', en: 'Playback' },
]

export default function App() {
  const [view, setView] = useState<'home' | 'tuner' | 'beginner' | 'arranger' | 'debug'>('tuner')
  return (
    <div className="h-svh overflow-hidden bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="flex h-full">
        {/* Sidebar */}
        <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col border-r border-zinc-200 dark:border-zinc-800 px-3 py-4 lg:flex">
          <div className="flex items-center gap-2 px-2">
            <Guitar className="size-7 text-violet-400" aria-hidden />
            <span>
              <span className="block font-semibold">GuitarX</span>
              <span className="block text-[11px] text-zinc-500">吉他智能学习工作台</span>
            </span>
          </div>

          <nav className="mt-6 flex flex-col gap-1">
            <NavItem
              icon={Home}
              label="工作台"
              en="Dashboard"
              active={view === 'home'}
              onClick={() => setView('home')}
            />
            <NavItem
              icon={Music4}
              label="智能调音器"
              en="Tuner"
              dot
              active={view === 'tuner'}
              onClick={() => setView('tuner')}
            />
            <NavItem
              icon={BookOpen}
              label="吉他入门"
              en="Beginner Course"
              badge="ACTIVE"
              active={view === 'beginner'}
              onClick={() => setView('beginner')}
            />
            <NavItem
              icon={Layers}
              label="编曲与创作练习"
              en="Arranger & Practice"
              active={view === 'arranger'}
              onClick={() => setView('arranger')}
            />
            <NavItem
              icon={AudioWaveform}
              label="声卡调试"
              en="Audio Debug"
              active={view === 'debug'}
              onClick={() => setView('debug')}
            />
            <NavItem icon={Library} label="和弦与音阶库" en="Chords & Scales" />
            <NavItem icon={Disc3} label="AI 伴奏练习" en="AI Backing Tracks" />
            <NavItem icon={ChartColumn} label="练习统计" en="Analytics" />
            <NavItem icon={Settings} label="设置" en="Settings" />
          </nav>

          <div className="mt-auto">
            <Metronome />
          </div>

          <div className="flex items-center gap-2 px-2 pt-4">
            <span className="flex size-8 items-center justify-center rounded-full bg-violet-500/30 text-xs font-semibold">
              L
            </span>
            <span className="flex-1 text-sm">Leon · 专属版</span>
            <span className="rounded-md bg-zinc-200 dark:bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Lv.12
            </span>
          </div>
        </aside>

        {/* Main column */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          {view === 'tuner' ? (
            <TunerPage />
          ) : view === 'debug' ? (
            <AudioDebugPage />
          ) : view === 'beginner' ? (
            <BeginnerPage />
          ) : view === 'arranger' ? (
            <ArrangerPage />
          ) : (
            <>
          {/* Topbar */}
          <header className="flex flex-wrap items-center gap-3 border-b border-zinc-200 dark:border-zinc-800 px-4 py-3 lg:px-6">
            <div className="flex min-w-52 flex-1 items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 px-3 py-2 lg:max-w-md">
              <Search className="size-4 text-zinc-500" aria-hidden />
              <input
                className="w-full bg-transparent text-sm outline-none placeholder:text-zinc-500"
                placeholder="搜索曲谱、和弦、练习课程..."
              />
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-sm text-emerald-300">
                <Cable className="size-4" aria-hidden />
                已连接：Focusrite Scarlett Solo（44.1 kHz）
              </span>
              <span className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-sm text-zinc-600 dark:text-zinc-300">
                <Timer className="size-4" aria-hidden />
                120 BPM · 4/4 拍
              </span>
              <span className="flex items-center gap-1.5 rounded-lg border border-orange-500/30 bg-orange-500/10 px-3 py-1.5 text-sm text-orange-300">
                <Flame className="size-4" aria-hidden />
                24天连练
              </span>
              <ThemeToggle />
              <button type="button" className="rounded-lg p-1.5 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800">
                <Bell className="size-5" aria-hidden />
              </button>
              <button type="button" className="rounded-lg p-1.5 text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800">
                <CircleUserRound className="size-5" aria-hidden />
              </button>
            </div>
          </header>

          <main className="grid min-h-0 flex-1 gap-3 overflow-y-auto p-4 lg:grid-cols-2 lg:p-5 xl:overflow-visible">
            {/* Tuner */}
            <section className={panel}>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">智能调音器</h2>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1 text-xs text-zinc-600 dark:text-zinc-300"
                >
                  440 Hz
                  <ChevronDown className="size-3.5" aria-hidden />
                </button>
              </div>
              <TunerGauge />
              <p className="text-center text-sm text-emerald-300">
                <span className="mr-1.5 inline-block size-2 rounded-full bg-emerald-400 align-middle" />
                E2 Standard（82.4 Hz）· 音高准确
              </p>
              <div className="mt-4 flex justify-center gap-1.5">
                {['E2', 'A2', 'D3', 'G3', 'B3', 'E4'].map((s) => (
                  <span
                    key={s}
                    className={`rounded-md border px-2.5 py-1 text-sm ${
                      s === 'E2'
                        ? 'border-violet-500/60 bg-violet-500/15 text-violet-200'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {s}
                  </span>
                ))}
              </div>
              <Waveform seed={3} bars={36} className="mx-auto mt-3 h-5 max-w-sm opacity-60" barClass="bg-zinc-500" />
            </section>

            {/* Learning path */}
            <section className={`${panel} flex flex-col`}>
              <h2 className="font-semibold">今日学习路径</h2>
              <div className="mt-4 flex flex-1 items-start gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">吉他入门 · 基础指弹 Module 4</p>
                  <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">大横按和弦与五声音阶入门</p>
                  <div className="mt-5 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                      <div className="h-full w-[68%] rounded-full bg-violet-500" />
                    </div>
                    <span className="text-sm text-zinc-500 dark:text-zinc-400">68%</span>
                  </div>
                </div>
                <Fretboard className="hidden w-44 shrink-0 sm:block" />
              </div>
              <button
                type="button"
                className="mt-6 self-start rounded-lg bg-violet-600 px-6 py-3 text-base font-medium text-white hover:bg-violet-500"
              >
                继续练习
              </button>
            </section>

            {/* Arranger */}
            <section className={panel}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="font-semibold">编曲与创作练习</h2>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                    BPM
                    <input
                      type="range"
                      defaultValue={70}
                      className="w-24 accent-violet-500"
                      aria-label="BPM"
                    />
                  </label>
                  <span className="flex items-center gap-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1 text-xs">
                    <span className="size-2 rounded-full bg-red-500" />
                    Red
                  </span>
                </div>
              </div>

              <div className="relative overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
                <div className="flex justify-between py-1 pl-24 pr-28 text-[10px] text-zinc-500">
                  <span>0</span>
                  <span>5:00</span>
                  <span>10:00</span>
                  <span>14:30</span>
                </div>
                <div className="absolute bottom-0 left-[42%] top-5 w-px bg-white/80">
                  <span className="absolute -left-1.5 top-0 size-3 rotate-45 bg-white" />
                </div>
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  <div className="flex items-center gap-3 px-3 py-1.5">
                    <span className="w-20 shrink-0 text-xs">
                      主音吉他
                      <span className="block text-[10px] text-zinc-500">Lead</span>
                    </span>
                    <Waveform seed={7} className="h-7 flex-1" />
                  </div>
                  <div className="flex items-center gap-3 px-3 py-1.5">
                    <span className="w-20 shrink-0 text-xs">
                      节奏吉他
                      <span className="block text-[10px] text-zinc-500">Rhythm</span>
                    </span>
                    <Waveform seed={21} className="h-7 flex-1" barClass="bg-zinc-400/50" />
                  </div>
                  <div className="flex items-center gap-3 px-3 py-1.5">
                    <span className="w-20 shrink-0 text-xs">
                      和弦轨道
                      <span className="block text-[10px] text-zinc-500">Chords: C - G - Am - F</span>
                    </span>
                    <div className="flex h-7 flex-1 gap-1">
                      {[
                        ['C', 'flex-[2]'],
                        ['G', 'flex-[3]'],
                        ['Am', 'flex-[4]'],
                        ['F', 'flex-[3]'],
                      ].map(([label, flex]) => (
                        <span
                          key={label}
                          className={`${flex} flex items-center rounded bg-indigo-500/50 px-2 text-sm`}
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="absolute bottom-2 right-2">
                  <ChordDiagram />
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-sm">
                  <Play className="size-4" aria-hidden />
                  播放
                </button>
                <button type="button" className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-sm">
                  <span className="size-2.5 rounded-full bg-red-500" />
                  录音
                </button>
                <button type="button" className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-sm">
                  <AudioWaveform className="size-4" aria-hidden />
                  生成伴奏
                </button>
                <button type="button" className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-sm">
                  <Plus className="size-4" aria-hidden />
                  添加轨道
                </button>
              </div>
            </section>

            {/* AI backing tracks */}
            <section className={panel}>
              <h2 className="font-semibold">AI 伴奏练习</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[
                  { title: 'Blues in A minor', bpm: '96 BPM, 4/4', speed: '1.0x' },
                  { title: 'Pop Ballad in C', bpm: '74 BPM', speed: '1.0x' },
                ].map((track) => (
                  <div key={track.title} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/70 p-4">
                    <p className="font-medium">{track.title}</p>
                    <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{track.bpm}</p>
                    <div className="mt-4 flex items-center gap-3">
                      <button
                        type="button"
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white hover:bg-violet-500"
                      >
                        <Play className="size-4 fill-current" aria-hidden />
                      </button>
                      <input type="range" defaultValue={60} className="min-w-0 flex-1 accent-violet-500" aria-label={`${track.title} 速度`} />
                      <span className="text-sm text-zinc-600 dark:text-zinc-300">{track.speed}</span>
                      <span className="rounded-md bg-zinc-200 dark:bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        初级/中级
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Practice stats */}
            <section className={panel}>
              <h2 className="font-semibold">练习时长统计</h2>
              <div className="mt-3 flex items-end justify-between gap-6">
                <div>
                  <p className="text-sm text-zinc-600 dark:text-zinc-300">
                    今天已练习 <span className="text-xl font-semibold text-zinc-900 dark:text-white">52</span> 分钟
                  </p>
                  <p className="mt-1 text-sm text-zinc-500">目标 45 分钟</p>
                </div>
                <div className="flex items-end gap-3" aria-hidden>
                  {weekBars.map((b) => (
                    <div key={b.day} className="flex flex-col items-center gap-1.5">
                      <span
                        className={`w-3 rounded-t ${b.day === 'Sat' ? 'bg-violet-500' : 'bg-zinc-400 dark:bg-zinc-600'}`}
                        style={{ height: `${Math.round(b.h * 0.7)}px` }}
                      />
                      <span className="text-[11px] text-zinc-500">{b.day}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Quick tools */}
            <section className={panel}>
              <h2 className="font-semibold">快速工具</h2>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {quickTools.map((tool) => (
                  <button
                    key={tool.label}
                    type="button"
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900/70 px-3 py-4 text-sm hover:bg-zinc-200 dark:hover:bg-zinc-800/70"
                  >
                    {tool.label}
                    <span className="mt-1 block text-[11px] text-zinc-500">{tool.en}</span>
                  </button>
                ))}
              </div>
            </section>
          </main>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

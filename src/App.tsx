import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  AudioWaveform,
  BookOpen,
  CalendarCheck2,
  Flame,
  Grid3x3,
  Guitar,
  Home,
  Layers,
  Music4,
  Settings as SettingsIcon,
  Timer,
  type LucideIcon,
} from 'lucide-react'

import { LESSONS, STAGES, getNextRecommendedLesson } from '@/beginner/lessons'
import { loadAudioPrefs, loadCompleted } from '@/beginner/storage'
import AccentPicker, { AccentProvider } from '@/components/AccentPicker'
import Metronome from '@/components/Metronome'
import ThemeToggle from '@/components/ThemeToggle'
import ArrangerPage from '@/pages/Arranger'
import AudioDebugPage from '@/pages/AudioDebug'
import BeginnerPage from '@/pages/Beginner'
import SettingsPage from '@/pages/Settings'
import SpiderWalkPage from '@/pages/SpiderWalk'
import TunerPage from '@/pages/Tuner'
import { listSpiderRuns } from '@/db/spiderDb'
import { computeDailyStats, summarizeCumulativeWeakZones } from '@/spider/diagnostics'
import { loadSpiderHistory, loadSpiderPrefs } from '@/spider/storage'

type ViewId = 'home' | 'beginner' | 'spider' | 'tuner' | 'arranger' | 'debug' | 'settings'

const panel = 'gx-card rounded-3xl border border-[var(--border)] bg-[var(--panel)] p-4'

function ProgressRing({
  pct,
  center,
  sub,
}: {
  pct: number
  center: string
  sub?: string
}) {
  const r = 36
  const circumference = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0))
  return (
    <div className="relative size-[84px] shrink-0 sm:size-[96px]" role="img" aria-label={`${center}${sub ? `，${sub}` : ''}`}>
      <svg viewBox="0 0 84 84" className="size-full -rotate-90" aria-hidden>
        <circle cx="42" cy="42" r={r} fill="none" strokeWidth="7" stroke="var(--track)" />
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          stroke="rgb(var(--acc))"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - (clamped / 100) * circumference}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="text-base leading-tight font-bold tabular-nums sm:text-lg">{center}</span>
        {sub && <span className="mt-0.5 text-[10px] leading-tight font-medium text-[var(--faint)]">{sub}</span>}
      </div>
    </div>
  )
}

function DashboardView({
  onNavigate,
  onOpenTodayReview,
}: {
  onNavigate: (v: ViewId) => void
  onOpenTodayReview?: () => void
}) {
  const completed = useMemo(() => loadCompleted(), [])
  const audioPrefs = useMemo(() => loadAudioPrefs(), [])
  const [spiderHistory, setSpiderHistory] = useState(() => loadSpiderHistory())

  useEffect(() => {
    let cancelled = false
    void listSpiderRuns()
      .then((listed) => {
        if (!cancelled && listed.runs.length > 0) setSpiderHistory(listed.runs)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])
  const spiderPrefs = useMemo(() => loadSpiderPrefs(), [])
  const spiderStats = useMemo(() => computeDailyStats(spiderHistory, spiderPrefs.dailyGoal), [spiderHistory, spiderPrefs.dailyGoal])
  const spiderWeak = useMemo(() => summarizeCumulativeWeakZones(spiderHistory, 10), [spiderHistory])
  const nextLesson = useMemo(() => getNextRecommendedLesson(completed), [completed])
  const mainline = LESSONS.filter((l) => l.module <= 3)
  const doneCount = mainline.filter((l) => completed.includes(l.id)).length
  const pct = Math.round((doneCount / Math.max(1, mainline.length)) * 100)
  const spiderGoalPct = Math.min(100, Math.round((spiderStats.todayRuns / spiderStats.dailyGoal) * 100))

  const quickTools: Array<{ label: string; desc: string; view: ViewId; icon: LucideIcon; badgeClass: string }> = [
    {
      label: '每日爬格子',
      desc: `今日 ${spiderStats.todayRuns}/${spiderStats.dailyGoal} 轮 · 杂音检测`,
      view: 'spider',
      icon: Grid3x3,
      badgeClass: 'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-300',
    },
    {
      label: '智能调音器',
      desc: '每次练琴前先校对 6 根弦',
      view: 'tuner',
      icon: Music4,
      badgeClass: 'bg-sky-500/10 text-sky-600 dark:bg-sky-400/10 dark:text-sky-300',
    },
    {
      label: '继续指弹课',
      desc: nextLesson.title,
      view: 'beginner',
      icon: BookOpen,
      badgeClass: 'bg-violet-500/10 text-violet-600 dark:bg-violet-400/10 dark:text-violet-300',
    },
    {
      label: '谱面同步练习',
      desc: 'alphaTab 动态光标跟弹',
      view: 'arranger',
      icon: Layers,
      badgeClass: 'bg-amber-500/10 text-amber-600 dark:bg-amber-400/10 dark:text-amber-300',
    },
  ]

  const rhythmSteps = ['调音', '爬格子热身', '指弹入门', '稳拍验收']

  const latencyCalibrated = audioPrefs.latencyOffsetMs !== 0
  const kpis: Array<{ label: string; value: string; hint: string; valueClass?: string }> = [
    { label: '主线进度', value: `${pct}%`, hint: `${doneCount}/${mainline.length} 课已完成` },
    {
      label: '今日爬格子',
      value: `${spiderStats.todayRuns}/${spiderStats.dailyGoal} 轮`,
      hint:
        spiderGoalPct >= 100
          ? '今日目标已达成'
          : `还差 ${Math.max(0, spiderStats.dailyGoal - spiderStats.todayRuns)} 轮达成目标`,
    },
    {
      label: '连续打卡',
      value: `${spiderStats.streakDays} 天`,
      hint: spiderStats.streakDays > 0 ? '节奏正在累积，别断签' : '完成今日一轮即可点亮',
    },
    {
      label: '声卡延迟',
      value: latencyCalibrated
        ? `已校准 ${audioPrefs.latencyOffsetMs > 0 ? `+${audioPrefs.latencyOffsetMs}` : audioPrefs.latencyOffsetMs}ms`
        : '未校准',
      hint: latencyCalibrated ? '拾音延迟已对齐' : '建议先完成一次校准',
      valueClass: latencyCalibrated ? 'text-emerald-600 dark:text-emerald-300' : undefined,
    },
  ]

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 lg:px-6 lg:py-4 max-lg:overflow-y-auto">
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col justify-between gap-3.5">
        <section className="gx-card gx-studio-surface flex flex-col gap-3 rounded-3xl border border-[var(--border)] bg-[var(--panel)] p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">今日练习工作台</h1>
            <p className="mt-1 text-sm text-[var(--faint)]">按主线循序渐进，每次只攻克一个小目标</p>
            <ol className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="今日建议节奏">
              {rhythmSteps.map((step, i) => (
                <li key={step} className="flex items-center gap-1.5">
                  {i > 0 && (
                    <span aria-hidden className="text-xs text-[var(--ghost)]">
                      →
                    </span>
                  )}
                  <span className="rounded-full border border-[var(--border)] bg-[var(--sunken)]/80 px-2.5 py-1 text-xs font-medium text-[var(--muted)]">
                    {step}
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:min-w-[340px] xl:flex">
            {kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--sunken)]/70 px-3.5 py-2"
              >
                <span className="block text-[10px] font-semibold tracking-[0.14em] text-[var(--faint)]">{kpi.label}</span>
                <span className={`mt-1 block text-base font-bold tabular-nums ${kpi.valueClass ?? 'text-[var(--text)]'}`}>
                  {kpi.value}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-[var(--faint)]">{kpi.hint}</span>
              </div>
            ))}
          </div>
        </section>

        <div className="grid min-h-0 flex-1 gap-3.5 lg:grid-cols-2">
          <section className={`${panel} flex flex-col justify-between`}>
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="inline-block rounded-full bg-[rgb(var(--acc)/0.14)] px-2.5 py-0.5 text-xs font-semibold text-[rgb(var(--acc))]">
                    推荐下一课 · Stage {nextLesson.module} {STAGES[nextLesson.module].title}
                  </span>
                  <h2 className="mt-2 text-xl font-bold">{nextLesson.title}</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--faint)]">{nextLesson.desc}</p>
                </div>
                <ProgressRing pct={pct} center={`${pct}%`} sub="主线完成" />
              </div>

              <div className="mt-3 flex items-center gap-3">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                  <div
                    className="h-full rounded-full bg-[rgb(var(--acc))] transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                  主线 {doneCount}/{mainline.length}（{pct}%）
                </span>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('beginner')}
                className="rounded-xl bg-[rgb(var(--acc))] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition duration-150 hover:-translate-y-px hover:opacity-90 active:translate-y-0"
              >
                立即开始练习
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tuner')}
                className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] transition duration-150 hover:-translate-y-px hover:bg-[var(--track)] active:translate-y-0"
              >
                先去调音
              </button>
            </div>
          </section>

          <section className={`${panel} flex flex-col justify-between`}>
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--acc)/0.14)] px-2.5 py-0.5 text-xs font-semibold text-[rgb(var(--acc))]">
                      <CalendarCheck2 className="size-3.5" aria-hidden />
                      每日必修 · 爬格子打卡
                    </span>
                    {spiderStats.streakDays > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-300">
                        <Flame className="size-3.5" aria-hidden />
                        连续 {spiderStats.streakDays} 天
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-xl font-bold tabular-nums">
                    今日 {spiderStats.todayRuns} / {spiderStats.dailyGoal} 轮
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-[var(--faint)]">{spiderWeak.summaryText}</p>
                </div>
                <ProgressRing
                  pct={spiderGoalPct}
                  center={`${spiderStats.todayRuns}/${spiderStats.dailyGoal}`}
                  sub="轮次"
                />
              </div>

              <div className="mt-3 flex items-center gap-3">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                  <div
                    className="h-full rounded-full bg-[rgb(var(--acc))] transition-all"
                    style={{ width: `${spiderGoalPct}%` }}
                  />
                </div>
                <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--muted)]">
                  {spiderStats.todayBestScore !== null ? `今日最高 ${spiderStats.todayBestScore}分` : '尚未评估'}
                </span>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('spider')}
                className="rounded-xl bg-[rgb(var(--acc))] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition duration-150 hover:-translate-y-px hover:opacity-90 active:translate-y-0"
              >
                开始今日爬格子
              </button>
              <button
                type="button"
                onClick={() => (onOpenTodayReview ? onOpenTodayReview() : onNavigate('spider'))}
                className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] transition duration-150 hover:-translate-y-px hover:bg-[var(--track)] active:translate-y-0"
              >
                查看今日回顾
              </button>
              <button
                type="button"
                onClick={() => onNavigate('debug')}
                className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] transition duration-150 hover:-translate-y-px hover:bg-[var(--track)] active:translate-y-0"
              >
                声卡调试
              </button>
            </div>
          </section>

        </div>

        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold">快速入口</h2>
            <p className="text-xs text-[var(--faint)]">四个常用模块，一键直达今日练习</p>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {quickTools.map((tool) => {
              const Icon = tool.icon
              return (
                <button
                  key={tool.label}
                  type="button"
                  onClick={() => onNavigate(tool.view)}
                  className="group relative flex flex-col items-start gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3.5 text-left shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-[rgb(var(--acc)/0.45)] hover:shadow-md active:translate-y-0"
                >
                  <span className={`flex size-9 items-center justify-center rounded-xl ${tool.badgeClass}`}>
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <ArrowUpRight
                    className="absolute top-3.5 right-3.5 size-4 text-[var(--ghost)] transition duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[rgb(var(--acc))]"
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <span className="block text-sm font-semibold">{tool.label}</span>
                    <span className="mt-1 line-clamp-2 block text-[11px] leading-snug text-[var(--faint)]">{tool.desc}</span>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      </div>
    </main>
  )
}

export default function App() {
  const [view, setView] = useState<ViewId>('beginner')
  const [spiderInitialTab, setSpiderInitialTab] = useState<'practice' | 'report'>('practice')
  const [spiderNavSignal, setSpiderNavSignal] = useState(0)
  const [metronomeOpen, setMetronomeOpen] = useState(false)

  const openSpiderTodayReview = () => {
    setSpiderInitialTab('report')
    setSpiderNavSignal((s) => s + 1)
    setView('spider')
  }

  const handleNavigate = (v: ViewId) => {
    if (v === 'spider') {
      setSpiderInitialTab('practice')
      setSpiderNavSignal((s) => s + 1)
    }
    setView(v)
  }
  const metRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!metronomeOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (metRef.current && !metRef.current.contains(e.target as Node)) {
        setMetronomeOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMetronomeOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [metronomeOpen])

  const navItems: Array<{ id: ViewId; icon: LucideIcon; label: string }> = [
    { id: 'beginner', icon: BookOpen, label: '指弹入门' },
    { id: 'spider', icon: Grid3x3, label: '每日爬格子' },
    { id: 'tuner', icon: Music4, label: '调音器' },
    { id: 'arranger', icon: Layers, label: '谱面同步' },
    { id: 'debug', icon: AudioWaveform, label: '声卡调试' },
    { id: 'home', icon: Home, label: '工作台' },
    { id: 'settings', icon: SettingsIcon, label: '设置' },
  ]

  return (
    <AccentProvider>
      <div className="gx-studio-surface flex h-svh flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
        {/* Global Top Navigation Bar (56px) */}
        <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 backdrop-blur lg:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setView('beginner')}
            className="flex shrink-0 items-center gap-2.5 text-left transition-opacity hover:opacity-90"
          >
            <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-[rgb(var(--acc))] to-[rgb(var(--acc)/0.45)] text-white shadow-[0_2px_12px_rgb(var(--acc)/0.35)] ring-1 ring-white/20">
              <Guitar className="size-5" aria-hidden />
            </span>
            <span className="flex items-center gap-2">
              <span className="text-[15px] font-bold tracking-tight">GuitarX</span>
              <span className="hidden rounded-full border border-[var(--border)] bg-[var(--sunken)] px-1.5 py-px text-[9px] font-semibold tracking-[0.18em] text-[var(--faint)] sm:inline-block">
                STUDIO
              </span>
            </span>
          </button>

          {/* Center Segmented Nav */}
          <nav
            className="hidden items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--sunken)]/80 p-1 shadow-sm lg:flex"
            aria-label="主导航"
          >
            {navItems.map((item) => {
              const Icon = item.icon
              const active = view === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition duration-150 ${
                    active
                      ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-sm ring-1 ring-[var(--border)]'
                      : 'text-[var(--muted)] hover:bg-[var(--panel)]/70 hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>

          {/* Right Global Controls */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <div className="relative" ref={metRef}>
              <button
                type="button"
                onClick={() => setMetronomeOpen((v) => !v)}
                aria-expanded={metronomeOpen}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  metronomeOpen
                    ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                }`}
              >
                <Timer className="size-3.5" aria-hidden />
                <span className="hidden sm:inline">节拍器</span>
              </button>
              {metronomeOpen && (
                <div className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-2 shadow-2xl">
                  <Metronome />
                </div>
              )}
            </div>
            <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-[var(--border)] sm:block" />
            <AccentPicker />
            <ThemeToggle />
          </div>
        </header>

        {/* Main Content */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {view === 'tuner' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden max-lg:overflow-y-auto">
              <TunerPage onGoPractice={() => setView('beginner')} />
            </div>
          ) : view === 'debug' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden max-lg:overflow-y-auto">
              <AudioDebugPage />
            </div>
          ) : view === 'beginner' ? (
            <BeginnerPage
              onOpenSettings={() => setView('settings')}
              onOpenSpider={() => handleNavigate('spider')}
            />
          ) : view === 'spider' ? (
            <SpiderWalkPage
              onOpenSettings={() => setView('settings')}
              initialTab={spiderInitialTab}
              navSignal={spiderNavSignal}
            />
          ) : view === 'arranger' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden max-lg:overflow-y-auto">
              <ArrangerPage />
            </div>
          ) : view === 'settings' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden max-lg:overflow-y-auto">
              <SettingsPage onGoLearn={() => setView('beginner')} />
            </div>
          ) : (
            <DashboardView onNavigate={handleNavigate} onOpenTodayReview={openSpiderTodayReview} />
          )}
        </div>

        {/* Mobile Bottom Nav */}
        <nav className="flex shrink-0 items-center justify-around border-t border-[var(--border)] bg-[var(--panel)] px-1 py-1 lg:hidden">
          {navItems.filter((i) => i.id !== 'home' && i.id !== 'debug').map((item) => {
            const Icon = item.icon
            const active = view === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] ${
                  active ? 'font-semibold text-[rgb(var(--acc))]' : 'text-[var(--faint)]'
                }`}
              >
                <Icon className="size-4" aria-hidden />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>
      </div>
    </AccentProvider>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import {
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

const panel = 'rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5'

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

  const quickTools: Array<{ label: string; desc: string; view: ViewId; icon: LucideIcon }> = [
    { label: '每日爬格子', desc: `今日 ${spiderStats.todayRuns}/${spiderStats.dailyGoal} 轮 · 杂音检测`, view: 'spider', icon: Grid3x3 },
    { label: '智能调音器', desc: '每次练琴前先校对 6 根弦', view: 'tuner', icon: Music4 },
    { label: '继续入门课', desc: nextLesson.title, view: 'beginner', icon: BookOpen },
    { label: '谱面同步练习', desc: 'alphaTab 动态光标跟弹', view: 'arranger', icon: Layers },
  ]

  return (
    <main className="flex-1 overflow-y-auto p-4 lg:p-8">
      <div className="mx-auto flex max-w-5xl flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">今日练习工作台</h1>
            <p className="text-sm text-[var(--faint)]">按主线循序渐进，每次只攻克一个小目标</p>
          </div>
          {audioPrefs.latencyOffsetMs !== 0 && (
            <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-300">
              声卡延迟已校准 {audioPrefs.latencyOffsetMs > 0 ? `+${audioPrefs.latencyOffsetMs}` : audioPrefs.latencyOffsetMs}ms
            </span>
          )}
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className={`${panel} flex flex-col justify-between`}>
            <div>
              <span className="inline-block rounded-full bg-[rgb(var(--acc)/0.14)] px-2.5 py-0.5 text-xs font-semibold text-[rgb(var(--acc))]">
                推荐下一课 · Stage {nextLesson.module} {STAGES[nextLesson.module].title}
              </span>
              <h2 className="mt-3 text-xl font-bold">{nextLesson.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--faint)]">{nextLesson.desc}</p>

              <div className="mt-6 flex items-center gap-3">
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

            <div className="mt-6 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('beginner')}
                className="rounded-xl bg-[rgb(var(--acc))] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-90"
              >
                立即开始练习
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tuner')}
                className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--track)]"
              >
                先调音
              </button>
            </div>
          </section>

          <section className={`${panel} flex flex-col justify-between`}>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--acc)/0.14)] px-2.5 py-0.5 text-xs font-semibold text-[rgb(var(--acc))]">
                  <CalendarCheck2 className="size-3.5" aria-hidden />
                  每日必修 · 爬格子打卡
                </span>
                {spiderStats.streakDays > 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-300 tabular-nums">
                    <Flame className="size-3.5" aria-hidden />
                    连续 {spiderStats.streakDays} 天
                  </span>
                )}
              </div>
              <h2 className="mt-3 text-xl font-bold tabular-nums">
                今日 {spiderStats.todayRuns} / {spiderStats.dailyGoal} 轮
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--faint)]">{spiderWeak.summaryText}</p>

              <div className="mt-4 flex items-center gap-3">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                  <div
                    className="h-full rounded-full bg-[rgb(var(--acc))] transition-all"
                    style={{ width: `${spiderGoalPct}%` }}
                  />
                </div>
                <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                  {spiderStats.todayBestScore !== null ? `今日最高 ${spiderStats.todayBestScore}分` : '尚未评估'}
                </span>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('spider')}
                className="rounded-xl bg-[rgb(var(--acc))] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-90"
              >
                开始今日爬格子
              </button>
              <button
                type="button"
                onClick={() => (onOpenTodayReview ? onOpenTodayReview() : onNavigate('spider'))}
                className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--track)]"
              >
                查看今日回顾
              </button>
              <button
                type="button"
                onClick={() => onNavigate('debug')}
                className="rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--track)]"
              >
                声卡调试
              </button>
            </div>
          </section>

          <section className={panel}>
            <h2 className="text-base font-bold">快速入口</h2>
            <p className="mt-0.5 text-xs text-[var(--faint)]">
              推荐节奏：先调音 → 每日爬格子热身 → 跟弹学懂入门课 → 稳拍验收
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {quickTools.map((tool) => {
                const Icon = tool.icon
                return (
                  <button
                    key={tool.label}
                    type="button"
                    onClick={() => onNavigate(tool.view)}
                    className="flex flex-col items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 p-3.5 text-left transition-colors hover:border-[rgb(var(--acc)/0.5)] hover:bg-[var(--sunken)]"
                  >
                    <Icon className="size-5 text-[rgb(var(--acc))]" aria-hidden />
                    <div>
                      <span className="block text-sm font-semibold">{tool.label}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--faint)]">{tool.desc}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        </div>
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
    { id: 'beginner', icon: BookOpen, label: '吉他入门' },
    { id: 'spider', icon: Grid3x3, label: '每日爬格子' },
    { id: 'tuner', icon: Music4, label: '调音器' },
    { id: 'arranger', icon: Layers, label: '谱面同步' },
    { id: 'debug', icon: AudioWaveform, label: '声卡调试' },
    { id: 'home', icon: Home, label: '工作台' },
    { id: 'settings', icon: SettingsIcon, label: '设置' },
  ]

  return (
    <AccentProvider>
      <div className="flex h-svh flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
        {/* Global Top Navigation Bar (54px) */}
        <header className="relative z-30 flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 backdrop-blur lg:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setView('beginner')}
            className="flex items-center gap-2 text-left"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
              <Guitar className="size-5" aria-hidden />
            </span>
            <span className="font-bold tracking-tight">GuitarX</span>
          </button>

          {/* Center Segmented Nav */}
          <nav
            className="hidden items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 p-1 md:flex"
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
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs transition-colors ${
                    active
                      ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="size-3.5" aria-hidden />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>

          {/* Right Global Controls */}
          <div className="flex items-center gap-2">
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
            <AccentPicker />
            <ThemeToggle />
          </div>
        </header>

        {/* Main Content */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {view === 'tuner' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <TunerPage onGoPractice={() => setView('beginner')} />
            </div>
          ) : view === 'debug' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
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
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <ArrangerPage />
            </div>
          ) : view === 'settings' ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <SettingsPage onGoLearn={() => setView('beginner')} />
            </div>
          ) : (
            <DashboardView onNavigate={handleNavigate} onOpenTodayReview={openSpiderTodayReview} />
          )}
        </div>

        {/* Mobile Bottom Nav */}
        <nav className="flex shrink-0 items-center justify-around border-t border-[var(--border)] bg-[var(--panel)] px-1 py-1 md:hidden">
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarCheck2,
  Flame,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Target,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'

import {
  formatMissingDefaultMicError,
  listAudioInputs,
  listAudioOutputs,
  startGuitarInput,
  supportsOutputDeviceSelection,
  type AudioInputDevice,
  type AudioOutputDevice,
  type GuitarInputHandle,
  type InputChannelMode,
  type MonitorToneMode,
} from '@/audio/input'
import { chooseDetectedPosition } from '@/audio/noteTracking'
import { playNotes, stopNotes } from '@/audio/playback'
import {
  RealtimeGuitarTracker,
  type LivePitchSnapshot,
  type TrackedNoteFinalize,
  type TrackedNoteOnset,
} from '@/audio/realtimeTracker'
import { midiToFrequency } from '@/audio/synth'
import AiCoachDrawer from '@/beginner/AiCoachDrawer'
import AudioControlBar from '@/beginner/AudioControlBar'
import Fretboard, { type DetectedMarker, type LabelMode } from '@/beginner/Fretboard'
import { HandGuideStrip } from '@/beginner/HandDiagrams'
import TabStaff from '@/beginner/TabStaff'
import { evaluateExercise, type EvalReport, type RecordedAttempt } from '@/beginner/evaluation'
import {
  OPEN_MIDI,
  SPIDER_PATTERNS,
  beatOf,
  buildSpiderNotes,
  leftFingerFor,
  midiToNoteName,
  type Lesson,
  type PracticeNote,
  type SpiderPatternId,
} from '@/beginner/lessons'
import {
  clearDefaultInputDevice,
  loadAudioPrefs,
  saveAudioPref,
  saveDefaultInputDevice,
} from '@/beginner/storage'
import AppSelect from '@/components/AppSelect'
import SpiderGuidePanel from '@/spider/SpiderGuidePanel'
import SpiderReportPanel from '@/spider/SpiderReportPanel'
import {
  STRING_SCOPE_PRESETS,
  buildStringDrillAcceptance,
  computeDailyStats,
  computeTodayReview,
  evaluateDrillAcceptance,
  formatAcceptanceSummary,
  formatRunTime,
  reportToRunRecord,
  summarizeCumulativeWeakZones,
  type DrillAcceptanceCriteria,
  type DrillEvaluationResult,
  type SpiderRunRecord,
  type StringScopeId,
  type WeakAreaRecommendation,
} from '@/spider/diagnostics'
import {
  classifyFreeNoiseFlag,
  evaluateFreeSpiderCrawl,
  inferFretPosition,
  type FreeCrawlEvent,
} from '@/spider/freeCrawl'
import {
  appendSpiderRun,
  clearSpiderHistory,
  loadLatestSpiderReport,
  loadSpiderHistory,
  loadSpiderPrefs,
  loadSpiderReport,
  loadSpiderReportIds,
  saveSpiderPrefs,
  saveSpiderReport,
} from '@/spider/storage'
import {
  clearSpiderRuns,
  getLatestSpiderReport,
  getSpiderReport,
  importLegacySpiderRuns,
  listSpiderRuns,
  readLegacySpiderItems,
  saveSpiderRecording,
  saveSpiderRunWithReport,
  SPIDER_MIGRATED_KEY,
} from '@/db/spiderDb'
import type { PickupCalibrationProfile } from '@/audio/pickupCalibration'
import PickupCalibrationWizard from '@/components/PickupCalibrationWizard'
import { loadCachedPickupProfile, loadPickupProfile } from '@/db/pickupProfileDb'

const PASS_CENTS = 35
const START_FRETS = [1, 3, 5, 7, 9] as const
const BPM_PRESETS = [60, 72, 84, 96] as const

function formatInputError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError') return '浏览器未授权音频权限：请点地址栏左侧图标允许后重试。'
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return '未找到所选音频设备，请检查声卡连接。'
    if (e.name === 'NotReadableError') return '声卡被其他程序占用，请关闭 DAW / 会议软件后重试。'
  }
  return e instanceof Error ? e.message : String(e)
}

interface InlineFeedback {
  kind: 'ok' | 'bad' | 'warn' | 'info'
  text: string
}

/** One committed raw take; `runId` is attached once its run record exists. */
interface CommittedTake {
  runId: string | null
  samples: Float32Array
  sampleRate: number
  /** AudioContext-clock time (sec) of the first captured sample. */
  startAudioSec: number
}

const FREE_FLAG_LABEL: Record<FreeCrawlEvent['flag'], string> = {
  clean: '干净',
  buzz: '打品',
  bleed: '串弦',
  muted: '闷音',
}

/** Cents tag like +4c / -14c 偏低 / +18c 偏高 (direction shown beyond ±10c). */
function formatCentsTag(cents: number): string {
  const signed = cents > 0 ? `+${cents}` : `${cents}`
  if (Math.abs(cents) > 10) return `${signed}c ${cents > 0 ? '偏高' : '偏低'}`
  return `${signed}c`
}

function freeEventText(ev: FreeCrawlEvent): string {
  const flagLabel = FREE_FLAG_LABEL[ev.flag]
  const centsTag =
    ev.cents !== null && Number.isFinite(ev.cents) ? ` · ${formatCentsTag(ev.cents)}` : ''
  if (ev.stringIdx !== null && ev.fret !== null) {
    const pos = `${6 - ev.stringIdx}弦${ev.fret}品`
    const name = ev.midi !== null ? ` ${midiToNoteName(ev.midi)}` : ''
    return ev.flag === 'clean'
      ? `自由爬 · ${pos}${name}${centsTag} · ${flagLabel}`
      : `⚠ ${pos}${name}${centsTag} · ${flagLabel}`
  }
  if (ev.midi !== null) {
    return ev.flag === 'clean'
      ? `自由爬 · ${midiToNoteName(ev.midi)}${centsTag} · ${flagLabel}`
      : `⚠ ${midiToNoteName(ev.midi)}${centsTag} · ${flagLabel}`
  }
  return `⚠ 闷音`
}

function estimateFreeBpm(events: readonly FreeCrawlEvent[]): number | null {
  const iois: number[] = []
  for (let i = 1; i < events.length; i++) {
    const diffMs = Math.round((events[i].onsetTimeSec - events[i - 1].onsetTimeSec) * 1000)
    if (diffMs > 40 && diffMs < 10000) iois.push(diffMs)
  }
  if (!iois.length) return null
  const sorted = [...iois].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const medianMs = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
  return medianMs > 0 ? Math.round(60000 / medianMs) : null
}

function freeLiveSnapshot(events: readonly FreeCrawlEvent[]) {
  const last = events.length ? events[events.length - 1] : null
  let lastCents: number | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].cents !== null && Number.isFinite(events[i].cents as number)) {
      lastCents = events[i].cents
      break
    }
  }
  return {
    count: events.length,
    noiseCount: events.filter((e) => e.flag !== 'clean').length,
    bpm: estimateFreeBpm(events),
    lastText: last ? freeEventText(last) : null,
    lastCents,
  }
}

function upsertFreeMarker(markers: DetectedMarker[], ev: FreeCrawlEvent): DetectedMarker[] {
  if (ev.stringIdx === null || ev.fret === null) return markers
  const state: DetectedMarker['state'] = ev.flag === 'clean' ? 'correct' : ev.flag === 'muted' ? 'wrong' : 'free'
  const rank = (s: DetectedMarker['state']) => (s === 'wrong' ? 2 : s === 'free' ? 1 : 0)
  const existing = markers.find((m) => m.stringIdx === ev.stringIdx && m.fret === ev.fret)
  if (existing && rank(existing.state) >= rank(state)) return markers
  const label = ev.midi !== null ? midiToNoteName(ev.midi) : '闷'
  const rest = markers.filter((m) => !(m.stringIdx === ev.stringIdx && m.fret === ev.fret))
  return [...rest, { stringIdx: ev.stringIdx, fret: ev.fret, label, state }]
}

interface ActiveDrillState {
  criteria: DrillAcceptanceCriteria
  consecutivePasses: number
  lastResult: DrillEvaluationResult | null
}

function drillMetaFromResult(result: DrillEvaluationResult) {
  return {
    drillLabel: result.label,
    drillPassed: result.passed,
    drillGraduated: result.graduated,
    drillProgress: result.passed
      ? `${result.consecutivePasses}/${result.requiredPasses}`
      : '未达标',
    drillChecks: result.checks,
  }
}

function parseDrillProgress(progress: string | undefined): { current: number; required: number } {
  if (!progress) return { current: 0, required: 0 }
  const match = progress.match(/^(\d+)\/(\d+)$/)
  if (!match) return { current: 0, required: 0 }
  return { current: Number(match[1]), required: Number(match[2]) }
}

function recordDrillBadge(record: SpiderRunRecord): string | null {
  if (
    record.drillLabel === undefined &&
    record.drillPassed === undefined &&
    record.drillGraduated === undefined &&
    record.drillProgress === undefined
  ) {
    return null
  }
  if (record.drillGraduated) return record.drillProgress ? `已过关 ${record.drillProgress}` : '已过关'
  if (record.drillPassed) return record.drillProgress ? `达标 ${record.drillProgress}` : '达标'
  return '未达标'
}

function recordToPanelDrill(
  record: SpiderRunRecord,
): { criteria: DrillAcceptanceCriteria; result: DrillEvaluationResult } | null {
  if (!record.drillChecks && !record.drillLabel && record.drillPassed === undefined) return null
  const label = record.drillLabel ?? '专项训练'
  const parsed = parseDrillProgress(record.drillProgress)
  const passed = record.drillPassed ?? record.drillGraduated ?? false
  const graduated = record.drillGraduated ?? false
  const consecutivePasses = parsed.current > 0 ? parsed.current : passed ? 1 : 0
  const requiredPasses = parsed.required > 0 ? parsed.required : Math.max(consecutivePasses, 1)
  const checks = record.drillChecks ?? []
  const failedLabels = checks.filter((c) => !c.passed).map((c) => c.label)
  const summary = graduated
    ? `已过关！「${label}」已连续 ${consecutivePasses}/${requiredPasses} 轮达标`
    : passed
      ? `本轮达标（${consecutivePasses}/${requiredPasses}）：「${label}」`
      : `未达标：${failedLabels.length > 0 ? `${failedLabels.join('、')}未满足` : '该轮未满足验收标准'}，继续强化「${label}」`
  const result: DrillEvaluationResult = {
    label,
    passed,
    checks,
    consecutivePasses,
    requiredPasses,
    graduated,
    summary,
  }
  return {
    criteria: {
      label,
      category: 'manual',
      minScore: 0,
      minCleanRate: 0,
      requiredPasses,
      summary,
    },
    result,
  }
}

function acceptanceCapsules(
  criteria: DrillAcceptanceCriteria,
  consecutivePasses: number,
): string[] {
  const capsules: string[] = [
    `≥${criteria.minScore}分`,
    `干净≥${Math.round(criteria.minCleanRate * 100)}%`,
  ]
  if (criteria.maxBuzz !== undefined) {
    capsules.push(criteria.maxBuzz === 0 ? '打品=0' : `打品≤${criteria.maxBuzz}`)
  }
  if (criteria.maxBleed !== undefined) {
    capsules.push(criteria.maxBleed === 0 ? '串弦=0' : `串弦≤${criteria.maxBleed}`)
  }
  if (criteria.maxMuted !== undefined) {
    capsules.push(criteria.maxMuted === 0 ? '闷音=0' : `闷音≤${criteria.maxMuted}`)
  }
  if (criteria.maxCrossingPenaltyMs !== undefined) {
    capsules.push(`慢跨弦≤${criteria.maxCrossingPenaltyMs}ms`)
  }
  if (criteria.maxWeakFingerRelDb !== undefined) {
    capsules.push(`${criteria.targetFinger ?? '弱指'}≥${criteria.maxWeakFingerRelDb}dB`)
  }
  if (criteria.targetBpm !== undefined) capsules.push(`速度≥${criteria.targetBpm}BPM`)
  capsules.push(`连过 ${consecutivePasses}/${criteria.requiredPasses} 轮`)
  return capsules
}

export default function SpiderWalkPage({
  onOpenSettings,
  initialTab,
  navSignal,
}: {
  onOpenSettings?: () => void
  initialTab?: 'practice' | 'report'
  navSignal?: number
}) {
  const initialAudioPrefs = useMemo(() => loadAudioPrefs(), [])
  const initialSpiderPrefs = useMemo(() => loadSpiderPrefs(), [])

  const [activeTab, setActiveTab] = useState<'practice' | 'report'>(initialTab ?? 'practice')
  const [activeDrill, setActiveDrill] = useState<ActiveDrillState | null>(null)
  const activeDrillRef = useRef<ActiveDrillState | null>(null)
  const updateActiveDrill = useCallback((next: ActiveDrillState | null) => {
    activeDrillRef.current = next
    setActiveDrill(next)
  }, [])
  const [historyView, setHistoryView] = useState<'today' | 'all'>('today')

  const [prevNavRequest, setPrevNavRequest] = useState({ initialTab, navSignal })
  if (prevNavRequest.initialTab !== initialTab || prevNavRequest.navSignal !== navSignal) {
    setPrevNavRequest({ initialTab, navSignal })
    if (initialTab) setActiveTab(initialTab)
  }
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false)
  const [qaCount, setQaCount] = useState(0)

  // Spider configuration
  const [pattern, setPattern] = useState<SpiderPatternId>(initialSpiderPrefs.pattern)
  const [startFret, setStartFret] = useState<number>(initialSpiderPrefs.startFret)
  const [fullNeck, setFullNeck] = useState<boolean>(initialSpiderPrefs.fullNeck)
  const [subdivision, setSubdivision] = useState<'quarter' | 'eighth'>(initialSpiderPrefs.subdivision)
  const [bpm, setBpm] = useState<number>(initialSpiderPrefs.bpm)
  const [stringScope, setStringScope] = useState<StringScopeId>(initialSpiderPrefs.stringScope)
  const [guideExpanded, setGuideExpanded] = useState<boolean>(initialSpiderPrefs.guideExpanded)
  const [customStrings, setCustomStrings] = useState<number[] | undefined>(undefined)
  const [dailyGoal] = useState<number>(initialSpiderPrefs.dailyGoal)

  // Practice state
  const [practiceMode, setPracticeMode] = useState<'follow' | 'speed' | 'free'>('follow')
  const [labelMode, setLabelMode] = useState<LabelMode>('fret')
  const [showLeftFinger, setShowLeftFinger] = useState(true)
  const [showRightFinger, setShowRightFinger] = useState(true)
  const [metronomeOn, setMetronomeOn] = useState(true)
  const [loopBarIdx, setLoopBarIdx] = useState<number | null>(null)
  const [autoLoop, setAutoLoop] = useState(false)
  const [loopPassCount, setLoopPassCount] = useState(0)

  const [sessionActive, setSessionActive] = useState(false)
  const [countInLeft, setCountInLeft] = useState(0)
  const [cursorIdx, setCursorIdx] = useState(0)
  const [playheadBeat, setPlayheadBeat] = useState<number | null>(null)
  const [errorIdxs, setErrorIdxs] = useState<Set<number>>(new Set())
  const [buzzIdxs, setBuzzIdxs] = useState<Set<number>>(new Set())
  const [liveNoiseCount, setLiveNoiseCount] = useState(0)
  const [freeLive, setFreeLive] = useState<{
    count: number
    noiseCount: number
    bpm: number | null
    lastText: string | null
    lastCents: number | null
  }>({ count: 0, noiseCount: 0, bpm: null, lastText: null, lastCents: null })
  const [freeMarkers, setFreeMarkers] = useState<DetectedMarker[]>([])
  const [freeLastHand, setFreeLastHand] = useState<{
    stringIdx: number
    fret: number
    seq: number
  } | null>(null)
  const [demoIdxs, setDemoIdxs] = useState<number[]>([])
  const [demoPlaying, setDemoPlaying] = useState(false)
  const [feedback, setFeedback] = useState<InlineFeedback | null>(null)
  const [latestReport, setLatestReport] = useState<EvalReport | null>(
    () => loadLatestSpiderReport(loadSpiderHistory())?.report ?? null,
  )
  const [selectedReportRecord, setSelectedReportRecord] = useState<SpiderRunRecord | null>(
    () => loadLatestSpiderReport(loadSpiderHistory())?.record ?? null,
  )
  const [savedReportIds, setSavedReportIds] = useState<Set<string>>(
    () => new Set(loadSpiderReportIds()),
  )
  const [modalOpen, setModalOpen] = useState(false)
  const [history, setHistory] = useState<SpiderRunRecord[]>(loadSpiderHistory)

  // Audio device & calibration state
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([])
  const [outputDevices, setOutputDevices] = useState<AudioOutputDevice[]>([])
  const [deviceId, setDeviceId] = useState(
    initialAudioPrefs.defaultDeviceId || initialAudioPrefs.deviceId,
  )
  const [defaultDeviceId, setDefaultDeviceId] = useState(initialAudioPrefs.defaultDeviceId)
  const [defaultDeviceLabel, setDefaultDeviceLabel] = useState(
    initialAudioPrefs.defaultDeviceLabel,
  )
  const [outputDeviceId, setOutputDeviceId] = useState(initialAudioPrefs.outputDeviceId)
  const supportsOutputSelect = useMemo(() => supportsOutputDeviceSelection(), [])
  const [channelMode, setChannelMode] = useState<InputChannelMode>(initialAudioPrefs.channelMode)
  const [channelCount, setChannelCount] = useState(2)
  const [gain, setGain] = useState(initialAudioPrefs.gain)
  const [noiseFloor, setNoiseFloor] = useState(initialAudioPrefs.noiseFloor)
  const [latencyOffsetMs, setLatencyOffsetMs] = useState(initialAudioPrefs.latencyOffsetMs)
  const [monitorEnabled, setMonitorEnabled] = useState(initialAudioPrefs.monitorEnabled)
  const [monitorVolume, setMonitorVolume] = useState(initialAudioPrefs.monitorVolume)
  const [monitorTone, setMonitorTone] = useState<MonitorToneMode>(initialAudioPrefs.monitorTone)
  const [hasLastTake, setHasLastTake] = useState(false)
  const [replayingTake, setReplayingTake] = useState(false)
  /** Run id the buffered take belongs to (null until a report is committed for it). */
  const [lastTakeRunId, setLastTakeRunId] = useState<string | null>(null)
  /** Per-row offset (sec) of each note inside the buffered take, by row index. */
  const [lastTakeNoteOffsetsSec, setLastTakeNoteOffsetsSec] = useState<Array<number | null>>([])
  /** Run id whose `.wav` + metadata companion uploaded successfully. */
  const [lastSavedRecordingRunId, setLastSavedRecordingRunId] = useState<string | null>(null)
  const [replayingRowIdx, setReplayingRowIdx] = useState<number | null>(null)
  const [liveRunning, setLiveRunning] = useState(false)
  const [listenStarting, setListenStarting] = useState(false)
  const [ctxSuspended, setCtxSuspended] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null)
  const [levelRms, setLevelRms] = useState(0)
  const [livePitch, setLivePitch] = useState<LivePitchSnapshot | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  const [latencyCalibHits, setLatencyCalibHits] = useState<number | null>(null)
  const [pickupProfile, setPickupProfile] = useState<PickupCalibrationProfile | null>(
    () => loadCachedPickupProfile(),
  )
  const [pickupCalibOpen, setPickupCalibOpen] = useState(false)

  const selectedStrings = useMemo<number[] | undefined>(() => {
    if (stringScope === 'custom' && customStrings && customStrings.length > 0) return customStrings
    if (stringScope === 'low' || stringScope === 'mid' || stringScope === 'high') {
      return STRING_SCOPE_PRESETS[stringScope].strings
    }
    return undefined
  }, [stringScope, customStrings])

  const fullNotes = useMemo<PracticeNote[]>(
    () => buildSpiderNotes(pattern, startFret, subdivision, selectedStrings, { fullNeck }),
    [pattern, startFret, subdivision, selectedStrings, fullNeck],
  )

  const activeNotes = useMemo<PracticeNote[]>(() => {
    if (loopBarIdx === null) return fullNotes
    const slice = fullNotes.filter((n, i) => (n.barIdx ?? Math.floor(i / 4)) === loopBarIdx)
    if (slice.length === 0) return fullNotes
    const baseBeat = beatOf(slice[0], 0)
    return slice.map((n, i) => ({ ...n, beat: beatOf(n, i) - baseBeat }))
  }, [fullNotes, loopBarIdx])

  const dailyStats = useMemo(
    () => computeDailyStats(history, dailyGoal),
    [history, dailyGoal],
  )

  const cumulativeWeak = useMemo(
    () => summarizeCumulativeWeakZones(history, 10),
    [history],
  )

  const todayReview = useMemo(
    () => computeTodayReview(history, dailyGoal),
    [history, dailyGoal],
  )

  const currentPatternDef = useMemo(
    () => SPIDER_PATTERNS.find((p) => p.id === pattern) ?? SPIDER_PATTERNS[0],
    [pattern],
  )

  const spiderAiLesson = useMemo<Lesson>(() => {
    const dynamicMistakes = latestReport
      ? latestReport.coaching
      : ['按在品格太靠左导致打品滋滋声', '换弦时前一根低音弦未止音产生串弦余音', '4指（小指）延迟或力度衰减']
    return {
      id: 'spider-daily',
      module: 0,
      kind: 'single_note',
      beatsPerBar: 4,
      evalKind: 'spider',
      title: `每日爬格子 · ${currentPatternDef.shortLabel}`,
      desc: `当前配置：${fullNeck ? '全品 1–12' : `${startFret}品起`} · ${subdivision === 'eighth' ? '八分音符' : '四分音符'} · ${bpm} BPM${
        stringScope === 'custom' && customStrings?.length
          ? ` · 定向强化 ${customStrings.map((s) => `${6 - s}弦`).join('、')}`
          : ''
      }`,
      targetBpm: bpm,
      tips: ['指尖垂直立起贴品格右端紧贴靠琴体一侧品丝内侧', '下一根手指落下前保留前一指按住'],
      guide: {
        purpose: '每天练琴前用爬格子激活左手独立性、跨弦连贯度与杂音控制。',
        whatYouLearn: ['1–4指按品发力均匀度', '打品杂音与串弦余音止音控制', '换弦无停顿的节奏稳定性'],
        steps: ['慢速跟弹检查每音无打品与串弦', '针对热力图标黄/标红的薄弱弦循环强化', '逐步提速完成稳拍评估'],
        commonMistakes: dynamicMistakes,
        passCriteria: '综合评估 ≥ 80 分且干净率 ≥ 85%',
      },
    }
  }, [bpm, currentPatternDef.shortLabel, customStrings, fullNeck, latestReport, startFret, stringScope, subdivision])

  // Persist user preferences (excluding transient custom drill scope)
  useEffect(() => {
    saveSpiderPrefs({
      pattern,
      startFret,
      subdivision,
      bpm,
      stringScope: stringScope === 'custom' ? 'all' : stringScope,
      dailyGoal,
      fullNeck,
      guideExpanded,
    })
  }, [pattern, startFret, subdivision, bpm, stringScope, dailyGoal, fullNeck, guideExpanded])

  // Load full history + latest report from SQLite (Rust in Tauri, Vite SQLite
  // in browser dev), migrating any legacy localStorage records exactly once.
  // Initial state above already seeded from localStorage synchronously, so
  // this only replaces state when the DB actually holds rows.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        if (localStorage.getItem(SPIDER_MIGRATED_KEY) !== '1') {
          const legacy = readLegacySpiderItems()
          if (legacy.length > 0) {
            await importLegacySpiderRuns(legacy)
          }
          // Nothing (left) to migrate: imported above, or DB is the source
          // of truth now. Keep legacy keys untouched as a backup.
          localStorage.setItem(SPIDER_MIGRATED_KEY, '1')
        }
      } catch (err) {
        console.warn('[SpiderWalk] legacy 爬格子记录迁移失败，保留 localStorage', err)
      }
      try {
        const listed = await listSpiderRuns()
        if (cancelled) return
        if (listed.runs.length > 0) {
          setHistory(listed.runs)
          setSavedReportIds(new Set(listed.reportIds))
        }

        const latest = await getLatestSpiderReport()
        if (cancelled || !latest?.report) return
        setLatestReport(latest.report)
        setSelectedReportRecord(latest.record)
        setSavedReportIds((prev) => new Set([...prev, latest.record.id]))
      } catch (err) {
        console.warn('[SpiderWalk] 从 SQLite 加载爬格子历史失败，使用 localStorage 种子', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Load the calibrated pickup profile (SQLite authoritative, cache seeded above).
  useEffect(() => {
    let cancelled = false
    void loadPickupProfile().then((p) => {
      if (!cancelled && p) setPickupProfile(p)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Live refs
  const aliveRef = useRef(true)
  const handleRef = useRef<GuitarInputHandle | null>(null)
  const unsubscribeFramesRef = useRef<(() => void) | null>(null)
  const trackerRef = useRef<RealtimeGuitarTracker | null>(null)
  const pickupProfileRef = useRef<PickupCalibrationProfile | null>(pickupProfile)
  const listenStartingRef = useRef(false)
  const listenGenRef = useRef(0)
  const wakeRef = useRef<(() => void) | null>(null)

  const notesRef = useRef(activeNotes)
  const modeRef = useRef(practiceMode)
  const bpmRef = useRef(bpm)
  const metronomeRef = useRef(metronomeOn)
  const autoLoopRef = useRef(autoLoop)
  const loopPassCountRef = useRef(loopPassCount)
  const latencyMsRef = useRef(latencyOffsetMs)
  const noiseFloorRef = useRef(noiseFloor)
  const gainRef = useRef(gain)
  const channelModeRef = useRef(channelMode)
  const deviceLabelRef = useRef(deviceLabel)
  const monitorEnabledRef = useRef(monitorEnabled)
  const sessionActiveRef = useRef(sessionActive)
  const configRef = useRef({ pattern, startFret, subdivision, stringScope, customStrings, fullNeck })
  const fullNeckRef = useRef(fullNeck)
  const cursorRef = useRef(0)
  const attemptsRef = useRef<Map<number, RecordedAttempt>>(new Map())
  const noteIdToIdxRef = useRef<Map<number, number>>(new Map())
  const errorIdxsRef = useRef<Set<number>>(new Set())
  const buzzIdxsRef = useRef<Set<number>>(new Set())
  const freeEventsRef = useRef<FreeCrawlEvent[]>([])
  const freeNoteIdToIdxRef = useRef<Map<number, number>>(new Map())
  const lastFreePosRef = useRef<{ stringIdx: number; fret: number } | null>(null)
  const gridStartSecRef = useRef<number | null>(null)
  const sessionStartSecRef = useRef<number>(0)
  const finishTimerRef = useRef<number | null>(null)
  const playheadRafRef = useRef(0)
  const countInTimersRef = useRef<number[]>([])
  const clickNodesRef = useRef<Set<{ osc: OscillatorNode; gain: GainNode }>>(new Set())
  const sessionGenRef = useRef(0)
  const demoTimersRef = useRef<number[]>([])
  const demoGenRef = useRef(0)
  const lastUiPushRef = useRef(0)
  const calibratePeakRef = useRef(0)
  const calibratingRef = useRef(false)

  const calibActiveRef = useRef(false)
  const calibClickTimesRef = useRef<number[]>([])
  const calibOffsetsRef = useRef<number[]>([])
  const calibTimersRef = useRef<number[]>([])

  const takeChunksRef = useRef<Float32Array[]>([])
  const takeSampleCountRef = useRef(0)
  const takeSampleRateRef = useRef(48000)
  const takeStartAudioSecRef = useRef<number | null>(null)
  const lastTakeRef = useRef<CommittedTake | null>(null)
  const replaySourceRef = useRef<AudioBufferSourceNode | null>(null)
  const replayCtxRef = useRef<AudioContext | null>(null)

  useEffect(() => { notesRef.current = activeNotes }, [activeNotes])
  useEffect(() => { modeRef.current = practiceMode }, [practiceMode])
  useEffect(() => { bpmRef.current = bpm }, [bpm])
  useEffect(() => { metronomeRef.current = metronomeOn }, [metronomeOn])
  useEffect(() => { autoLoopRef.current = autoLoop }, [autoLoop])
  useEffect(() => { loopPassCountRef.current = loopPassCount }, [loopPassCount])
  useEffect(() => { latencyMsRef.current = latencyOffsetMs }, [latencyOffsetMs])
  useEffect(() => { noiseFloorRef.current = noiseFloor }, [noiseFloor])
  useEffect(() => { gainRef.current = gain }, [gain])
  useEffect(() => { channelModeRef.current = channelMode }, [channelMode])
  useEffect(() => { deviceLabelRef.current = deviceLabel }, [deviceLabel])
  useEffect(() => { monitorEnabledRef.current = monitorEnabled }, [monitorEnabled])
  useEffect(() => { sessionActiveRef.current = sessionActive }, [sessionActive])
  useEffect(() => {
    configRef.current = { pattern, startFret, subdivision, stringScope, customStrings, fullNeck }
  }, [pattern, startFret, subdivision, stringScope, customStrings, fullNeck])
  useEffect(() => { fullNeckRef.current = fullNeck }, [fullNeck])

  useEffect(() => {
    const cur = activeNotes[cursorIdx]
    // Free crawl must never bias pitch detection toward a preset note.
    if (modeRef.current === 'free' && sessionActiveRef.current) {
      trackerRef.current?.setExpectedMidi(null)
    } else {
      trackerRef.current?.setExpectedMidi(cur ? cur.midi : null)
    }
  }, [activeNotes, cursorIdx])

  const stopClicks = useCallback(() => {
    for (const node of [...clickNodesRef.current]) {
      node.osc.onended = null
      try {
        node.osc.stop()
      } catch {
        // already stopped / ended
      }
      try {
        node.osc.disconnect()
      } catch {
        // ignore
      }
      try {
        node.gain.disconnect()
      } catch {
        // ignore
      }
    }
    clickNodesRef.current.clear()
  }, [])

  const clearTimers = useCallback(() => {
    stopClicks()
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current)
      finishTimerRef.current = null
    }
    if (playheadRafRef.current) {
      cancelAnimationFrame(playheadRafRef.current)
      playheadRafRef.current = 0
    }
    countInTimersRef.current.forEach((t) => window.clearTimeout(t))
    countInTimersRef.current = []
  }, [stopClicks])

  useEffect(() => {
    if (!metronomeOn) stopClicks()
  }, [metronomeOn, stopClicks])

  const stopDemo = useCallback(() => {
    demoGenRef.current++
    demoTimersRef.current.forEach((t) => window.clearTimeout(t))
    demoTimersRef.current = []
    stopNotes()
    setDemoIdxs([])
    setDemoPlaying(false)
  }, [])

  const stopTakeReplay = useCallback(() => {
    if (replaySourceRef.current) {
      try {
        replaySourceRef.current.onended = null
        replaySourceRef.current.stop()
        replaySourceRef.current.disconnect()
      } catch {
        // ignore
      }
      replaySourceRef.current = null
    }
    setReplayingTake(false)
    setReplayingRowIdx(null)
  }, [])

  const commitLastTake = useCallback((): CommittedTake | null => {
    const total = takeSampleCountRef.current
    const sr = takeSampleRateRef.current
    if (total < Math.round(sr * 0.25) || takeChunksRef.current.length === 0) return null
    const merged = new Float32Array(total)
    let off = 0
    for (const chunk of takeChunksRef.current) {
      merged.set(chunk, off)
      off += chunk.length
    }
    const committed: CommittedTake = {
      runId: null,
      samples: merged,
      sampleRate: sr,
      startAudioSec: takeStartAudioSecRef.current ?? 0,
    }
    lastTakeRef.current = committed
    setHasLastTake(true)
    // The new buffered take is not tied to any report yet; finish/finalize
    // attach the freshly created runId via persistTakeRecording().
    setLastTakeRunId(null)
    setLastTakeNoteOffsetsSec([])
    setLastSavedRecordingRunId(null)
    takeChunksRef.current = []
    takeSampleCountRef.current = 0
    takeStartAudioSecRef.current = null
    return committed
  }, [])

  const toggleTakeReplay = useCallback(() => {
    if (replayingTake) {
      stopTakeReplay()
      return
    }
    const take = lastTakeRef.current
    if (!take || take.samples.length === 0) return
    stopDemo()
    stopTakeReplay()
    const ctx = handleRef.current?.context ?? replayCtxRef.current ?? new AudioContext()
    if (!handleRef.current) replayCtxRef.current = ctx
    void ctx.resume().then(() => {
      if (!aliveRef.current) return
      const buf = ctx.createBuffer(1, take.samples.length, take.sampleRate)
      buf.copyToChannel(new Float32Array(take.samples), 0)
      const src = ctx.createBufferSource()
      src.buffer = buf
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 5000
      const g = ctx.createGain()
      g.gain.value = Math.max(0.15, Math.min(1.5, monitorVolume))
      src.connect(lp).connect(g).connect(ctx.destination)
      src.onended = () => {
        if (replaySourceRef.current === src) {
          replaySourceRef.current = null
          setReplayingTake(false)
        }
      }
      replaySourceRef.current = src
      setReplayingTake(true)
      src.start()
    })
  }, [monitorVolume, replayingTake, stopDemo, stopTakeReplay])

  /**
   * Pair the just-committed take with its run record: stamps `runId` on the
   * buffered take, computes each row's offset inside the raw audio
   * (`onsetTimeSec` already has latency subtracted, so add it back before
   * subtracting the take's first-sample audio time), publishes the offsets
   * for single-note slice playback, and best-effort uploads the WAV + meta.
   */
  const persistTakeRecording = useCallback(
    (args: {
      take: CommittedTake | null
      runId: string
      mode: 'follow' | 'speed' | 'free'
      bpm: number
      actualBpm: number | null
      score: number
      grade: string
      rows: EvalReport['rows']
      freeEvents?: FreeCrawlEvent[]
      attempts?: RecordedAttempt[]
    }) => {
      const take = args.take
      if (!take || take.samples.length === 0) return
      take.runId = args.runId
      setLastTakeRunId(args.runId)

      const durationSec = take.sampleRate > 0 ? take.samples.length / take.sampleRate : 0
      const startAudioSec = take.startAudioSec
      const noteOffsetsSec: Array<number | null> = args.rows.map(() => null)
      if (startAudioSec != null && Number.isFinite(startAudioSec)) {
        for (const row of args.rows) {
          if (row.onsetTimeSec == null || !Number.isFinite(row.onsetTimeSec)) continue
          if (row.idx < 0 || row.idx >= noteOffsetsSec.length) continue
          const rawOffset = row.onsetTimeSec + latencyMsRef.current / 1000 - startAudioSec
          // Never clamp notes beyond the captured buffer to `durationSec`
          // (which would play 0s of silence); mark unrecorded tails as null.
          noteOffsetsSec[row.idx] =
            rawOffset >= 0 && rawOffset <= durationSec - 0.05 ? rawOffset : null
        }
      }
      setLastTakeNoteOffsetsSec(noteOffsetsSec)

      void saveSpiderRecording({
        runId: args.runId,
        samples: take.samples,
        sampleRate: take.sampleRate,
        meta: {
          runId: args.runId,
          savedAt: Date.now(),
          mode: args.mode,
          bpm: args.bpm,
          actualBpm: args.actualBpm,
          score: args.score,
          grade: args.grade,
          sampleRate: take.sampleRate,
          durationSec,
          takeStartAudioSec: startAudioSec,
          latencyOffsetMs: latencyMsRef.current,
          noiseFloor: noiseFloorRef.current,
          gain: gainRef.current,
          channelMode: channelModeRef.current,
          deviceLabel: deviceLabelRef.current,
          config: { ...configRef.current },
          noteOffsetsSec,
          rows: args.rows,
          ...(args.freeEvents ? { freeEvents: args.freeEvents } : {}),
          ...(args.attempts ? { attempts: args.attempts } : {}),
        },
      })
        .then((saved) => {
          if (saved.ok) setLastSavedRecordingRunId(args.runId)
        })
        .catch(() => undefined)
    },
    [],
  )

  const playTakeSlice = useCallback(
    (rowIdx: number, offsetSec: number) => {
      if (replayingRowIdx === rowIdx) {
        stopTakeReplay()
        return
      }
      const take = lastTakeRef.current
      if (!take || take.samples.length === 0 || !(take.sampleRate > 0)) return
      stopDemo()
      stopTakeReplay()
      const durationSec = take.samples.length / take.sampleRate
      const sliceStart = Math.max(0, offsetSec - 0.08)
      const sliceDur = Math.min(0.95, durationSec - sliceStart)
      if (!(sliceDur > 0.01)) return
      const ctx = handleRef.current?.context ?? replayCtxRef.current ?? new AudioContext()
      if (!handleRef.current) replayCtxRef.current = ctx
      void ctx.resume().then(() => {
        if (!aliveRef.current) return
        const buf = ctx.createBuffer(1, take.samples.length, take.sampleRate)
        buf.copyToChannel(new Float32Array(take.samples), 0)
        const src = ctx.createBufferSource()
        src.buffer = buf
        const lp = ctx.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.value = 5000
        const g = ctx.createGain()
        g.gain.value = Math.max(0.15, Math.min(1.5, monitorVolume))
        src.connect(lp).connect(g).connect(ctx.destination)
        src.onended = () => {
          if (replaySourceRef.current === src) {
            replaySourceRef.current = null
            setReplayingTake(false)
            setReplayingRowIdx(null)
          }
        }
        replaySourceRef.current = src
        setReplayingRowIdx(rowIdx)
        src.start(0, sliceStart, sliceDur)
      })
    },
    [monitorVolume, replayingRowIdx, stopDemo, stopTakeReplay],
  )

  const playClick = useCallback((atCtxTime: number, accent: boolean) => {
    const ctx = handleRef.current?.context
    if (!ctx || ctx.state !== 'running') return
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.value = accent ? 1600 : 980
    g.gain.setValueAtTime(accent ? 0.22 : 0.12, atCtxTime)
    g.gain.exponentialRampToValueAtTime(0.0001, atCtxTime + 0.04)
    osc.connect(g).connect(ctx.destination)
    const entry = { osc, gain: g }
    clickNodesRef.current.add(entry)
    osc.onended = () => {
      clickNodesRef.current.delete(entry)
      try {
        osc.disconnect()
      } catch {
        // ignore
      }
      try {
        g.disconnect()
      } catch {
        // ignore
      }
    }
    osc.start(atCtxTime)
    osc.stop(atCtxTime + 0.045)
  }, [])

  const startSessionRef = useRef<(modeOverride?: 'follow' | 'speed' | 'free') => Promise<void>>(async () => {})

  const finishFreeCrawl = useCallback(() => {
    clearTimers()
    const nowCtx = handleRef.current?.context.currentTime ?? 0
    trackerRef.current?.flush(nowCtx)
    const committedTake = commitLastTake()
    sessionActiveRef.current = false
    setSessionActive(false)
    setCountInLeft(0)
    setPlayheadBeat(null)
    // Leaving free crawl: restore the follow-mode expected-note bias.
    const first = notesRef.current[0]
    trackerRef.current?.setExpectedMidi(first ? first.midi : null)

    const events = [...freeEventsRef.current]
    freeEventsRef.current = []
    freeNoteIdToIdxRef.current.clear()
    lastFreePosRef.current = null
    setFreeMarkers([])
    setFreeLastHand(null)
    setFreeLive({ count: 0, noiseCount: 0, bpm: null, lastText: null, lastCents: null })

    if (events.length === 0) {
      setFeedback({ kind: 'warn', text: '自由爬还没有检测到有效音，拨响任意弦品后再结束' })
      return
    }

    const res = evaluateFreeSpiderCrawl(events, { targetBpm: bpmRef.current })
    setLatestReport(res)
    const drill = activeDrillRef.current
    const drillEval = drill
      ? evaluateDrillAcceptance(res, drill.criteria, drill.consecutivePasses)
      : null
    if (drill && drillEval) {
      updateActiveDrill({
        criteria: drill.criteria,
        consecutivePasses: drillEval.consecutivePasses,
        lastResult: drillEval,
      })
    }
    const runRec = reportToRunRecord(
      res,
      configRef.current,
      drillEval ? drillMetaFromResult(drillEval) : undefined,
    )
    persistTakeRecording({
      take: committedTake,
      runId: runRec.id,
      mode: 'free',
      bpm: res.bpm,
      actualBpm: res.actualBpm,
      score: res.overallScore,
      grade: res.grade,
      rows: res.rows,
      freeEvents: events,
    })
    const nextHistory = appendSpiderRun(runRec)
    setHistory((prev) => {
      const base = prev.length >= nextHistory.length ? prev : nextHistory
      return base.some((r) => r.id === runRec.id) ? base : [...base, runRec]
    })
    saveSpiderReport(runRec.id, res, nextHistory.map((h) => h.id))
    setSavedReportIds(new Set(loadSpiderReportIds()))
    // Persist to SQLite (Rust/Vite) immediately; localStorage above is the backup.
    void saveSpiderRunWithReport(runRec, res)
      .then((saved) => {
        if (saved.backend !== 'localstorage') {
          setSavedReportIds((prev) => new Set([...prev, runRec.id]))
        }
      })
      .catch((err) => {
        console.warn('[SpiderWalk] 保存本轮到 SQLite 失败，已保留 localStorage 备份', err)
      })
    setSelectedReportRecord(runRec)
    setModalOpen(true)
    const sm = res.metrics.kind === 'spider' ? res.metrics : null
    const noiseCount = (sm?.buzzCount ?? 0) + (sm?.bleedCount ?? 0) + res.mutedNotes
    setFeedback({
      kind: drillEval ? (drillEval.passed ? 'ok' : 'warn') : noiseCount > 0 ? 'warn' : res.overallScore >= 75 ? 'ok' : 'info',
      text: `自由爬诊断完成：${res.grade}级 ${res.overallScore}分 · 实测 ${res.actualBpm ?? '--'} BPM · ${noiseCount > 0 ? `发现 ${noiseCount} 处杂音/闷音` : '干净无杂音'}${drillEval ? ` · 专项验收：${drillEval.summary}` : ''}`,
    })
  }, [clearTimers, commitLastTake, persistTakeRecording, updateActiveDrill])

  const finalizeSession = useCallback(() => {
    if (modeRef.current === 'free') {
      finishFreeCrawl()
      return
    }
    clearTimers()
    const committedTake = commitLastTake()
    const nowCtx = handleRef.current?.context.currentTime ?? 0
    trackerRef.current?.flush(nowCtx)
    sessionActiveRef.current = false
    setSessionActive(false)
    setCountInLeft(0)
    setPlayheadBeat(null)

    const curNotes = notesRef.current
    const attempts = attemptsRef.current
    const curBpm = bpmRef.current
    const mode: 'follow' | 'speed' = modeRef.current === 'speed' ? 'speed' : 'follow'
    const isLooping = autoLoopRef.current
    const cfg = configRef.current

    const res = evaluateExercise('spider', curNotes, attempts, {
      bpm: curBpm,
      mode,
      gridStartSec: gridStartSecRef.current,
    })

    setLatestReport(res)
    const drill = activeDrillRef.current
    const drillEval = drill
      ? evaluateDrillAcceptance(res, drill.criteria, drill.consecutivePasses)
      : null
    if (drill && drillEval) {
      updateActiveDrill({
        criteria: drill.criteria,
        consecutivePasses: drillEval.consecutivePasses,
        lastResult: drillEval,
      })
    }
    const runRec = reportToRunRecord(res, cfg, drillEval ? drillMetaFromResult(drillEval) : undefined)
    persistTakeRecording({
      take: committedTake,
      runId: runRec.id,
      mode,
      bpm: res.bpm,
      actualBpm: res.actualBpm,
      score: res.overallScore,
      grade: res.grade,
      rows: res.rows,
      attempts: [...attempts.values()].map((a) => ({ ...a })),
    })
    const nextHistory = appendSpiderRun(runRec)
    setHistory((prev) => {
      const base = prev.length >= nextHistory.length ? prev : nextHistory
      return base.some((r) => r.id === runRec.id) ? base : [...base, runRec]
    })
    saveSpiderReport(runRec.id, res, nextHistory.map((h) => h.id))
    setSavedReportIds(new Set(loadSpiderReportIds()))
    setSelectedReportRecord(runRec)
    // Persist to SQLite (Rust/Vite) immediately; localStorage above is the backup.
    void saveSpiderRunWithReport(runRec, res)
      .then((saved) => {
        if (saved.backend !== 'localstorage') {
          setSavedReportIds((prev) => new Set([...prev, runRec.id]))
        }
      })
      .catch((err) => {
        console.warn('[SpiderWalk] 保存本轮到 SQLite 失败，已保留 localStorage 备份', err)
      })

    const sm = res.metrics.kind === 'spider' ? res.metrics : null
    const noiseCount = (sm?.buzzCount ?? 0) + (sm?.bleedCount ?? 0)

    if (isLooping && drillEval?.graduated) {
      const nextPass = loopPassCountRef.current + 1
      setLoopPassCount(nextPass)
      autoLoopRef.current = false
      setAutoLoop(false)
      setModalOpen(true)
      setFeedback({
        kind: 'ok',
        text: `专项已连续达标过关！第 ${nextPass} 遍完成（${res.grade}级 ${res.overallScore}分）· ${drillEval.summary}`,
      })
    } else if (isLooping) {
      const nextPass = loopPassCountRef.current + 1
      setLoopPassCount(nextPass)
      setFeedback({
        kind: drillEval
          ? drillEval.passed
            ? 'ok'
            : 'warn'
          : noiseCount > 0
            ? 'warn'
            : res.overallScore >= 75
              ? 'ok'
              : 'info',
        text: `第 ${nextPass} 遍完成（${res.grade}级 ${res.overallScore}分${noiseCount > 0 ? ` · 杂音${noiseCount}处` : ' · 干净'}）${drillEval ? ` · 专项验收：${drillEval.summary}` : ''}，继续循环…`,
      })
      finishTimerRef.current = window.setTimeout(() => {
        finishTimerRef.current = null
        if (aliveRef.current && autoLoopRef.current) {
          void startSessionRef.current(mode)
        }
      }, mode === 'speed' ? 450 : 350)
    } else {
      setModalOpen(true)
      setFeedback({
        kind: drillEval
          ? drillEval.passed
            ? 'ok'
            : 'warn'
          : noiseCount > 0
            ? 'warn'
            : res.overallScore >= 75
              ? 'ok'
              : 'info',
        text: `评估完成：${res.grade}级 ${res.overallScore}分 · ${noiseCount > 0 ? `发现 ${noiseCount} 处杂音` : '干净无杂音'}${drillEval ? ` · 专项验收：${drillEval.summary}` : ''}`,
      })
    }
  }, [clearTimers, commitLastTake, finishFreeCrawl, persistTakeRecording, updateActiveDrill])

  const handleNoteOnset = useCallback(
    (ev: TrackedNoteOnset) => {
      if (calibActiveRef.current) {
        const clicks = calibClickTimesRef.current
        let bestDist = Infinity
        let bestOffset: number | null = null
        for (const c of clicks) {
          const diff = ev.onsetTimeSec - c
          if (diff >= -0.15 && diff <= 0.3 && Math.abs(diff) < bestDist) {
            bestDist = Math.abs(diff)
            bestOffset = diff
          }
        }
        if (bestOffset !== null) {
          calibOffsetsRef.current.push(bestOffset)
          const count = calibOffsetsRef.current.length
          setLatencyCalibHits(Math.min(6, count))
          if (count >= 6) {
            calibActiveRef.current = false
            calibTimersRef.current.forEach((t) => window.clearTimeout(t))
            calibTimersRef.current = []
            const sorted = [...calibOffsetsRef.current].sort((a, b) => a - b)
            const medianSec = sorted[Math.floor(sorted.length / 2)]
            const ms = Math.max(-100, Math.min(250, Math.round(medianSec * 1000)))
            setLatencyOffsetMs(ms)
            latencyMsRef.current = ms
            saveAudioPref('latency', ms)
            setLatencyCalibHits(null)
            setFeedback({ kind: 'ok', text: `节拍延迟校准完成：已补偿 ${ms > 0 ? `+${ms}` : ms} ms` })
          }
        }
        return
      }

      if (!sessionActiveRef.current) return
      if (ev.onsetTimeSec < sessionStartSecRef.current) return

      const effectiveOnsetSec = ev.onsetTimeSec - latencyMsRef.current / 1000
      const curMode = modeRef.current

      if (curMode === 'free') {
        const inferred = inferFretPosition(ev.midi, lastFreePosRef.current)
        const provisional: FreeCrawlEvent = {
          id: ev.id,
          onsetTimeSec: effectiveOnsetSec,
          midi: ev.midi,
          frequency: ev.frequency,
          cents: ev.cents,
          clarity: ev.clarity,
          peakDb: ev.peakDb,
          sustainMs: 0,
          buzzRatio: 0,
          bleedRatio: 0,
          bleedMidi: null,
          minBodyClarity: 1,
          octaveFolded: ev.octaveFolded,
          stringIdx: inferred?.stringIdx ?? null,
          fret: inferred?.fret ?? null,
          ambiguous: inferred?.ambiguous ?? false,
          flag: 'clean',
          harmonicRatio: ev.harmonicRatio ?? null,
          positionInferred: true,
        }
        provisional.flag = classifyFreeNoiseFlag(provisional)
        const freeIdx = freeEventsRef.current.length
        freeEventsRef.current.push(provisional)
        freeNoteIdToIdxRef.current.set(ev.id, freeIdx)
        if (inferred) {
          lastFreePosRef.current = { stringIdx: inferred.stringIdx, fret: inferred.fret }
          setFreeLastHand((prev) => ({
            stringIdx: inferred.stringIdx,
            fret: inferred.fret,
            seq: (prev?.seq ?? 0) + 1,
          }))
        }
        setFreeMarkers((prev) => upsertFreeMarker(prev, provisional))
        setFreeLive(freeLiveSnapshot(freeEventsRef.current))
        setFeedback({
          kind: provisional.flag === 'clean' ? 'ok' : provisional.flag === 'muted' ? 'bad' : 'warn',
          text: freeEventText(provisional),
        })
        return
      }

      const curNotes = notesRef.current
      if (curNotes.length === 0) return
      let targetIdx = cursorRef.current

      if (curMode === 'speed' && gridStartSecRef.current !== null) {
        const secPerBeat = 60 / Math.max(30, bpmRef.current)
        if (effectiveOnsetSec < gridStartSecRef.current - 0.35 * secPerBeat) return
        let bestIdx = -1
        let bestDist = Infinity
        for (let i = 0; i < curNotes.length; i++) {
          if (attemptsRef.current.has(i)) continue
          const slotSec = gridStartSecRef.current + beatOf(curNotes[i], i) * secPerBeat
          const dist = Math.abs(effectiveOnsetSec - slotSec)
          const tol = Math.max(0.28, secPerBeat * 0.65)
          if (dist <= tol && dist < bestDist) {
            bestDist = dist
            bestIdx = i
          }
        }
        if (bestIdx === -1) return
        targetIdx = bestIdx
      } else if (targetIdx >= curNotes.length) {
        return
      }

      const exp = curNotes[targetIdx]
      const pitchOk =
        ev.midi !== null &&
        ev.frequency !== null &&
        ev.midi === exp.midi &&
        Math.abs(ev.cents ?? 999) <= PASS_CENTS

      const attempt: RecordedAttempt = {
        noteIdx: targetIdx,
        onsetTimeSec: effectiveOnsetSec,
        detectedMidi: ev.midi,
        cents: ev.cents,
        clarity: ev.clarity,
        peakDb: ev.peakDb,
        sustainMs: 0,
        buzzRatio: 0,
        bleedRatio: 0,
        bleedMidi: null,
        minBodyClarity: 1,
        pitchOk,
        octaveFolded: ev.octaveFolded,
      }

      if (!attemptsRef.current.has(targetIdx)) {
        attemptsRef.current.set(targetIdx, attempt)
      }
      noteIdToIdxRef.current.set(ev.id, targetIdx)

      if (curMode === 'speed') {
        if (!pitchOk) {
          errorIdxsRef.current.add(targetIdx)
          setErrorIdxs(new Set(errorIdxsRef.current))
        }
        const nextIdx = Math.min(curNotes.length - 1, targetIdx + 1)
        cursorRef.current = nextIdx
        setCursorIdx(nextIdx)
        trackerRef.current?.setExpectedMidi(curNotes[nextIdx]?.midi ?? null)
        setFeedback({
          kind: pitchOk ? 'ok' : 'bad',
          text: pitchOk
            ? `✓ ${6 - exp.stringIdx}弦${exp.fret}品 ${ev.cents !== null ? `${ev.cents > 0 ? '+' : ''}${ev.cents}c` : ''}`
            : ev.midi !== null
              ? `偏音：弹了 ${midiToNoteName(ev.midi)}（要 ${midiToNoteName(exp.midi)}）`
              : `${6 - exp.stringIdx}弦发闷，按实再拨`,
        })
        return
      }

      if (pitchOk) {
        errorIdxsRef.current.delete(targetIdx)
        setErrorIdxs(new Set(errorIdxsRef.current))
        const next = targetIdx + 1
        setFeedback({
          kind: 'ok',
          text: `✓ ${6 - exp.stringIdx}弦${exp.fret}品 ${midiToNoteName(exp.midi)}${ev.cents !== null ? ` (${ev.cents > 0 ? '+' : ''}${ev.cents}c)` : ''}`,
        })
        if (next >= curNotes.length) {
          cursorRef.current = curNotes.length
          setCursorIdx(curNotes.length)
          window.setTimeout(() => {
            if (sessionActiveRef.current) finalizeSession()
          }, 260)
        } else {
          cursorRef.current = next
          setCursorIdx(next)
          trackerRef.current?.setExpectedMidi(curNotes[next].midi)
        }
      } else {
        errorIdxsRef.current.add(targetIdx)
        setErrorIdxs(new Set(errorIdxsRef.current))
        setFeedback({
          kind: 'bad',
          text:
            ev.midi === null || ev.clarity < 0.72
              ? `闷音：${6 - exp.stringIdx}弦${exp.fret}品未按实，指尖立起贴近品丝`
              : `弹成了 ${midiToNoteName(ev.midi)}，请拨 ${6 - exp.stringIdx}弦${exp.fret}品`,
        })
      }
    },
    [finalizeSession],
  )

  const handleNoteFinalize = useCallback((ev: TrackedNoteFinalize) => {
    const freeIdx = freeNoteIdToIdxRef.current.get(ev.id)
    if (freeIdx !== undefined) {
      const existing = freeEventsRef.current[freeIdx]
      if (existing) {
        existing.sustainMs = ev.sustainMs
        existing.peakDb = Math.max(existing.peakDb, ev.peakDb)
        existing.buzzRatio = ev.buzzRatio
        existing.bleedRatio = ev.bleedRatio
        existing.bleedMidi = ev.bleedMidi
        existing.minBodyClarity = ev.minBodyClarity
        if (ev.harmonicRatio !== null && ev.harmonicRatio !== undefined) {
          existing.harmonicRatio = ev.harmonicRatio
        }
        if (ev.steadyCents !== null && ev.steadyCents !== undefined) {
          existing.cents = ev.steadyCents
        }
        existing.flag = classifyFreeNoiseFlag(existing)
        setFreeMarkers((prev) => upsertFreeMarker(prev, existing))
        setFreeLive(freeLiveSnapshot(freeEventsRef.current))
        if (existing.flag !== 'clean' && sessionActiveRef.current) {
          setFeedback({
            kind: existing.flag === 'muted' ? 'bad' : 'warn',
            text: freeEventText(existing),
          })
        }
      }
      freeNoteIdToIdxRef.current.delete(ev.id)
      return
    }
    const idx = noteIdToIdxRef.current.get(ev.id)
    if (idx === undefined) return
    const existing = attemptsRef.current.get(idx)
    if (existing) {
      existing.sustainMs = ev.sustainMs
      existing.peakDb = Math.max(existing.peakDb, ev.peakDb)
      existing.buzzRatio = ev.buzzRatio
      existing.bleedRatio = ev.bleedRatio
      existing.bleedMidi = ev.bleedMidi
      existing.minBodyClarity = ev.minBodyClarity
      if (ev.avgClarity > 0) existing.clarity = Math.max(existing.clarity, ev.avgClarity)
      if (ev.steadyCents !== null && ev.steadyCents !== undefined && existing.pitchOk) {
        existing.cents = ev.steadyCents
      }

      const hasBuzz =
        ev.buzzRatio >= 0.25 ||
        (ev.minBodyClarity < 0.72 && existing.clarity < 0.84)
      const hasBleed = ev.bleedRatio >= 0.3
      if ((hasBuzz || hasBleed) && existing.pitchOk) {
        if (!buzzIdxsRef.current.has(idx)) {
          buzzIdxsRef.current.add(idx)
          setBuzzIdxs(new Set(buzzIdxsRef.current))
          setLiveNoiseCount(buzzIdxsRef.current.size)
        }
        const note = notesRef.current[idx]
        if (note && sessionActiveRef.current) {
          setFeedback({
            kind: 'warn',
            text: hasBuzz
              ? `杂音：${6 - note.stringIdx}弦${note.fret}品轻微打品，指尖靠近品丝按实`
              : `串弦：${6 - note.stringIdx}弦${note.fret}品带出 ${ev.bleedMidi ? midiToNoteName(ev.bleedMidi) : '邻弦'} 余音`,
          })
        }
      }
    }
    noteIdToIdxRef.current.delete(ev.id)
  }, [])

  const stopListen = useCallback(() => {
    listenGenRef.current++
    unsubscribeFramesRef.current?.()
    unsubscribeFramesRef.current = null
    handleRef.current?.stop()
    handleRef.current = null
    if (wakeRef.current) {
      window.removeEventListener('pointerdown', wakeRef.current)
      window.removeEventListener('keydown', wakeRef.current)
      wakeRef.current = null
    }
    listenStartingRef.current = false
    setListenStarting(false)
    setLiveRunning(false)
    setLivePitch(null)
    setLevelRms(0)
  }, [])

  const startListen = useCallback(
    async (deviceOverride?: string) => {
      if (handleRef.current || listenStartingRef.current) return
      const gen = listenGenRef.current
      const targetDev =
        deviceOverride !== undefined ? deviceOverride : deviceId || defaultDeviceId
      const isPinnedDefault = Boolean(defaultDeviceId && targetDev === defaultDeviceId)
      listenStartingRef.current = true
      setListenStarting(true)
      setLiveError(null)

      let handle: GuitarInputHandle
      try {
        try {
          handle = await startGuitarInput(targetDev || undefined, {
            channelMode,
            gain,
            highPassHz: 60,
            fftSize: 4096,
            enableWorklet: true,
            monitorEnabled: monitorEnabledRef.current,
            monitorVolume,
            monitorTone,
            outputDeviceId,
          })
        } catch (e) {
          const gone =
            !!targetDev &&
            e instanceof DOMException &&
            (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')
          if (!gone) throw e
          if (isPinnedDefault) {
            if (gen !== listenGenRef.current) return
            listenStartingRef.current = false
            if (aliveRef.current) {
              setListenStarting(false)
              setLiveError(formatMissingDefaultMicError(defaultDeviceLabel))
            }
            return
          }
          setDeviceId('')
          saveAudioPref('device', '')
          handle = await startGuitarInput(undefined, {
            channelMode,
            gain,
            highPassHz: 60,
            fftSize: 4096,
            enableWorklet: true,
            monitorEnabled: monitorEnabledRef.current,
            monitorVolume,
            monitorTone,
            outputDeviceId,
          })
        }
      } catch (e) {
        if (gen !== listenGenRef.current) return
        listenStartingRef.current = false
        if (aliveRef.current) {
          setListenStarting(false)
          setLiveError(formatInputError(e))
        }
        return
      }

      if (gen !== listenGenRef.current || !aliveRef.current) {
        handle.stop()
        return
      }

      handleRef.current = handle
      listenStartingRef.current = false
      setListenStarting(false)
      setLiveRunning(true)
      setChannelCount(handle.channelCount)
      setCtxSuspended(handle.context.state === 'suspended')
      setDeviceLabel(handle.stream.getAudioTracks()[0]?.label || '声卡输入')

      const actualId = handle.stream.getAudioTracks()[0]?.getSettings().deviceId
      if (actualId) {
        setDeviceId(actualId)
        saveAudioPref('device', actualId)
      }
      const trackLabel = handle.stream.getAudioTracks()[0]?.label
      if (targetDev && targetDev === defaultDeviceId && trackLabel && trackLabel !== defaultDeviceLabel) {
        setDefaultDeviceLabel(trackLabel)
        saveDefaultInputDevice(defaultDeviceId, trackLabel)
      }
      void listAudioInputs()
        .then((list) => {
          if (aliveRef.current) setAudioDevices(list)
        })
        .catch(() => undefined)
      void listAudioOutputs()
        .then((list) => {
          if (aliveRef.current) setOutputDevices(list)
        })
        .catch(() => undefined)

      const wake = () => {
        void handle.context
          .resume()
          .then(() => {
            if (aliveRef.current) setCtxSuspended(handle.context.state === 'suspended')
          })
          .catch(() => undefined)
      }
      wakeRef.current = wake
      window.addEventListener('pointerdown', wake)
      window.addEventListener('keydown', wake)
      wake()

      const tracker = new RealtimeGuitarTracker({
        noiseFloor,
        minClarity: 0.78,
        polyphonicMode: false,
        strumMode: false,
        calibrationProfile: pickupProfileRef.current,
        onOnset: handleNoteOnset,
        onFinalize: handleNoteFinalize,
      })
      const curNote = notesRef.current[cursorRef.current]
      tracker.setExpectedMidi(modeRef.current === 'free' ? null : curNote ? curNote.midi : null)
      trackerRef.current = tracker

      unsubscribeFramesRef.current = handle.subscribeFrames((pkt) => {
        if (calibratingRef.current && pkt.peak > calibratePeakRef.current) {
          calibratePeakRef.current = pkt.peak
        }

        tracker.processBlock(pkt.samples, pkt.sampleRate, pkt.audioTimeSec)

        if (
          sessionActiveRef.current &&
          takeSampleCountRef.current <
            pkt.sampleRate * (fullNeckRef.current || modeRef.current === 'free' ? 600 : 120)
        ) {
          if (takeSampleCountRef.current === 0) {
            takeStartAudioSecRef.current = pkt.audioTimeSec - pkt.samples.length / pkt.sampleRate
          }
          takeChunksRef.current.push(pkt.samples.slice())
          takeSampleCountRef.current += pkt.samples.length
          takeSampleRateRef.current = pkt.sampleRate
        }

        const now = performance.now()
        if (now - lastUiPushRef.current < 50) return
        lastUiPushRef.current = now

        setLevelRms(tracker.getCurrentRms())
        setLivePitch(tracker.getLivePitch())
        setCtxSuspended(handle.context.state === 'suspended')
      })
    },
    [channelMode, defaultDeviceId, defaultDeviceLabel, deviceId, gain, handleNoteFinalize, handleNoteOnset, monitorTone, monitorVolume, noiseFloor, outputDeviceId],
  )

  const handleToggleMonitor = useCallback(() => {
    const next = !monitorEnabledRef.current
    monitorEnabledRef.current = next
    setMonitorEnabled(next)
    saveAudioPref('monitorEnabled', next)
    if (!handleRef.current) {
      void startListen()
      return
    }
    if (next && handleRef.current.context.state === 'suspended') {
      void handleRef.current.context
        .resume()
        .then(() => {
          if (aliveRef.current) setCtxSuspended(false)
          handleRef.current?.setMonitorEnabled(next)
        })
        .catch(() => undefined)
    } else {
      handleRef.current.setMonitorEnabled(next)
    }
  }, [startListen])

  useEffect(() => {
    aliveRef.current = true
    const t = window.setTimeout(() => {
      if (aliveRef.current) void startListen()
    }, 0)
    return () => {
      window.clearTimeout(t)
      aliveRef.current = false
      clearTimers()
      stopDemo()
      stopTakeReplay()
      calibTimersRef.current.forEach((id) => window.clearTimeout(id))
      stopListen()
      void replayCtxRef.current?.close().catch(() => undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    trackerRef.current?.setCallbacks({
      onOnset: handleNoteOnset,
      onFinalize: handleNoteFinalize,
    })
  }, [handleNoteOnset, handleNoteFinalize])

  useEffect(() => {
    pickupProfileRef.current = pickupProfile
    trackerRef.current?.setCalibrationProfile(pickupProfile)
  }, [pickupProfile])

  const resetSession = useCallback(() => {
    sessionGenRef.current++
    if (sessionActiveRef.current && takeSampleCountRef.current > 0) {
      commitLastTake()
    }
    // Any uncommitted chunks are discarded here; the committed take (if any)
    // was already snapshotted above, so its start time no longer lives here.
    takeChunksRef.current = []
    takeSampleCountRef.current = 0
    takeStartAudioSecRef.current = null
    clearTimers()
    stopDemo()
    stopTakeReplay()
    sessionActiveRef.current = false
    setSessionActive(false)
    setCountInLeft(0)
    setPlayheadBeat(null)
    cursorRef.current = 0
    setCursorIdx(0)
    attemptsRef.current.clear()
    noteIdToIdxRef.current.clear()
    freeEventsRef.current = []
    freeNoteIdToIdxRef.current.clear()
    lastFreePosRef.current = null
    setFreeMarkers([])
    setFreeLastHand(null)
    setFreeLive({ count: 0, noiseCount: 0, bpm: null, lastText: null, lastCents: null })
    errorIdxsRef.current.clear()
    setErrorIdxs(new Set())
    buzzIdxsRef.current.clear()
    setBuzzIdxs(new Set())
    setLiveNoiseCount(0)
    gridStartSecRef.current = null
    sessionStartSecRef.current = 0
    setFeedback(null)
    setModalOpen(false)
    setLoopPassCount(0)
    trackerRef.current?.reset()
    const first = notesRef.current[0]
    trackerRef.current?.setExpectedMidi(first ? first.midi : null)
  }, [clearTimers, commitLastTake, stopDemo, stopTakeReplay])

  const startSession = useCallback(
    async (modeOverride?: 'follow' | 'speed' | 'free') => {
      const mode = modeOverride ?? modeRef.current
      setPracticeMode(mode)
      modeRef.current = mode
      setActiveTab('practice')
      // resetSession also stops demo playback, scheduled clicks, and take replay.
      resetSession()
      const gen = sessionGenRef.current
      takeChunksRef.current = []
      takeSampleCountRef.current = 0
      takeStartAudioSecRef.current = null

      if (!handleRef.current) {
        await startListen()
        if (gen !== sessionGenRef.current || !aliveRef.current) return
      }
      if (mode === 'free' && !handleRef.current) {
        // startListen already surfaced the failure via liveError (red bar in
        // AudioControlBar, incl. the pinned-default-mic case): abort rather
        // than start a deaf free-crawl session, and restore follow bias.
        const firstAbort = notesRef.current[0]
        trackerRef.current?.setExpectedMidi(firstAbort ? firstAbort.midi : null)
        setFeedback({ kind: 'bad', text: '声卡监听启动失败，自由爬已中断：请处理顶部红条提示后重试' })
        return
      }
      if (handleRef.current?.context.state === 'suspended') {
        await handleRef.current.context.resume().catch(() => undefined)
        if (gen !== sessionGenRef.current || !aliveRef.current) return
      }

      sessionStartSecRef.current = handleRef.current?.context.currentTime ?? 0
      sessionActiveRef.current = true
      setSessionActive(true)

      if (mode === 'free') {
        // No metronome lock, no target note: listen objectively to real pitch.
        trackerRef.current?.setExpectedMidi(null)
        setFeedback({
          kind: 'info',
          text: '自由爬：随意在任意把位爬格子，系统实时推断实际弹出的弦品，弹完点「结束并诊断」',
        })
      } else if (mode === 'speed') {
        const curBpm = bpmRef.current
        const secPerBeat = 60 / Math.max(30, curBpm)
        const bpb = 4
        const ctx = handleRef.current?.context
        const baseCtxTime = (ctx?.currentTime ?? 0) + 0.14
        const gridStart = baseCtxTime + bpb * secPerBeat
        gridStartSecRef.current = gridStart

        setCountInLeft(bpb)
        for (let i = 0; i < bpb; i++) {
          if (metronomeRef.current) playClick(baseCtxTime + i * secPerBeat, i === 0)
          const t = window.setTimeout(() => {
            if (!sessionActiveRef.current) return
            setCountInLeft(bpb - i - 1)
          }, Math.round((0.14 + (i + 1) * secPerBeat) * 1000))
          countInTimersRef.current.push(t)
        }

        const curNotes = notesRef.current
        const totalBeats = curNotes.length
          ? Math.max(...curNotes.map((n, i) => beatOf(n, i))) + 1
          : bpb
        const clickCount = Math.ceil(totalBeats)
        if (metronomeRef.current) {
          for (let b = 0; b < clickCount; b++) {
            playClick(gridStart + b * secPerBeat, b % bpb === 0)
          }
        }

        const tickPlayhead = () => {
          if (!sessionActiveRef.current || gridStartSecRef.current === null) return
          const nowSec = handleRef.current?.context.currentTime ?? 0
          const relBeat = (nowSec - gridStartSecRef.current) / secPerBeat
          setPlayheadBeat(relBeat >= 0 ? relBeat : 0)
          playheadRafRef.current = requestAnimationFrame(tickPlayhead)
        }
        playheadRafRef.current = requestAnimationFrame(tickPlayhead)

        const totalMs = Math.round((0.14 + (bpb + totalBeats + 0.35) * secPerBeat) * 1000)
        finishTimerRef.current = window.setTimeout(() => {
          if (sessionActiveRef.current) finalizeSession()
        }, totalMs)
        setFeedback({ kind: 'info', text: `倒计时 ${bpb} 拍后开始 · ${curBpm} BPM` })
      } else {
        setFeedback({ kind: 'info', text: '准备就绪，直接拨响高亮音（系统同步检测打品与串弦杂音）' })
      }
    },
    [finalizeSession, playClick, resetSession, startListen],
  )

  useEffect(() => {
    startSessionRef.current = startSession
  }, [startSession])

  const handleBpmChange = useCallback(
    (next: number) => {
      const clamped = Math.max(40, Math.min(160, next))
      if (demoPlaying) stopDemo()
      setBpm(clamped)
      bpmRef.current = clamped
      if (sessionActiveRef.current && modeRef.current === 'speed') {
        void startSession('speed')
      }
    },
    [demoPlaying, startSession, stopDemo],
  )

  const playDemo = useCallback(() => {
    if (demoPlaying) {
      stopDemo()
      return
    }
    stopTakeReplay()
    resetSession()
    const gen = ++demoGenRef.current
    setDemoPlaying(true)
    const secPerBeat = 60 / Math.max(40, bpm)
    const events = activeNotes.map((note, i) => ({
      freq: midiToFrequency(note.midi),
      atSec: beatOf(note, i) * secPerBeat,
      durSec: secPerBeat * 0.85,
    }))
    void playNotes(events)
    activeNotes.forEach((_, i) => {
      const t = window.setTimeout(() => {
        if (demoGenRef.current === gen) {
          setDemoIdxs([i])
          setCursorIdx(i)
        }
      }, beatOf(activeNotes[i], i) * secPerBeat * 1000)
      demoTimersRef.current.push(t)
    })
    const endSec = activeNotes.length
      ? beatOf(activeNotes[activeNotes.length - 1], activeNotes.length - 1) * secPerBeat + secPerBeat
      : 0.5
    demoTimersRef.current.push(
      window.setTimeout(() => {
        if (demoGenRef.current === gen) {
          setDemoIdxs([])
          setDemoPlaying(false)
          setCursorIdx(0)
        }
      }, endSec * 1000),
    )
  }, [activeNotes, bpm, demoPlaying, resetSession, stopDemo, stopTakeReplay])

  const applyDrill = useCallback(
    (drill: WeakAreaRecommendation['drill'], criteria?: DrillAcceptanceCriteria | null) => {
      setPattern(drill.pattern)
      setFullNeck(Boolean(drill.fullNeck))
      setStartFret(drill.startFret)
      setStringScope(drill.stringScope)
      setCustomStrings(drill.customStrings ? [...drill.customStrings] : undefined)
      setLoopBarIdx(null)
      setAutoLoop(drill.enableLoop)
      autoLoopRef.current = drill.enableLoop
      const nextBpm = Math.max(40, Math.min(160, bpm + drill.bpmDelta))
      setBpm(nextBpm)
      bpmRef.current = nextBpm
      let nextCriteria: DrillAcceptanceCriteria | null = null
      if (criteria) {
        const withBpm: Omit<DrillAcceptanceCriteria, 'summary'> = {
          ...criteria,
          targetBpm: nextBpm,
        }
        nextCriteria = { ...withBpm, summary: formatAcceptanceSummary(withBpm) }
      }
      updateActiveDrill(
        nextCriteria
          ? { criteria: nextCriteria, consecutivePasses: 0, lastResult: null }
          : null,
      )
      setActiveTab('practice')
      setModalOpen(false)
      resetSession()
      setFeedback({
        kind: 'info',
        text: `已切换至强化训练${drill.customStrings ? `（${drill.customStrings.map((s) => `${6 - s}弦`).join('、')}）` : ''} · ${nextBpm} BPM${nextCriteria ? ` · 验收标准：${nextCriteria.summary}` : ''}`,
      })
    },
    [bpm, resetSession, updateActiveDrill],
  )

  const handleDrillString = useCallback(
    (stringIdx: number) => {
      const criteria = buildStringDrillAcceptance(stringIdx, bpmRef.current)
      updateActiveDrill({ criteria, consecutivePasses: 0, lastResult: null })
      setStringScope('custom')
      setCustomStrings([stringIdx])
      setLoopBarIdx(null)
      setAutoLoop(true)
      autoLoopRef.current = true
      setActiveTab('practice')
      setModalOpen(false)
      resetSession()
      setFeedback({
        kind: 'info',
        text: `已锁定 ${6 - stringIdx}弦 单弦循环强化，消除打品与闷音后再切回全弦 · 验收标准：${criteria.summary}`,
      })
    },
    [resetSession, updateActiveDrill],
  )

  const exitDrill = useCallback(() => {
    updateActiveDrill(null)
  }, [updateActiveDrill])

  const goTodayReview = useCallback(() => {
    setModalOpen(false)
    setActiveTab('report')
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        !!target?.closest?.('[data-app-select-menu="true"], [data-app-select-trigger="true"]')
      if (inInput && target?.closest?.('[data-app-select-menu="true"], [data-app-select-trigger="true"]')) return
      if (e.key === 'Escape') {
        if (modalOpen) setModalOpen(false)
        else if (aiDrawerOpen) setAiDrawerOpen(false)
        else if (sessionActiveRef.current) resetSession()
        return
      }
      if (inInput) return
      if (e.code === 'Space') {
        e.preventDefault()
        if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
        if (sessionActiveRef.current && modeRef.current === 'free') finishFreeCrawl()
        else if (sessionActiveRef.current) resetSession()
        else void startSession('follow')
      } else if (e.key === 'l' || e.key === 'L') {
        setAutoLoop((v) => !v)
      } else if (e.key === 'h' || e.key === 'H') {
        handleToggleMonitor()
      } else if (e.key === 'd' || e.key === 'D') {
        playDemo()
      } else if (e.key === 'r' || e.key === 'R') {
        resetSession()
      } else if (e.key === 'm' || e.key === 'M') {
        setMetronomeOn((v) => !v)
      } else if (e.key === 'a' || e.key === 'A') {
        setAiDrawerOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [aiDrawerOpen, finishFreeCrawl, handleToggleMonitor, modalOpen, playDemo, resetSession, startSession])

  const handleCalibrateNoise = () => {
    if (!liveRunning || calibrating) return
    setCalibrating(true)
    calibratingRef.current = true
    calibratePeakRef.current = 0
    setFeedback({ kind: 'info', text: '请保持琴弦安静 0.6 秒，正在测定底噪…' })
    window.setTimeout(() => {
      calibratingRef.current = false
      setCalibrating(false)
      const measured = Math.max(0.004, Math.min(0.06, Math.round(calibratePeakRef.current * 1.8 * 1000) / 1000))
      setNoiseFloor(measured)
      trackerRef.current?.setNoiseFloor(measured)
      saveAudioPref('gate', measured)
      setFeedback({ kind: 'ok', text: `底噪校准完成，门限 ${(20 * Math.log10(measured)).toFixed(0)} dB` })
    }, 650)
  }

  const handleStartLatencyCalib = async () => {
    if (!handleRef.current) await startListen()
    const ctx = handleRef.current?.context
    if (!ctx) return
    if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined)
    resetSession()
    calibTimersRef.current.forEach((t) => window.clearTimeout(t))
    calibTimersRef.current = []

    const step = 0.75
    const base = ctx.currentTime + 0.15
    const captureClicks: number[] = []
    for (let i = 0; i < 8; i++) {
      const t = base + i * step
      playClick(t, i >= 2)
      if (i >= 2) captureClicks.push(t)
    }
    calibClickTimesRef.current = captureClicks
    calibOffsetsRef.current = []
    calibActiveRef.current = true
    setLatencyCalibHits(0)
    setFeedback({ kind: 'info', text: '从第 3 声开始跟着每一拍轻拨空弦（共 6 下）' })

    const endTimer = window.setTimeout(() => {
      if (!calibActiveRef.current) return
      calibActiveRef.current = false
      setLatencyCalibHits(null)
      if (calibOffsetsRef.current.length >= 2) {
        const sorted = [...calibOffsetsRef.current].sort((a, b) => a - b)
        const medianSec = sorted[Math.floor(sorted.length / 2)]
        const ms = Math.max(-100, Math.min(250, Math.round(medianSec * 1000)))
        setLatencyOffsetMs(ms)
        latencyMsRef.current = ms
        saveAudioPref('latency', ms)
        setFeedback({ kind: 'ok', text: `节拍延迟校准完成：已补偿 ${ms > 0 ? `+${ms}` : ms} ms` })
      } else {
        setFeedback({ kind: 'bad', text: '有效拨弦不足，请调高增益或靠近节拍再试' })
      }
    }, Math.round((0.15 + 8 * step + 0.3) * 1000))
    calibTimersRef.current.push(endTimer)
  }

  const currentNote = activeNotes[Math.min(cursorIdx, Math.max(0, activeNotes.length - 1))]
  const guideNote = demoIdxs.length > 0 ? activeNotes[demoIdxs[0]] : currentNote
  const isFreeActive = practiceMode === 'free' && sessionActive
  // Realtime cents capsule source: continuous live pitch first, else the last
  // committed free-crawl note's cents.
  const freeLiveCents =
    isFreeActive && livePitch ? livePitch.cents : isFreeActive ? freeLive.lastCents : null
  const freeCentsTone =
    freeLiveCents !== null && Number.isFinite(freeLiveCents)
      ? Math.abs(freeLiveCents) <= 10
        ? 'ok'
        : Math.abs(freeLiveCents) <= 25
          ? 'warn'
          : 'bad'
      : null

  const detectedMarkers: DetectedMarker[] = useMemo(() => {
    if (practiceMode === 'free' && sessionActive) return freeMarkers
    if (!livePitch) return []
    const pos = chooseDetectedPosition(
      livePitch.midi,
      OPEN_MIDI,
      currentNote ? { stringIdx: currentNote.stringIdx, fret: currentNote.fret } : null,
    )
    if (!pos) return []
    const isMatch =
      currentNote !== undefined &&
      livePitch.midi === currentNote.midi &&
      Math.abs(livePitch.cents) <= PASS_CENTS
    return [
      {
        stringIdx: pos.stringIdx,
        fret: pos.fret,
        label: livePitch.note,
        state: isMatch ? 'correct' : sessionActive ? 'wrong' : 'free',
      },
    ]
  }, [currentNote, freeMarkers, livePitch, practiceMode, sessionActive])

  const maxFretNeeded = useMemo(() => {
    const markerMax = freeMarkers.reduce((m, p) => Math.max(m, p.fret), 0)
    const maxF = Math.max(activeNotes.reduce((m, n) => Math.max(m, n.fret), 0), isFreeActive ? markerMax : 0)
    return maxF <= 5 && !isFreeActive ? 7 : 12
  }, [activeNotes, freeMarkers, isFreeActive])

  const uniqueBars = useMemo(() => {
    const map = new Map<number, { stringIdx: number; minFret: number; maxFret: number }>()
    fullNotes.forEach((n, i) => {
      const b = n.barIdx ?? Math.floor(i / 4)
      const existing = map.get(b)
      if (!existing) {
        map.set(b, { stringIdx: n.stringIdx, minFret: n.fret, maxFret: n.fret })
      } else {
        existing.minFret = Math.min(existing.minFret, n.fret)
        existing.maxFret = Math.max(existing.maxFret, n.fret)
      }
    })
    return [...map.entries()].map(([barIdx, v]) => ({ barIdx, ...v }))
  }, [fullNotes])

  const progressPct = Math.min(100, Math.round((cursorIdx / Math.max(1, activeNotes.length)) * 100))
  const goalPct = Math.min(100, Math.round((dailyStats.todayRuns / dailyStats.dailyGoal) * 100))

  const stageBorderClass =
    feedback?.kind === 'ok'
      ? 'border-emerald-500/60'
      : feedback?.kind === 'warn'
        ? 'border-amber-500/60'
        : feedback?.kind === 'bad'
          ? 'border-red-500/50'
          : 'border-[var(--border2)]'

  const reportPanelConfig = {
    pattern: selectedReportRecord?.pattern ?? pattern,
    startFret: selectedReportRecord?.startFret ?? startFret,
    bpm: selectedReportRecord?.bpm ?? bpm,
    fullNeck: selectedReportRecord
      ? latestReport?.mode === 'free' || Boolean(selectedReportRecord.fullNeck)
      : latestReport?.mode === 'free'
        ? true
        : fullNeck,
  }

  // Audio replay / slice playback is only valid for the report that the
  // buffered take was committed under — never for an older history report.
  const viewedReportRunId = selectedReportRecord?.id ?? null
  const canReplayViewedTake =
    hasLastTake && lastTakeRunId !== null && viewedReportRunId === lastTakeRunId
  const viewedNoteAudioOffsetsSec = canReplayViewedTake ? lastTakeNoteOffsetsSec : undefined
  const viewedRecordingSaved =
    lastSavedRecordingRunId !== null && viewedReportRunId === lastSavedRecordingRunId

  const panelActiveDrill =
    (selectedReportRecord ? recordToPanelDrill(selectedReportRecord) : null) ??
    (activeDrill
      ? { criteria: activeDrill.criteria, result: activeDrill.lastResult }
      : null)

  const openSavedReport = (record: SpiderRunRecord) => {
    void (async () => {
      try {
        const report = (await getSpiderReport(record.id)) ?? loadSpiderReport(record.id)
        if (!report) return
        setLatestReport(report)
        setSelectedReportRecord(record)
        setSavedReportIds((prev) => new Set([...prev, record.id]))
        setModalOpen(true)
      } catch (err) {
        console.warn('[SpiderWalk] 从 SQLite 读取报告失败，回退 localStorage', err)
        const report = loadSpiderReport(record.id)
        if (!report) return
        setLatestReport(report)
        setSelectedReportRecord(record)
        setModalOpen(true)
      }
    })()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 1. Top Context Bar */}
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--panel)]/65 px-4 py-1.5 lg:px-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-sm font-bold sm:text-base">每日爬格子</h1>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.1)] px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--acc))] tabular-nums">
              <CalendarCheck2 className="size-3.5" aria-hidden />
              今日 {dailyStats.todayRuns}/{dailyStats.dailyGoal} 轮
              {dailyStats.streakDays > 0 && (
                <>
                  <span className="opacity-50">·</span>
                  <Flame className="size-3.5 text-amber-500" aria-hidden />
                  连续 {dailyStats.streakDays} 天
                </>
              )}
            </span>

            <div className="flex items-center rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  stopDemo()
                  setActiveTab('practice')
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors ${
                  activeTab === 'practice'
                    ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Activity className="size-3.5" aria-hidden />
                练习台
              </button>
              <button
                type="button"
                onClick={() => {
                  stopDemo()
                  setActiveTab('report')
                }}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors ${
                  activeTab === 'report'
                    ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <BarChart3 className="size-3.5" aria-hidden />
                今日回顾与评估
                {history.length > 0 && (
                  <span className="rounded-full bg-[rgb(var(--acc)/0.15)] px-1.5 text-[10px] font-bold tabular-nums text-[rgb(var(--acc))]">
                    今日 {todayReview.totalRuns}/{todayReview.dailyGoal}
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              aria-pressed={guideExpanded}
              onClick={() => {
                if (activeTab !== 'practice') {
                  setActiveTab('practice')
                  setGuideExpanded(true)
                } else {
                  setGuideExpanded((v) => !v)
                }
              }}
              title="爬格子教程"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                guideExpanded
                  ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))]'
                  : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]'
              }`}
            >
              <BookOpen className="size-3.5" aria-hidden />
              <span>教程</span>
            </button>

            <button
              type="button"
              onClick={() => setAiDrawerOpen(true)}
              title="向 AI 助教提问 (A)"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                aiDrawerOpen
                  ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.14)] font-medium text-[rgb(var(--acc))]'
                  : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:border-[rgb(var(--acc)/0.6)] hover:bg-[var(--sunken)]'
              }`}
            >
              <Sparkles className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
              <span>问 AI</span>
              {qaCount > 0 && (
                <span className="rounded-full bg-[rgb(var(--acc)/0.18)] px-1.5 text-[10px] font-semibold tabular-nums text-[rgb(var(--acc))]">
                  {qaCount}
                </span>
              )}
            </button>

            {activeTab === 'practice' && latestReport && (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="flex items-center gap-1 rounded-lg border border-[rgb(var(--acc)/0.5)] bg-[rgb(var(--acc)/0.12)] px-2.5 py-1 text-xs font-semibold text-[rgb(var(--acc))] hover:bg-[rgb(var(--acc)/0.22)]"
              >
                <BarChart3 className="size-3.5" aria-hidden />
                上次报告
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPickupCalibOpen(true)
                if (!handleRef.current) void startListen()
              }}
              title="15 秒空弦校准：测底噪并建立你这把琴的拾音器指纹"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                pickupProfile
                  ? 'border-emerald-500/50 bg-emerald-500/10 font-medium text-emerald-600 dark:text-emerald-300'
                  : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]'
              }`}
            >
              <Target className="size-3.5" aria-hidden />
              <span>空弦校准</span>
              {pickupProfile && (
                <>
                  <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                  <span className="text-[10px] font-semibold">已校准</span>
                </>
              )}
            </button>
          </div>

          <AudioControlBar
            devices={audioDevices}
            deviceId={deviceId}
            outputDevices={outputDevices}
            outputDeviceId={outputDeviceId}
            supportsOutputSelect={supportsOutputSelect}
            channelCount={channelCount}
            channelMode={channelMode}
            gain={gain}
            noiseFloor={noiseFloor}
            latencyOffsetMs={latencyOffsetMs}
            levelRms={levelRms}
            liveRunning={liveRunning}
            listenStarting={listenStarting}
            ctxSuspended={ctxSuspended}
            liveError={liveError}
            deviceLabel={deviceLabel}
            livePitch={livePitch}
            expectedMidi={isFreeActive ? null : currentNote ? currentNote.midi : null}
            calibrating={calibrating}
            latencyCalibHits={latencyCalibHits}
            monitorEnabled={monitorEnabled}
            monitorVolume={monitorVolume}
            monitorTone={monitorTone}
            onToggleListen={() => (liveRunning ? stopListen() : void startListen())}
            onToggleMonitor={handleToggleMonitor}
            onMonitorVolumeChange={(v) => {
              setMonitorVolume(v)
              saveAudioPref('monitorVolume', v)
              handleRef.current?.setMonitorVolume(v)
            }}
            onMonitorToneChange={(t) => {
              setMonitorTone(t)
              saveAudioPref('monitorTone', t)
              handleRef.current?.setMonitorTone(t)
            }}
            onDeviceChange={(v) => {
              setDeviceId(v)
              saveAudioPref('device', v)
              stopListen()
              void startListen(v)
            }}
            defaultDeviceId={defaultDeviceId}
            defaultDeviceLabel={defaultDeviceLabel}
            onSetDefaultDevice={(id, label) => {
              setDefaultDeviceId(id)
              setDefaultDeviceLabel(label)
              saveDefaultInputDevice(id, label)
            }}
            onClearDefaultDevice={() => {
              setDefaultDeviceId('')
              setDefaultDeviceLabel('')
              clearDefaultInputDevice()
            }}
            onOutputDeviceChange={(sinkId) => {
              setOutputDeviceId(sinkId)
              saveAudioPref('outputDevice', sinkId)
              void handleRef.current?.setOutputDevice(sinkId)
            }}
            onTestOutputSound={() => {
              void handleRef.current?.playMonitorTestTone()
            }}
            onChannelModeChange={(m) => {
              setChannelMode(m)
              saveAudioPref('channel', m)
              handleRef.current?.setChannelMode(m)
            }}
            onGainChange={(g) => {
              setGain(g)
              saveAudioPref('gain', g)
              handleRef.current?.setGain(g)
            }}
            onNoiseFloorChange={(f) => {
              setNoiseFloor(f)
              saveAudioPref('gate', f)
              trackerRef.current?.setNoiseFloor(f)
            }}
            onLatencyOffsetChange={(ms) => {
              setLatencyOffsetMs(ms)
              latencyMsRef.current = ms
              saveAudioPref('latency', ms)
            }}
            onCalibrateNoise={handleCalibrateNoise}
            onStartLatencyCalib={() => void handleStartLatencyCalib()}
          />
        </div>
      </div>

      {/* 2. Main Body */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'practice' ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left/Center Desktop Practice Workbench (fits 1 viewport, zero outer scroll) */}
            <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-2.5 overflow-hidden px-4 py-2.5 lg:px-5">
              {/* Single-Row Desktop Config Toolbar */}
              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)]/90 px-3 py-1.5 text-xs">
                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--faint)]">指序</span>
                  <AppSelect
                    value={pattern}
                    options={SPIDER_PATTERNS.map((p) => ({
                      value: p.id,
                      label: p.label,
                      description: p.desc,
                    }))}
                    onChange={(v) => {
                      setPattern(v as SpiderPatternId)
                      setLoopBarIdx(null)
                      resetSession()
                    }}
                    title={currentPatternDef.desc}
                    size="sm"
                  />
                </label>

                <div className="flex items-center gap-1">
                  <span className="text-[var(--faint)]">品位</span>
                  <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--sunken)]/80 p-0.5">
                    {START_FRETS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => {
                          setFullNeck(false)
                          setStartFret(f)
                          setLoopBarIdx(null)
                          resetSession()
                        }}
                        className={`rounded-md px-2 py-0.5 tabular-nums transition-colors ${
                          startFret === f && !fullNeck
                            ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {f}品
                      </button>
                    ))}
                    <button
                      type="button"
                      title="覆盖 1–12 品全指板爬格子"
                      onClick={() => {
                        setFullNeck(true)
                        setLoopBarIdx(null)
                        resetSession()
                      }}
                      className={`rounded-md px-2 py-0.5 tabular-nums transition-colors ${
                        fullNeck
                          ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      全品 1–12
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-1.5">
                  <span className="text-[var(--faint)]">琴弦</span>
                  {stringScope === 'custom' && customStrings ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStringScope('all')
                        setCustomStrings(undefined)
                        setLoopBarIdx(null)
                        resetSession()
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2 font-semibold text-amber-700 dark:text-amber-300"
                      title="点击恢复全部 6–1 弦"
                    >
                      定向：{customStrings.map((s) => `${6 - s}弦`).join('、')}
                      <X className="size-3" />
                    </button>
                  ) : (
                    <AppSelect
                      value={stringScope}
                      options={(['all', 'low', 'mid', 'high'] as const).map((sc) => ({
                        value: sc,
                        label: STRING_SCOPE_PRESETS[sc].label,
                      }))}
                      onChange={(v) => {
                        setStringScope(v as StringScopeId)
                        setCustomStrings(undefined)
                        setLoopBarIdx(null)
                        resetSession()
                      }}
                      size="sm"
                    />
                  )}
                </label>

                <div className="flex items-center gap-1">
                  <span className="text-[var(--faint)]">拍值</span>
                  <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--sunken)]/80 p-0.5">
                    {([['quarter', '四分'], ['eighth', '八分']] as const).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setSubdivision(id)
                          resetSession()
                        }}
                        className={`rounded-md px-2 py-0.5 transition-colors ${
                          subdivision === id
                            ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {cumulativeWeak.recommendedDrill && cumulativeWeak.topWeakStrings.length > 0 && stringScope !== 'custom' && (
                  <button
                    type="button"
                    onClick={() =>
                      applyDrill(cumulativeWeak.recommendedDrill!, cumulativeWeak.recommendedAcceptance)
                    }
                    className="ml-auto inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                  >
                    <Target className="size-3.5" aria-hidden />
                    强化：{cumulativeWeak.topWeakStrings.map((s) => `${6 - s}弦`).join('、')}
                  </button>
                )}
              </div>

              {activeDrill && (
                <div
                  className={`flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 rounded-xl border px-3 py-1 text-xs ${
                    activeDrill.lastResult?.graduated
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-amber-500/40 bg-amber-500/8'
                  }`}
                >
                  <span className="font-bold text-[var(--text)]">专项验收目标</span>
                  <span className="font-semibold text-[rgb(var(--acc))]">{activeDrill.criteria.label}</span>
                  {acceptanceCapsules(activeDrill.criteria, activeDrill.consecutivePasses).map(
                    (capsule) => (
                      <span
                        key={capsule}
                        className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-medium tabular-nums text-[var(--muted)]"
                      >
                        {capsule}
                      </span>
                    ),
                  )}
                  {activeDrill.lastResult?.graduated ? (
                    <>
                      <span className="font-bold text-emerald-600 dark:text-emerald-300">已过关！</span>
                      <button
                        type="button"
                        onClick={exitDrill}
                        className="ml-auto rounded-lg border border-emerald-500/50 bg-[var(--panel)] px-2.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                      >
                        结束专项
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exitDrill()
                          goTodayReview()
                        }}
                        className="rounded-lg bg-emerald-600 px-2.5 py-0.5 font-semibold text-white hover:bg-emerald-500"
                      >
                        今日回顾
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={exitDrill}
                      className="ml-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-0.5 font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      退出专项
                    </button>
                  )}
                </div>
              )}

              {/* Hero Practice Stage (flex-1 so Fretboard + TabStaff fit 100% on one screen) */}
              <section
                className={`relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-sm transition-colors ${stageBorderClass}`}
              >
                {/* Prompt Banner */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sunken)]/40 px-4 py-1.5">
                  {isFreeActive ? (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="flex shrink-0 items-center justify-center rounded-lg bg-amber-500 px-2 py-1 text-xs font-bold text-white">
                        自由爬
                      </span>
                      <p className="text-base font-bold tracking-tight sm:text-lg">
                        {freeLive.lastText ?? '随意爬：上行/下行/跳弦/换把都可以，弹完点「结束并诊断」'}
                      </p>
                      {freeCentsTone !== null && freeLiveCents !== null && (
                        <span
                          title="音准偏差（相对最近半音）：绿 ≤10c、黄 ≤25c、红 >25c"
                          className={`gx-pop rounded-full border px-2 py-0.5 text-xs font-bold tabular-nums ${
                            freeCentsTone === 'ok'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : freeCentsTone === 'warn'
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-300'
                          }`}
                        >
                          {formatCentsTag(freeLiveCents)}
                        </span>
                      )}
                    </div>
                  ) : guideNote && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--acc))] text-sm font-bold text-white">
                        {leftFingerFor(guideNote, activeNotes) ?? guideNote.finger ?? '♪'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-base font-bold tracking-tight sm:text-lg">
                          {6 - guideNote.stringIdx}弦{guideNote.fret}品
                          <span className="mx-1.5 text-[var(--faint)]">·</span>
                          <span className="text-[rgb(var(--acc))]">{midiToNoteName(guideNote.midi)}</span>
                        </p>
                        {leftFingerFor(guideNote, activeNotes) !== null && (
                          <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-sky-600 dark:text-sky-300">
                            左{leftFingerFor(guideNote, activeNotes)}指
                          </span>
                        )}
                        {guideNote.finger && (
                          <span className="rounded-md bg-[var(--sunken)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                            右{guideNote.finger}指
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    <div className="hidden items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[11px] tabular-nums sm:flex">
                      {isFreeActive ? (
                        <>
                          <span className="font-semibold text-amber-600 dark:text-amber-300">自由爬</span>
                          <span className="text-[var(--border2)]">|</span>
                          <span className="text-[var(--faint)]">
                            已弹 <strong className="text-[var(--text)]">{freeLive.count} 音</strong>
                          </span>
                          <span className="text-[var(--border2)]">|</span>
                          <span className={freeLive.noiseCount > 0 ? 'font-semibold text-amber-500' : 'text-[var(--faint)]'}>
                            杂音 {freeLive.noiseCount}
                          </span>
                          <span className="text-[var(--border2)]">|</span>
                          <span className="text-[var(--faint)]">实测 ~{freeLive.bpm ?? '--'} BPM</span>
                        </>
                      ) : (
                        <>
                          <span className="text-[var(--faint)]">
                            进度 <strong className="text-[var(--text)]">{Math.min(cursorIdx, activeNotes.length)}/{activeNotes.length}</strong>
                          </span>
                          <span className="text-[var(--border2)]">|</span>
                          <span className={liveNoiseCount > 0 ? 'font-semibold text-amber-500' : 'text-[var(--faint)]'}>
                            杂音 {liveNoiseCount}
                          </span>
                          <span className="text-[var(--border2)]">|</span>
                          <span className={errorIdxs.size > 0 ? 'font-semibold text-red-500' : 'text-[var(--faint)]'}>
                            错/闷 {errorIdxs.size}
                          </span>
                        </>
                      )}
                    </div>

                    {feedback && (
                      <span
                        key={feedback.text}
                        className={`gx-pop rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          feedback.kind === 'ok'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : feedback.kind === 'warn'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : feedback.kind === 'bad'
                                ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                : 'bg-[var(--sunken)] text-[var(--muted)]'
                        }`}
                      >
                        {feedback.text}
                      </span>
                    )}

                    <div className="flex items-center gap-1 text-[11px]">
                      {(['fret', 'note', 'none'] as LabelMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setLabelMode(m)}
                          className={`rounded-md border px-1.5 py-0.5 ${
                            labelMode === m
                              ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] text-[rgb(var(--acc))]'
                              : 'border-[var(--border)] text-[var(--faint)]'
                          }`}
                        >
                          {m === 'fret' ? '品位' : m === 'note' ? '音名' : '隐藏'}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setShowLeftFinger((v) => !v)}
                        className={`hidden rounded-md border px-1.5 py-0.5 sm:inline-block ${
                          showLeftFinger
                            ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] text-[rgb(var(--acc))]'
                            : 'border-[var(--border)] text-[var(--faint)]'
                        }`}
                      >
                        左指
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowRightFinger((v) => !v)}
                        className={`hidden rounded-md border px-1.5 py-0.5 sm:inline-block ${
                          showRightFinger
                            ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] text-[rgb(var(--acc))]'
                            : 'border-[var(--border)] text-[var(--faint)]'
                        }`}
                      >
                        右指
                      </button>
                    </div>
                  </div>
                </div>

                {!isFreeActive && (
                  <div className="h-[3px] w-full shrink-0 bg-[var(--track)]">
                    <div className="h-full bg-[rgb(var(--acc))] transition-all duration-150" style={{ width: `${progressPct}%` }} />
                  </div>
                )}

                {countInLeft > 0 && (
                  <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-[var(--bg)]/55 backdrop-blur-[2px]">
                    <span
                      key={countInLeft}
                      className="gx-pop flex size-24 items-center justify-center rounded-full bg-[rgb(var(--acc))] text-5xl font-black text-white shadow-2xl"
                    >
                      {countInLeft}
                    </span>
                    <span className="mt-2 rounded-full bg-[var(--panel)] px-3 py-1 text-xs font-semibold text-[var(--text)] shadow">
                      准备第 1 拍
                    </span>
                  </div>
                )}

                {/* Flexible Fretboard Area */}
                <div className="flex min-h-[140px] flex-1 items-center justify-center px-4 py-1">
                  <div className="h-full max-h-[290px] w-full">
                    <Fretboard
                      notes={isFreeActive ? [] : activeNotes}
                      targetIdx={isFreeActive ? -1 : Math.min(cursorIdx, Math.max(0, activeNotes.length - 1))}
                      doneCount={isFreeActive ? 0 : cursorIdx}
                      activeIdxs={demoIdxs}
                      labelMode={labelMode}
                      showRightFinger={showRightFinger}
                      showLeftFinger={showLeftFinger}
                      detectedPositions={detectedMarkers}
                      errorIdxs={errorIdxs}
                      buzzIdxs={buzzIdxs}
                      maxFret={maxFretNeeded}
                    />
                  </div>
                </div>

                {/* Live Animated Left & Right Hands Directly Below Fretboard */}
                <div className="shrink-0 border-t border-[var(--border)] bg-[var(--sunken)]/18 px-3 py-1.5">
                  <div className="mx-auto w-full max-w-[1240px]">
                    {(() => {
                      const stepIdx = demoIdxs[0] ?? cursorIdx
                      if (isFreeActive) {
                        const fStr = freeLastHand?.stringIdx ?? null
                        const fFret = freeLastHand?.fret ?? null
                        const freeBase =
                          fFret !== null && fFret >= 1 ? Math.floor((fFret - 1) / 4) * 4 + 1 : startFret
                        const freeFinger =
                          fFret !== null && fFret >= 1
                            ? Math.max(1, Math.min(4, fFret - freeBase + 1))
                            : null
                        const seq = freeLastHand?.seq ?? 0
                        return (
                          <HandGuideStrip
                            compact
                            mode="pick"
                            activeLeftFingers={[1, 2, 3, 4]}
                            activeRightFingers={['i', 'm']}
                            highlightLeftFinger={freeFinger}
                            highlightRightFinger={seq % 2 === 0 ? 'i' : 'm'}
                            targetStringIdx={fStr}
                            targetFret={fFret}
                            baseFret={freeBase}
                            strokeDir={seq % 2 === 0 ? 'down' : 'up'}
                            actionKey={`free-${seq}`}
                          />
                        )
                      }
                      const curLf = guideNote ? leftFingerFor(guideNote, activeNotes) : null
                      const spiderBase =
                        guideNote && guideNote.fret >= 1
                          ? fullNeck
                            ? Math.floor((guideNote.fret - 1) / 4) * 4 + 1
                            : startFret
                          : startFret
                      // Ascending keep-fingers (保留指): earlier lower fingers on the same string stay down.
                      const keepSet = new Set<number>()
                      if (guideNote && curLf !== null) {
                        for (let k = Math.max(0, stepIdx - 3); k < stepIdx; k++) {
                          const prev = activeNotes[k]
                          if (!prev || prev.stringIdx !== guideNote.stringIdx) continue
                          const pf = leftFingerFor(prev, activeNotes)
                          if (pf !== null && pf < curLf && prev.fret < guideNote.fret) {
                            keepSet.add(pf)
                          }
                        }
                      }
                      return (
                        <HandGuideStrip
                          compact
                          mode="pick"
                          activeLeftFingers={[1, 2, 3, 4]}
                          activeRightFingers={['i', 'm']}
                          highlightLeftFinger={curLf}
                          highlightRightFinger={guideNote?.finger ?? (stepIdx % 2 === 0 ? 'i' : 'm')}
                          keepLeftFingers={keepSet.size > 0 ? [...keepSet].sort((a, b) => a - b) : null}
                          targetStringIdx={guideNote?.stringIdx ?? null}
                          targetFret={guideNote?.fret ?? null}
                          baseFret={spiderBase}
                          strokeDir={stepIdx % 2 === 0 ? 'down' : 'up'}
                          actionKey={`sp-${stepIdx}-${guideNote?.stringIdx ?? ''}-${guideNote?.fret ?? ''}`}
                        />
                      )
                    })()}
                  </div>
                </div>

                {/* Compact TabStaff Dock (never pushed off-screen) */}
                <div className="shrink-0 border-t border-[var(--border)] bg-[var(--sunken)]/20 px-3 py-1.5">
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--muted)]">六线谱</span>
                      {uniqueBars.length > 1 && (
                        <label className="flex items-center gap-1 text-[var(--faint)]">
                          <span>单小节循环：</span>
                          <AppSelect
                            value={loopBarIdx === null ? 'all' : String(loopBarIdx)}
                            options={[
                              { value: 'all', label: `全部（${uniqueBars.length} 小节）` },
                              ...uniqueBars.map((b) => ({
                                value: String(b.barIdx),
                                label: fullNeck
                                  ? `第${b.barIdx + 1}小节 · ${6 - b.stringIdx}弦 ${b.minFret}–${b.maxFret}品`
                                  : `第${b.barIdx + 1}小节 · ${6 - b.stringIdx}弦`,
                              })),
                            ]}
                            onChange={(v) => {
                              if (v === 'all') {
                                setLoopBarIdx(null)
                              } else {
                                setLoopBarIdx(Number(v))
                                setAutoLoop(true)
                              }
                              resetSession()
                            }}
                            size="xs"
                          />
                        </label>
                      )}
                      {loopBarIdx !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setLoopBarIdx(null)
                            resetSession()
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[rgb(var(--acc)/0.5)] bg-[rgb(var(--acc)/0.12)] px-1.5 py-0.5 font-semibold text-[rgb(var(--acc))]"
                        >
                          取消单节循环
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
                    <span className="hidden text-[10px] text-[var(--faint)] sm:inline">
                      提示：直接点击下方小节号也可快速单节循环
                    </span>
                  </div>
                  <TabStaff
                    notes={fullNotes}
                    activeIdx={
                      isFreeActive
                        ? -1
                        : loopBarIdx === null
                          ? (demoIdxs[0] ?? Math.min(cursorIdx, Math.max(0, fullNotes.length - 1)))
                          : Math.max(
                              0,
                              fullNotes.findIndex((n, i) => (n.barIdx ?? Math.floor(i / 4)) === loopBarIdx) +
                                Math.min(cursorIdx, Math.max(0, activeNotes.length - 1)),
                            )
                    }
                    errorIdxs={errorIdxs}
                    buzzIdxs={buzzIdxs}
                    playheadBeat={playheadBeat}
                    loopBarIdx={loopBarIdx}
                    onToggleLoopBar={(b) => {
                      setLoopBarIdx((prev) => (prev === b ? null : b))
                      resetSession()
                    }}
                    onSelectIdx={(i) => {
                      if (modeRef.current === 'free' && sessionActiveRef.current) return
                      if (loopBarIdx === null) {
                        cursorRef.current = i
                        setCursorIdx(i)
                      }
                    }}
                  />
                </div>
              </section>
            </div>

            {/* Right-Hand Docked Collapsible Tutorial Panel (0 vertical squeeze!) */}
            <SpiderGuidePanel
              patternDef={currentPatternDef}
              startFret={startFret}
              fullNeck={fullNeck}
              subdivision={subdivision}
              bpm={bpm}
              expanded={guideExpanded}
              onToggle={() => setGuideExpanded((v) => !v)}
            />
          </div>
        ) : (
          /* Tab 2: 今日回顾与评估 */
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 lg:px-5">
            <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-4 pb-4">
            {/* Daily Check-in Dashboard */}
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">每日爬格子打卡看板</h2>
                  <p className="mt-0.5 text-xs text-[var(--faint)]">每天 3 轮慢速高质量爬格子，比盲目冲速更稳</p>
                </div>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearSpiderHistory()
                      void clearSpiderRuns().catch((err) => {
                        console.warn('[SpiderWalk] 清空 SQLite 爬格子记录失败', err)
                      })
                      setHistory([])
                      setLatestReport(null)
                      setSavedReportIds(new Set())
                      setSelectedReportRecord(null)
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-[11px] text-[var(--faint)] hover:bg-[var(--sunken)] hover:text-red-500"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                    清空历史
                  </button>
                )}
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/50 p-3">
                  <span className="text-[11px] text-[var(--faint)]">今日目标</span>
                  <p className="mt-1 text-xl font-extrabold tabular-nums">
                    {dailyStats.todayRuns} / {dailyStats.dailyGoal} <span className="text-xs font-medium text-[var(--faint)]">轮</span>
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--track)]">
                    <div className="h-full rounded-full bg-[rgb(var(--acc))] transition-all" style={{ width: `${goalPct}%` }} />
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/50 p-3">
                  <span className="text-[11px] text-[var(--faint)]">连续打卡</span>
                  <p className="mt-1 text-xl font-extrabold tabular-nums">
                    {dailyStats.streakDays} <span className="text-xs font-medium text-[var(--faint)]">天</span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--faint)]">保持每天热身手感</p>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/50 p-3">
                  <span className="text-[11px] text-[var(--faint)]">今日最高分</span>
                  <p className="mt-1 text-xl font-extrabold tabular-nums">
                    {dailyStats.todayBestScore !== null ? `${dailyStats.todayBestScore}` : '--'}
                    <span className="ml-1 text-xs font-medium text-[var(--faint)]">分</span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--faint)]">
                    平均干净率 {dailyStats.todayAvgCleanRate !== null ? `${Math.round(dailyStats.todayAvgCleanRate * 100)}%` : '--'}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--sunken)]/50 p-3">
                  <span className="text-[11px] text-[var(--faint)]">干净过关最高速度</span>
                  <p className="mt-1 text-xl font-extrabold tabular-nums">
                    {dailyStats.bestCleanBpm !== null ? `${dailyStats.bestCleanBpm}` : '--'}
                    <span className="ml-1 text-xs font-medium text-[var(--faint)]">BPM</span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--faint)]">要求 ≥80分 且干净率 ≥85%</p>
                </div>
              </div>

              {/* 14-day streak strip */}
              <div className="mt-4">
                <span className="mb-1.5 block text-[11px] font-medium text-[var(--muted)]">近 14 天打卡记录</span>
                <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-14">
                  {dailyStats.last14Days.map((d) => {
                    const hit = d.count > 0
                    const full = d.count >= dailyStats.dailyGoal
                    return (
                      <div
                        key={d.dateKey}
                        title={`${d.dateKey}：${d.count} 轮${d.bestScore !== null ? ` · 最高 ${d.bestScore} 分` : ''}`}
                        className={`flex flex-col items-center rounded-lg border px-1 py-1.5 text-[10px] tabular-nums ${
                          full
                            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : hit
                              ? 'border-[rgb(var(--acc)/0.4)] bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]'
                              : d.isToday
                                ? 'border-dashed border-[rgb(var(--acc)/0.6)] bg-[var(--sunken)]/60 text-[var(--text)]'
                                : 'border-[var(--border)] bg-[var(--sunken)]/40 text-[var(--faint)]'
                        }`}
                      >
                        <span>{d.label}</span>
                        <span className="mt-0.5 font-bold">{d.count}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </section>

            {/* Today Review */}
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">今日练习回顾</h2>
                  <p className="mt-0.5 text-xs tabular-nums text-[var(--faint)]">
                    {todayReview.dateKey} · 今日 {todayReview.totalRuns}/{todayReview.dailyGoal} 轮
                    {todayReview.goalDone ? ' · 已达成今日目标' : ''}
                  </p>
                </div>
                <span className="rounded-full border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.1)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[rgb(var(--acc))]">
                  今日 {todayReview.totalRuns}/{todayReview.dailyGoal} 轮
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 text-xs sm:text-sm">
                <span className="rounded-full bg-[var(--sunken)] px-3 py-1 tabular-nums">
                  今日最高 {todayReview.bestScore !== null ? `${todayReview.bestScore}分` : '--'}
                </span>
                <span className="rounded-full bg-[var(--sunken)] px-3 py-1 tabular-nums">
                  均分 {todayReview.avgScore !== null ? `${todayReview.avgScore}分` : '--'}
                </span>
                <span className="rounded-full bg-[var(--sunken)] px-3 py-1 tabular-nums">
                  较首轮提升{' '}
                  {todayReview.scoreDelta !== null
                    ? `${todayReview.scoreDelta > 0 ? '+' : ''}${todayReview.scoreDelta}`
                    : '--'}
                </span>
                <span className="rounded-full bg-[var(--sunken)] px-3 py-1 tabular-nums">
                  平均干净率{' '}
                  {todayReview.avgCleanRate !== null
                    ? `${Math.round(todayReview.avgCleanRate * 100)}%`
                    : '--'}
                </span>
                <span className="rounded-full bg-amber-500/12 px-3 py-1 tabular-nums text-amber-700 dark:text-amber-300">
                  打品 {todayReview.totalBuzz} · 串弦 {todayReview.totalBleed} · 闷音{' '}
                  {todayReview.totalMuted}
                </span>
                <span className="rounded-full bg-[rgb(var(--acc)/0.12)] px-3 py-1 tabular-nums text-[rgb(var(--acc))]">
                  专项达标 {todayReview.drillPassedCount} · 过关 {todayReview.drillGraduatedCount}
                </span>
              </div>

              {todayReview.totalRuns === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center">
                  <p className="text-sm text-[var(--faint)]">今日还没有练习记录，先完成第 1 轮再来回顾。</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('practice')}
                    className="mt-3 rounded-lg bg-[rgb(var(--acc))] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 sm:text-sm"
                  >
                    去练习台开始第 1 轮
                  </button>
                </div>
              ) : (
                <div className="mt-4 space-y-1.5">
                  {todayReview.runs.map((r) => {
                    const pLabel =
                      SPIDER_PATTERNS.find((p) => p.id === r.pattern)?.shortLabel ?? r.pattern
                    const badge = recordDrillBadge(r)
                    const hasReport = savedReportIds.has(r.id)
                    return (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/45 px-3 py-2 text-xs sm:text-sm"
                      >
                        <span className="font-bold tabular-nums text-[var(--text)]">
                          {formatRunTime(r.evaluatedAt)}
                        </span>
                        <span className="font-medium">
                          {pLabel} · {r.fullNeck ? '全品 1–12' : `${r.startFret}品`}
                          {r.mode === 'free' ? ' · 自由爬' : r.mode === 'speed' ? ' · 稳拍评估' : ' · 跟弹体检'}
                        </span>
                        <span className="tabular-nums text-[var(--faint)]">
                          {r.mode === 'free' && r.actualBpm ? `${r.actualBpm} BPM` : `${r.bpm} BPM`}
                        </span>
                        <span className="font-bold tabular-nums">
                          {r.grade} · {r.score}分
                        </span>
                        <span className="tabular-nums text-[var(--faint)]">
                          干净 {Math.round(r.cleanNoteRate * 100)}% · 打品 {r.buzzCount} · 串弦{' '}
                          {r.bleedCount} · 闷音 {r.mutedCount}
                        </span>
                        {badge && (
                          <span
                            title={r.drillLabel}
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold sm:text-xs ${
                              r.drillGraduated
                                ? 'bg-emerald-500 text-white'
                                : r.drillPassed
                                  ? 'bg-[rgb(var(--acc))] text-white'
                                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {badge}
                          </span>
                        )}
                        <span className="ml-auto">
                          {hasReport ? (
                            <button
                              type="button"
                              onClick={() => openSavedReport(r)}
                              className="rounded-lg border border-[rgb(var(--acc)/0.5)] bg-[rgb(var(--acc)/0.12)] px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--acc))] hover:bg-[rgb(var(--acc)/0.22)] sm:text-xs"
                            >
                              查看报告
                            </button>
                          ) : (
                            <span className="text-[11px] text-[var(--faint)] sm:text-xs">仅摘要</span>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Cumulative Weak Zones Summary */}
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">累计薄弱区与杂音趋势</h2>
                  <p className="mt-0.5 text-xs text-[var(--faint)]">{cumulativeWeak.summaryText}</p>
                </div>
                {cumulativeWeak.recommendedDrill && (
                  <button
                    type="button"
                    onClick={() =>
                      applyDrill(cumulativeWeak.recommendedDrill!, cumulativeWeak.recommendedAcceptance)
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[rgb(var(--acc))] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <Target className="size-3.5" aria-hidden />
                    一键练高频薄弱区
                  </button>
                )}
              </div>

              {cumulativeWeak.runCount > 0 ? (
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">6 根琴弦平均健康度</h3>
                    <div className="space-y-1.5">
                      {cumulativeWeak.strings.map((s) => {
                        const color =
                          s.avgScore >= 85
                            ? 'bg-emerald-500'
                            : s.avgScore >= 70
                              ? 'bg-sky-500'
                              : s.avgScore >= 55
                                ? 'bg-amber-500'
                                : 'bg-red-500'
                        return (
                          <div key={s.stringIdx} className="flex items-center gap-2.5 text-xs">
                            <span className="w-10 font-semibold">{s.label}</span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                              <div className={`h-full rounded-full ${color}`} style={{ width: `${s.avgScore}%` }} />
                            </div>
                            <span className="w-10 text-right font-bold tabular-nums">{s.avgScore}</span>
                            <span className="w-24 text-right text-[10px] text-[var(--faint)] tabular-nums">
                              打品{s.buzzTotal} · 串弦{s.bleedTotal}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDrillString(s.stringIdx)}
                              className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))]"
                            >
                              单练
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-xs font-semibold text-[var(--muted)]">左手指累计表现</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {cumulativeWeak.fingers.map((f) => {
                        const isWeak = f.finger === cumulativeWeak.weakestFinger && (f.buzzTotal > 0 || (f.avgRelDb ?? 0) < -1.5)
                        return (
                          <div
                            key={f.finger}
                            className={`rounded-xl border p-3 text-xs ${
                              isWeak
                                ? 'border-amber-500/45 bg-amber-500/8'
                                : 'border-[var(--border)] bg-[var(--sunken)]/50'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-bold">{f.finger}</span>
                              <span className="tabular-nums text-[var(--faint)]">命中 {Math.round(f.avgHitRate * 100)}%</span>
                            </div>
                            <p className="mt-1 text-[11px] text-[var(--faint)] tabular-nums">
                              相对音量 {f.avgRelDb !== null ? `${f.avgRelDb > 0 ? '+' : ''}${f.avgRelDb}dB` : '--'}
                              {' · '}打品 {f.buzzTotal}次
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--faint)]">
                  还没有爬格子评估记录，切回「练习台」完成 1 轮即可生成热力图与杂音分析。
                </div>
              )}
            </section>

            {/* Latest Report Inline */}
            {latestReport && (
              <SpiderReportPanel
                inline
                report={latestReport}
                config={reportPanelConfig}
                history={history}
                onRetry={() => void startSession(latestReport.mode)}
                onAdjustBpm={(delta) => handleBpmChange(bpm + delta)}
                onApplyDrill={(rec) => applyDrill(rec.drill, rec.acceptance)}
                onDrillString={handleDrillString}
                canReplayTake={canReplayViewedTake}
                replayingTake={replayingTake}
                onToggleReplayTake={toggleTakeReplay}
                noteAudioOffsetsSec={viewedNoteAudioOffsetsSec}
                replayingRowIdx={canReplayViewedTake ? replayingRowIdx : null}
                onPlayNoteSlice={playTakeSlice}
                recordingSaved={viewedRecordingSaved}
                activeDrill={panelActiveDrill}
                onExitDrill={exitDrill}
                onGoTodayReview={goTodayReview}
              />
            )}

            {/* History Table */}
            {history.length > 0 && (
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold">最近练习记录</h2>
                  <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--sunken)]/70 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setHistoryView('today')}
                      aria-pressed={historyView === 'today'}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        historyView === 'today'
                          ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      仅看今日
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryView('all')}
                      aria-pressed={historyView === 'all'}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        historyView === 'all'
                          ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      全部记录
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[11px] text-[var(--faint)]">
                        <th className="py-2 pr-3 font-medium">时间</th>
                        <th className="py-2 pr-3 font-medium">指序 / 品位</th>
                        <th className="py-2 pr-3 font-medium">速度</th>
                        <th className="py-2 pr-3 font-medium">评分</th>
                        <th className="py-2 pr-3 font-medium">打品 / 串弦 / 闷音</th>
                        <th className="py-2 pr-3 font-medium">干净率</th>
                        <th className="py-2 pr-3 font-medium">专项验收</th>
                        <th className="py-2 font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]/70">
                      {(historyView === 'today'
                        ? [...history].reverse().filter((r) => r.dateKey === todayReview.dateKey)
                        : [...history].reverse()
                      )
                        .slice(0, 20)
                        .map((r) => {
                        const pLabel = SPIDER_PATTERNS.find((p) => p.id === r.pattern)?.shortLabel ?? r.pattern
                        const hasReport = savedReportIds.has(r.id)
                        const drillBadge = recordDrillBadge(r)
                        return (
                          <tr
                            key={r.id}
                            onClick={hasReport ? () => openSavedReport(r) : undefined}
                            title={hasReport ? '点击查看本轮完整报告' : undefined}
                            className={
                              hasReport
                                ? 'cursor-pointer hover:bg-[rgb(var(--acc)/0.08)]'
                                : 'hover:bg-[var(--sunken)]/40'
                            }
                          >
                            <td className="py-2 pr-3 tabular-nums text-[var(--faint)]">
                              {r.dateKey} {formatRunTime(r.evaluatedAt)}
                            </td>
                            <td className="py-2 pr-3 font-medium">
                              {pLabel} · {r.fullNeck ? '全品 1–12' : `${r.startFret}品`}
                              {r.mode === 'free' ? ' · 自由爬' : ''}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {r.mode === 'free' && r.actualBpm ? `${r.actualBpm} BPM` : `${r.bpm} BPM`}
                            </td>
                            <td className="py-2 pr-3 font-bold tabular-nums">
                              {r.grade} · {r.score}分
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {r.buzzCount} / {r.bleedCount} / {r.mutedCount}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              <span className={r.cleanNoteRate >= 0.85 ? 'font-semibold text-emerald-500' : 'font-semibold text-amber-500'}>
                                {Math.round(r.cleanNoteRate * 100)}%
                              </span>
                            </td>
                            <td className="py-2 pr-3">
                              {drillBadge ? (
                                <span
                                  title={r.drillLabel}
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                    r.drillGraduated
                                      ? 'bg-emerald-500 text-white'
                                      : r.drillPassed
                                        ? 'bg-[rgb(var(--acc))] text-white'
                                        : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  {drillBadge}
                                </span>
                              ) : (
                                <span className="text-[var(--faint)]">--</span>
                              )}
                            </td>
                            <td className="py-2">
                              {hasReport ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    openSavedReport(r)
                                  }}
                                  className="rounded-lg border border-[rgb(var(--acc)/0.5)] bg-[rgb(var(--acc)/0.12)] px-2.5 py-1 text-[11px] font-semibold text-[rgb(var(--acc))] transition-colors hover:bg-[rgb(var(--acc)/0.22)]"
                                >
                                  查看报告
                                </button>
                              ) : (
                                <span className="text-[11px] text-[var(--faint)]">仅摘要</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            </div>
          </div>
        )}
      </main>

      {/* 3. Bottom Fixed Transport Dock */}
      <footer className="shrink-0 border-t border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2 backdrop-blur lg:px-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={playDemo}
              className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                demoPlaying
                  ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                  : 'border-[var(--border2)] bg-[var(--sunken)]/70 text-[var(--text)] hover:bg-[var(--sunken)]'
              }`}
              title="示范听音 (D)"
            >
              <Volume2 className="size-3.5" aria-hidden />
              <span>{demoPlaying ? '停止示范' : '示范听音'}</span>
            </button>

            {hasLastTake && (
              <button
                type="button"
                onClick={toggleTakeReplay}
                className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                  replayingTake
                    ? 'border-red-500/40 bg-red-500/12 text-red-500'
                    : 'border-[var(--border2)] bg-[var(--sunken)]/70 text-[var(--text)] hover:bg-[var(--sunken)]'
                }`}
              >
                {replayingTake ? (
                  <Square className="size-3 fill-current" aria-hidden />
                ) : (
                  <Play className="size-3 fill-current" aria-hidden />
                )}
                <span>{replayingTake ? '停止回放' : '回放刚才'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setAutoLoop((v) => !v)}
              title="循环练习 (L)"
              className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                autoLoop
                  ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]'
                  : 'border-[var(--border2)] bg-[var(--sunken)]/70 text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]'
              }`}
            >
              <Repeat className="size-3.5" aria-hidden />
              <span>
                {autoLoop
                  ? loopBarIdx !== null
                    ? `循环第 ${loopBarIdx + 1} 弦组`
                    : '循环中'
                  : '循环练习'}
              </span>
              {autoLoop && loopPassCount > 0 && (
                <span className="rounded-full bg-[rgb(var(--acc))] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  第{loopPassCount + 1}遍
                </span>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                sessionActive && practiceMode === 'follow' ? resetSession() : void startSession('follow')
              }
              className={`flex h-10 items-center gap-1.5 rounded-xl px-5 text-sm font-semibold text-white shadow-sm transition-all ${
                sessionActive && practiceMode === 'follow'
                  ? 'bg-red-600 hover:bg-red-500'
                  : 'bg-[rgb(var(--acc))] hover:opacity-90'
              }`}
            >
              {sessionActive && practiceMode === 'follow' ? (
                <Square className="size-3.5 fill-current" aria-hidden />
              ) : (
                <Play className="size-4 fill-current" aria-hidden />
              )}
              <span>{sessionActive && practiceMode === 'follow' ? '停止体检' : '跟弹体检'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                sessionActive && practiceMode === 'speed' ? resetSession() : void startSession('speed')
              }
              className={`flex h-10 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                sessionActive && practiceMode === 'speed'
                  ? 'border-red-500 bg-red-600 text-white hover:bg-red-500'
                  : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--text)] hover:bg-[var(--track)]'
              }`}
            >
              {sessionActive && practiceMode === 'speed' ? (
                <Square className="size-3.5 fill-current" aria-hidden />
              ) : (
                <Timer className="size-4" aria-hidden />
              )}
              <span>{sessionActive && practiceMode === 'speed' ? '停止评估' : '稳拍评估'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                sessionActive && practiceMode === 'free' ? finishFreeCrawl() : void startSession('free')
              }
              title={
                fullNeck
                  ? '全品 1–12 推荐：不按固定顺序，随意爬全指板，系统实时推断弹出的弦品并生成诊断'
                  : '自由爬：不按固定顺序或节拍，随意爬任意把位，结束时生成诊断报告'
              }
              className={`flex h-10 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                sessionActive && practiceMode === 'free'
                  ? 'border-red-500 bg-red-600 text-white hover:bg-red-500'
                  : fullNeck
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 shadow-xs hover:bg-amber-500/25 dark:text-amber-300'
                    : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--text)] hover:bg-[var(--track)]'
              }`}
            >
              {sessionActive && practiceMode === 'free' ? (
                <Square className="size-3.5 fill-current" aria-hidden />
              ) : (
                <Sparkles className="size-4" aria-hidden />
              )}
              <span>{sessionActive && practiceMode === 'free' ? '结束并诊断' : '自由爬'}</span>
              {fullNeck && !(sessionActive && practiceMode === 'free') && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold leading-none text-white">
                  推荐
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={resetSession}
              title="重置 (R)"
              aria-label="重置"
              className="flex size-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
            >
              <RotateCcw className="size-4" aria-hidden />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 p-1 text-xs">
              {BPM_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleBpmChange(val)}
                  className={`hidden rounded-lg px-2 py-1 tabular-nums sm:inline-block ${
                    bpm === val
                      ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {val}
                </button>
              ))}
              <button
                type="button"
                onClick={() => handleBpmChange(bpm - 5)}
                className="rounded-lg px-1.5 py-1 text-[var(--muted)] hover:bg-[var(--panel)]"
                aria-label="降 5 BPM"
              >
                −
              </button>
              <span className="min-w-14 text-center font-semibold tabular-nums">{bpm} BPM</span>
              <button
                type="button"
                onClick={() => handleBpmChange(bpm + 5)}
                className="rounded-lg px-1.5 py-1 text-[var(--muted)] hover:bg-[var(--panel)]"
                aria-label="升 5 BPM"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setMetronomeOn((v) => !v)}
                title={metronomeOn ? '关闭节拍音 (M)' : '开启节拍音 (M)'}
                className="rounded-lg px-1.5 py-1 text-[var(--faint)] hover:bg-[var(--panel)] hover:text-[var(--text)]"
              >
                {metronomeOn ? <Volume2 className="size-3.5" aria-hidden /> : <VolumeX className="size-3.5" aria-hidden />}
              </button>
            </div>
            <span className="hidden text-[11px] text-[var(--faint)] xl:inline">
              Space 开始 · H 返听 · L 循环 · D 示范 · R 重置
            </span>
          </div>
        </div>
      </footer>

      {/* 4. AI Coach Drawer */}
      <AiCoachDrawer
        open={aiDrawerOpen}
        lesson={spiderAiLesson}
        onClose={() => setAiDrawerOpen(false)}
        onOpenSettings={() => onOpenSettings?.()}
        onLessonQaCountChange={setQaCount}
      />

      {/* Pickup open-string calibration modal */}
      {pickupCalibOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="关闭空弦校准"
            onClick={() => setPickupCalibOpen(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div className="relative z-10 max-h-[94vh] overflow-y-auto">
            <PickupCalibrationWizard
              variant="modal"
              profile={pickupProfile}
              getHandle={() => handleRef.current}
              ensureHandle={async () => {
                if (handleRef.current) return handleRef.current
                await startListen()
                return handleRef.current
              }}
              deviceLabel={deviceLabel ?? undefined}
              onSaved={(p) => {
                pickupProfileRef.current = p
                setPickupProfile(p)
                setNoiseFloor(p.recommendedNoiseFloor)
                noiseFloorRef.current = p.recommendedNoiseFloor
                saveAudioPref('gate', p.recommendedNoiseFloor)
                trackerRef.current?.setNoiseFloor(p.recommendedNoiseFloor)
                trackerRef.current?.setCalibrationProfile(p)
                setFeedback({
                  kind: 'ok',
                  text: `拾音器空弦校准已生效：底噪 ${Math.round(20 * Math.log10(p.recommendedNoiseFloor))} dB`,
                })
              }}
              onCleared={() => {
                pickupProfileRef.current = null
                setPickupProfile(null)
                trackerRef.current?.setCalibrationProfile(null)
              }}
              onClose={() => setPickupCalibOpen(false)}
            />
          </div>
        </div>
      )}

      {/* 5. Post-Run Report Modal */}
      {modalOpen && latestReport && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={() => setModalOpen(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div className="relative z-10 max-h-[94vh] w-[min(96vw,1360px)] overflow-y-auto p-2">
            <SpiderReportPanel
              report={latestReport}
              config={reportPanelConfig}
              history={history}
              onRetry={() => void startSession(latestReport.mode)}
              onAdjustBpm={(delta) => handleBpmChange(bpm + delta)}
              onApplyDrill={(rec) => applyDrill(rec.drill, rec.acceptance)}
              onDrillString={handleDrillString}
              onClose={() => setModalOpen(false)}
              canReplayTake={canReplayViewedTake}
              replayingTake={replayingTake}
              onToggleReplayTake={toggleTakeReplay}
              noteAudioOffsetsSec={viewedNoteAudioOffsetsSec}
              replayingRowIdx={canReplayViewedTake ? replayingRowIdx : null}
              onPlayNoteSlice={playTakeSlice}
              recordingSaved={viewedRecordingSaved}
              activeDrill={panelActiveDrill}
              onExitDrill={exitDrill}
              onGoTodayReview={goTodayReview}
            />
          </div>
        </div>
      )}
    </div>
  )
}

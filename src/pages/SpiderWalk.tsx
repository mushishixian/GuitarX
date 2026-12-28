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
import { loadAudioPrefs, saveAudioPref } from '@/beginner/storage'
import SpiderGuidePanel from '@/spider/SpiderGuidePanel'
import SpiderReportPanel from '@/spider/SpiderReportPanel'
import {
  STRING_SCOPE_PRESETS,
  computeDailyStats,
  reportToRunRecord,
  summarizeCumulativeWeakZones,
  type SpiderRunRecord,
  type StringScopeId,
  type WeakAreaRecommendation,
} from '@/spider/diagnostics'
import {
  appendSpiderRun,
  clearSpiderHistory,
  loadSpiderHistory,
  loadSpiderPrefs,
  saveSpiderPrefs,
} from '@/spider/storage'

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

export default function SpiderWalkPage({ onOpenSettings }: { onOpenSettings?: () => void }) {
  const initialAudioPrefs = useMemo(() => loadAudioPrefs(), [])
  const initialSpiderPrefs = useMemo(() => loadSpiderPrefs(), [])

  const [activeTab, setActiveTab] = useState<'practice' | 'report'>('practice')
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
  const [practiceMode, setPracticeMode] = useState<'follow' | 'speed'>('follow')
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
  const [demoIdxs, setDemoIdxs] = useState<number[]>([])
  const [demoPlaying, setDemoPlaying] = useState(false)
  const [feedback, setFeedback] = useState<InlineFeedback | null>(null)
  const [latestReport, setLatestReport] = useState<EvalReport | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [history, setHistory] = useState<SpiderRunRecord[]>(loadSpiderHistory)

  // Audio device & calibration state
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([])
  const [outputDevices, setOutputDevices] = useState<AudioOutputDevice[]>([])
  const [deviceId, setDeviceId] = useState(initialAudioPrefs.deviceId)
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
  const [liveRunning, setLiveRunning] = useState(false)
  const [listenStarting, setListenStarting] = useState(false)
  const [ctxSuspended, setCtxSuspended] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null)
  const [levelRms, setLevelRms] = useState(0)
  const [livePitch, setLivePitch] = useState<LivePitchSnapshot | null>(null)
  const [calibrating, setCalibrating] = useState(false)
  const [latencyCalibHits, setLatencyCalibHits] = useState<number | null>(null)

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
      tips: ['指尖垂直立起紧贴品丝后方', '下一根手指落下前保留前一指按住'],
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

  // Live refs
  const aliveRef = useRef(true)
  const handleRef = useRef<GuitarInputHandle | null>(null)
  const unsubscribeFramesRef = useRef<(() => void) | null>(null)
  const trackerRef = useRef<RealtimeGuitarTracker | null>(null)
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
  const monitorEnabledRef = useRef(monitorEnabled)
  const sessionActiveRef = useRef(sessionActive)
  const configRef = useRef({ pattern, startFret, subdivision, stringScope, customStrings, fullNeck })
  const fullNeckRef = useRef(fullNeck)
  const cursorRef = useRef(0)
  const attemptsRef = useRef<Map<number, RecordedAttempt>>(new Map())
  const noteIdToIdxRef = useRef<Map<number, number>>(new Map())
  const errorIdxsRef = useRef<Set<number>>(new Set())
  const buzzIdxsRef = useRef<Set<number>>(new Set())
  const gridStartSecRef = useRef<number | null>(null)
  const finishTimerRef = useRef<number | null>(null)
  const playheadRafRef = useRef(0)
  const countInTimersRef = useRef<number[]>([])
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
  const lastTakeRef = useRef<{ samples: Float32Array; sampleRate: number } | null>(null)
  const replaySourceRef = useRef<AudioBufferSourceNode | null>(null)
  const replayCtxRef = useRef<AudioContext | null>(null)

  useEffect(() => { notesRef.current = activeNotes }, [activeNotes])
  useEffect(() => { modeRef.current = practiceMode }, [practiceMode])
  useEffect(() => { bpmRef.current = bpm }, [bpm])
  useEffect(() => { metronomeRef.current = metronomeOn }, [metronomeOn])
  useEffect(() => { autoLoopRef.current = autoLoop }, [autoLoop])
  useEffect(() => { loopPassCountRef.current = loopPassCount }, [loopPassCount])
  useEffect(() => { latencyMsRef.current = latencyOffsetMs }, [latencyOffsetMs])
  useEffect(() => { monitorEnabledRef.current = monitorEnabled }, [monitorEnabled])
  useEffect(() => { sessionActiveRef.current = sessionActive }, [sessionActive])
  useEffect(() => {
    configRef.current = { pattern, startFret, subdivision, stringScope, customStrings, fullNeck }
  }, [pattern, startFret, subdivision, stringScope, customStrings, fullNeck])
  useEffect(() => { fullNeckRef.current = fullNeck }, [fullNeck])

  useEffect(() => {
    const cur = activeNotes[cursorIdx]
    trackerRef.current?.setExpectedMidi(cur ? cur.midi : null)
  }, [activeNotes, cursorIdx])

  const clearTimers = useCallback(() => {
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
  }, [])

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
  }, [])

  const commitLastTake = useCallback(() => {
    const total = takeSampleCountRef.current
    const sr = takeSampleRateRef.current
    if (total < Math.round(sr * 0.25) || takeChunksRef.current.length === 0) return
    const merged = new Float32Array(total)
    let off = 0
    for (const chunk of takeChunksRef.current) {
      merged.set(chunk, off)
      off += chunk.length
    }
    lastTakeRef.current = { samples: merged, sampleRate: sr }
    setHasLastTake(true)
    takeChunksRef.current = []
    takeSampleCountRef.current = 0
  }, [])

  const toggleTakeReplay = useCallback(() => {
    if (replayingTake) {
      stopTakeReplay()
      return
    }
    const take = lastTakeRef.current
    if (!take || take.samples.length === 0) return
    stopDemo()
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
    osc.start(atCtxTime)
    osc.stop(atCtxTime + 0.045)
  }, [])

  const startSessionRef = useRef<(modeOverride?: 'follow' | 'speed') => Promise<void>>(async () => {})

  const finalizeSession = useCallback(() => {
    clearTimers()
    commitLastTake()
    const nowCtx = handleRef.current?.context.currentTime ?? 0
    trackerRef.current?.flush(nowCtx)
    sessionActiveRef.current = false
    setSessionActive(false)
    setCountInLeft(0)
    setPlayheadBeat(null)

    const curNotes = notesRef.current
    const attempts = attemptsRef.current
    const curBpm = bpmRef.current
    const mode = modeRef.current
    const isLooping = autoLoopRef.current
    const cfg = configRef.current

    const res = evaluateExercise('spider', curNotes, attempts, {
      bpm: curBpm,
      mode,
      gridStartSec: gridStartSecRef.current,
    })

    setLatestReport(res)
    const runRec = reportToRunRecord(res, cfg)
    setHistory(appendSpiderRun(runRec))

    const sm = res.metrics.kind === 'spider' ? res.metrics : null
    const noiseCount = (sm?.buzzCount ?? 0) + (sm?.bleedCount ?? 0)

    if (isLooping) {
      const nextPass = loopPassCountRef.current + 1
      setLoopPassCount(nextPass)
      setFeedback({
        kind: noiseCount > 0 ? 'warn' : res.overallScore >= 75 ? 'ok' : 'info',
        text: `第 ${nextPass} 遍完成（${res.grade}级 ${res.overallScore}分${noiseCount > 0 ? ` · 杂音${noiseCount}处` : ' · 干净'}），继续循环…`,
      })
      window.setTimeout(() => {
        if (aliveRef.current && autoLoopRef.current) {
          void startSessionRef.current(mode)
        }
      }, mode === 'speed' ? 450 : 350)
    } else {
      setModalOpen(true)
      setFeedback({
        kind: noiseCount > 0 ? 'warn' : res.overallScore >= 75 ? 'ok' : 'info',
        text: `评估完成：${res.grade}级 ${res.overallScore}分 · ${noiseCount > 0 ? `发现 ${noiseCount} 处杂音` : '干净无杂音'}`,
      })
    }
  }, [clearTimers, commitLastTake])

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
      const curNotes = notesRef.current
      if (curNotes.length === 0) return

      const effectiveOnsetSec = ev.onsetTimeSec - latencyMsRef.current / 1000
      const curMode = modeRef.current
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
      const targetDev = deviceOverride ?? deviceId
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
        onOnset: handleNoteOnset,
        onFinalize: handleNoteFinalize,
      })
      const curNote = notesRef.current[cursorRef.current]
      tracker.setExpectedMidi(curNote ? curNote.midi : null)
      trackerRef.current = tracker

      unsubscribeFramesRef.current = handle.subscribeFrames((pkt) => {
        if (calibratingRef.current && pkt.peak > calibratePeakRef.current) {
          calibratePeakRef.current = pkt.peak
        }

        tracker.processBlock(pkt.samples, pkt.sampleRate, pkt.audioTimeSec)

        if (sessionActiveRef.current && takeSampleCountRef.current < pkt.sampleRate * (fullNeckRef.current ? 150 : 60)) {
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
    [channelMode, deviceId, gain, handleNoteFinalize, handleNoteOnset, monitorTone, monitorVolume, noiseFloor, outputDeviceId],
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

  const resetSession = useCallback(() => {
    if (sessionActiveRef.current && takeSampleCountRef.current > 0) {
      commitLastTake()
    }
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
    errorIdxsRef.current.clear()
    setErrorIdxs(new Set())
    buzzIdxsRef.current.clear()
    setBuzzIdxs(new Set())
    setLiveNoiseCount(0)
    gridStartSecRef.current = null
    setFeedback(null)
    setModalOpen(false)
    setLoopPassCount(0)
    trackerRef.current?.reset()
    const first = notesRef.current[0]
    trackerRef.current?.setExpectedMidi(first ? first.midi : null)
  }, [clearTimers, commitLastTake, stopDemo, stopTakeReplay])

  const startSession = useCallback(
    async (modeOverride?: 'follow' | 'speed') => {
      const mode = modeOverride ?? modeRef.current
      setPracticeMode(mode)
      modeRef.current = mode
      setActiveTab('practice')
      resetSession()
      takeChunksRef.current = []
      takeSampleCountRef.current = 0

      if (!handleRef.current) {
        await startListen()
      }
      if (handleRef.current?.context.state === 'suspended') {
        await handleRef.current.context.resume().catch(() => undefined)
      }

      sessionActiveRef.current = true
      setSessionActive(true)

      if (mode === 'speed') {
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
    (drill: WeakAreaRecommendation['drill']) => {
      setPattern(drill.pattern)
      setFullNeck(Boolean(drill.fullNeck))
      setStartFret(drill.startFret)
      setStringScope(drill.stringScope)
      setCustomStrings(drill.customStrings ? [...drill.customStrings] : undefined)
      setLoopBarIdx(null)
      setAutoLoop(drill.enableLoop)
      const nextBpm = Math.max(40, Math.min(160, bpm + drill.bpmDelta))
      setBpm(nextBpm)
      bpmRef.current = nextBpm
      setActiveTab('practice')
      setModalOpen(false)
      resetSession()
      setFeedback({
        kind: 'info',
        text: `已切换至强化训练${drill.customStrings ? `（${drill.customStrings.map((s) => `${6 - s}弦`).join('、')}）` : ''} · ${nextBpm} BPM`,
      })
    },
    [bpm, resetSession],
  )

  const handleDrillString = useCallback(
    (stringIdx: number) => {
      setStringScope('custom')
      setCustomStrings([stringIdx])
      setLoopBarIdx(null)
      setAutoLoop(true)
      setActiveTab('practice')
      setModalOpen(false)
      resetSession()
      setFeedback({
        kind: 'info',
        text: `已锁定 ${6 - stringIdx}弦 单弦循环强化，消除打品与闷音后再切回全弦`,
      })
    },
    [resetSession],
  )

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT'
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
        if (sessionActiveRef.current) resetSession()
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
  }, [aiDrawerOpen, handleToggleMonitor, modalOpen, playDemo, resetSession, startSession])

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

  const detectedMarkers: DetectedMarker[] = useMemo(() => {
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
  }, [currentNote, livePitch, sessionActive])

  const maxFretNeeded = useMemo(() => {
    const maxF = activeNotes.reduce((m, n) => Math.max(m, n.fret), 0)
    return maxF <= 5 ? 7 : 12
  }, [activeNotes])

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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 1. Top Context Bar */}
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--panel)]/65 px-4 py-2 lg:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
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
                评估与薄弱区
                {history.length > 0 && (
                  <span className="rounded-full bg-[rgb(var(--acc)/0.15)] px-1.5 text-[10px] font-bold tabular-nums text-[rgb(var(--acc))]">
                    {history.length}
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
            expectedMidi={currentNote ? currentNote.midi : null}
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
      <main className="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3 lg:px-6">
        {activeTab === 'practice' ? (
          <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start gap-3">
            <SpiderGuidePanel
              patternDef={currentPatternDef}
              startFret={startFret}
              fullNeck={fullNeck}
              subdivision={subdivision}
              bpm={bpm}
              expanded={guideExpanded}
              onToggle={() => setGuideExpanded((v) => !v)}
            />
            {/* Compact Spider Config Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[var(--border)] bg-[var(--panel)]/85 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[var(--faint)]">指序：</span>
                {SPIDER_PATTERNS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.desc}
                    onClick={() => {
                      setPattern(p.id)
                      setLoopBarIdx(null)
                      resetSession()
                    }}
                    className={`rounded-md border px-2 py-0.5 transition-colors ${
                      pattern === p.id
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {p.shortLabel}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[var(--faint)]">品位：</span>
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
                    className={`rounded-md border px-2 py-0.5 tabular-nums ${
                      startFret === f && !fullNeck
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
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
                  className={`rounded-md border px-2 py-0.5 tabular-nums ${
                    fullNeck
                      ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                      : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                  }`}
                >
                  全品 1–12
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[var(--faint)]">琴弦：</span>
                {(['all', 'low', 'mid', 'high'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => {
                      setStringScope(sc)
                      setCustomStrings(undefined)
                      setLoopBarIdx(null)
                      resetSession()
                    }}
                    className={`rounded-md border px-2 py-0.5 ${
                      stringScope === sc
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {STRING_SCOPE_PRESETS[sc].label}
                  </button>
                ))}
                {stringScope === 'custom' && customStrings && (
                  <button
                    type="button"
                    onClick={() => {
                      setStringScope('all')
                      setCustomStrings(undefined)
                      resetSession()
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300"
                    title="点击恢复全部 6–1 弦"
                  >
                    定向：{customStrings.map((s) => `${6 - s}弦`).join('、')}
                    <X className="size-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[var(--faint)]">拍值：</span>
                {([['quarter', '四分'], ['eighth', '八分']] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSubdivision(id)
                      resetSession()
                    }}
                    className={`rounded-md border px-2 py-0.5 ${
                      subdivision === id
                        ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {cumulativeWeak.recommendedDrill && cumulativeWeak.topWeakStrings.length > 0 && stringScope !== 'custom' && (
                <button
                  type="button"
                  onClick={() => applyDrill(cumulativeWeak.recommendedDrill!)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                >
                  <Target className="size-3.5" aria-hidden />
                  强化薄弱区：{cumulativeWeak.topWeakStrings.map((s) => `${6 - s}弦`).join('、')}
                </button>
              )}
            </div>

            {/* Hero Practice Stage */}
            <section
              className={`relative overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-sm transition-colors ${stageBorderClass}`}
            >
              {/* Prompt Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--sunken)]/40 px-4 py-3 sm:px-5">
                {guideNote && (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc))] text-base font-bold text-white">
                      {leftFingerFor(guideNote, activeNotes) ?? guideNote.finger ?? '♪'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lg font-bold tracking-tight sm:text-xl">
                        {6 - guideNote.stringIdx}弦{guideNote.fret}品
                        <span className="mx-1.5 text-[var(--faint)]">·</span>
                        <span className="text-[rgb(var(--acc))]">{midiToNoteName(guideNote.midi)}</span>
                      </p>
                      {leftFingerFor(guideNote, activeNotes) !== null && (
                        <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-600 dark:text-sky-300">
                          左{leftFingerFor(guideNote, activeNotes)}指
                        </span>
                      )}
                      {guideNote.finger && (
                        <span className="rounded-md bg-[var(--sunken)] px-2 py-0.5 text-xs font-semibold text-[var(--muted)]">
                          右{guideNote.finger}指
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {/* Live mini counters */}
                  <div className="hidden items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[11px] tabular-nums sm:flex">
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
                  </div>

                  {feedback && (
                    <span
                      key={feedback.text}
                      className={`gx-pop rounded-full px-3 py-1 text-xs font-semibold ${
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

              <div className="h-[3px] w-full bg-[var(--track)]">
                <div className="h-full bg-[rgb(var(--acc))] transition-all duration-150" style={{ width: `${progressPct}%` }} />
              </div>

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

              <div className="p-4 sm:p-5">
                <div className="h-[260px] w-full sm:h-[300px]">
                  <Fretboard
                    notes={activeNotes}
                    targetIdx={Math.min(cursorIdx, Math.max(0, activeNotes.length - 1))}
                    doneCount={cursorIdx}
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

                <div className="mt-3 border-t border-[var(--border)] pt-3">
                  {uniqueBars.length > 1 && (
                    <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-[var(--faint)]">单弦循环：</span>
                      <button
                        type="button"
                        onClick={() => {
                          setLoopBarIdx(null)
                          resetSession()
                        }}
                        className={`rounded-md border px-2 py-0.5 transition-colors ${
                          loopBarIdx === null
                            ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                            : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                        }`}
                      >
                        全部
                      </button>
                      {uniqueBars.map((b) => (
                        <button
                          key={b.barIdx}
                          type="button"
                          onClick={() => {
                            setLoopBarIdx(b.barIdx)
                            setAutoLoop(true)
                            resetSession()
                          }}
                          className={`rounded-md border px-2 py-0.5 transition-colors ${
                            loopBarIdx === b.barIdx
                              ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                              : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                          }`}
                        >
                          {fullNeck
                            ? `${6 - b.stringIdx}弦 ${b.minFret}–${b.maxFret}`
                            : `${6 - b.stringIdx}弦 · #${b.barIdx + 1}`}
                        </button>
                      ))}
                    </div>
                  )}
                  <TabStaff
                    notes={fullNotes}
                    activeIdx={
                      loopBarIdx === null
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
                      if (loopBarIdx === null) {
                        cursorRef.current = i
                        setCursorIdx(i)
                      }
                    }}
                  />
                </div>
              </div>
            </section>
          </div>
        ) : (
          /* Tab 2: 评估与薄弱区 */
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 pb-4">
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
                      setHistory([])
                      setLatestReport(null)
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
                    onClick={() => applyDrill(cumulativeWeak.recommendedDrill!)}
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
                config={{ pattern, startFret, bpm, fullNeck }}
                history={history}
                onRetry={() => void startSession(practiceMode)}
                onAdjustBpm={(delta) => handleBpmChange(bpm + delta)}
                onApplyDrill={(rec) => applyDrill(rec.drill)}
                onDrillString={handleDrillString}
                canReplayTake={hasLastTake}
                replayingTake={replayingTake}
                onToggleReplayTake={toggleTakeReplay}
              />
            )}

            {/* History Table */}
            {history.length > 0 && (
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 sm:p-5">
                <h2 className="mb-3 text-base font-bold">最近练习记录</h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[11px] text-[var(--faint)]">
                        <th className="py-2 pr-3 font-medium">日期</th>
                        <th className="py-2 pr-3 font-medium">指序 / 品位</th>
                        <th className="py-2 pr-3 font-medium">速度</th>
                        <th className="py-2 pr-3 font-medium">评分</th>
                        <th className="py-2 pr-3 font-medium">打品 / 串弦 / 闷音</th>
                        <th className="py-2 font-medium">干净率</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]/70">
                      {[...history].reverse().slice(0, 20).map((r) => {
                        const pLabel = SPIDER_PATTERNS.find((p) => p.id === r.pattern)?.shortLabel ?? r.pattern
                        return (
                          <tr key={r.id} className="hover:bg-[var(--sunken)]/40">
                            <td className="py-2 pr-3 tabular-nums text-[var(--faint)]">{r.dateKey}</td>
                            <td className="py-2 pr-3 font-medium">
                              {pLabel} · {r.fullNeck ? '全品 1–12' : `${r.startFret}品`}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">{r.bpm} BPM</td>
                            <td className="py-2 pr-3 font-bold tabular-nums">
                              {r.grade} · {r.score}分
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {r.buzzCount} / {r.bleedCount} / {r.mutedCount}
                            </td>
                            <td className="py-2 tabular-nums">
                              <span className={r.cleanNoteRate >= 0.85 ? 'font-semibold text-emerald-500' : 'font-semibold text-amber-500'}>
                                {Math.round(r.cleanNoteRate * 100)}%
                              </span>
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
        )}
      </main>

      {/* 3. Bottom Fixed Transport Dock */}
      <footer className="shrink-0 border-t border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2.5 backdrop-blur lg:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5">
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

      {/* 5. Post-Run Report Modal */}
      {modalOpen && latestReport && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={() => setModalOpen(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div className="relative z-10 max-h-[90vh] w-full max-w-4xl overflow-y-auto p-1">
            <SpiderReportPanel
              report={latestReport}
              config={{ pattern, startFret, bpm, fullNeck }}
              history={history}
              onRetry={() => void startSession(practiceMode)}
              onAdjustBpm={(delta) => handleBpmChange(bpm + delta)}
              onApplyDrill={(rec) => applyDrill(rec.drill)}
              onDrillString={handleDrillString}
              onClose={() => setModalOpen(false)}
              canReplayTake={hasLastTake}
              replayingTake={replayingTake}
              onToggleReplayTake={toggleTakeReplay}
            />
          </div>
        </div>
      )}
    </div>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Menu,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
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
import { chooseDetectedPosition, pitchClass, pitchClassesFromSpectrum } from '@/audio/noteTracking'
import { evaluateChordSpectrum } from '@/audio/polyDetector'
import { playNotes, stopNotes } from '@/audio/playback'
import {
  RealtimeGuitarTracker,
  type LivePitchSnapshot,
  type TrackedNoteFinalize,
  type TrackedNoteOnset,
} from '@/audio/realtimeTracker'
import { midiToFrequency } from '@/audio/synth'
import AudioControlBar from '@/beginner/AudioControlBar'
import AiCoachDrawer from '@/beginner/AiCoachDrawer'
import ChordDiagram, { type StringCheckState } from '@/beginner/ChordDiagram'
import CourseDrawer from '@/beginner/CourseDrawer'
import EvalReportPanel from '@/beginner/EvalReportPanel'
import Fretboard, { type DetectedMarker, type LabelMode } from '@/beginner/Fretboard'
import {
  HandGuideStrip,
  type LeftFingerContact,
  type RightHandMode,
} from '@/beginner/HandDiagrams'
import LessonGuidePanel from '@/beginner/LessonGuidePanel'
import {
  computeLiveHandCue,
  diagnoseFinalizeNoise,
  diagnoseNoteAttempt,
} from '@/beginner/liveCoaching'
import RunSummaryCard from '@/beginner/RunSummaryCard'
import TabStaff from '@/beginner/TabStaff'
import {
  evaluateExercise,
  evaluateSimpleRun,
  evaluateStrumRun,
  type EvalReport,
  type RecordedAttempt,
  type SimpleRunSummary,
  type StrumAttemptRecord,
} from '@/beginner/evaluation'
import {
  F532132_PRESETS,
  LESSONS,
  OPEN_CHORDS,
  OPEN_MIDI,
  PATTERN_STARTS,
  SCALES,
  beatOf,
  build532132Notes,
  build53231323Notes,
  buildChordCheckNotes,
  buildStrumEvents,
  buildTravisNotes,
  generateScaleNotes,
  getNextRecommendedLesson,
  leftFingerFor,
  midiToNoteName,
  midiToPcName,
  type F532132PresetId,
  type Lesson,
  type PracticeMode,
  type PracticeNote,
  type ScaleId,
  type StrumBeat,
  type TravisStepId,
} from '@/beginner/lessons'
import {
  appendEvalHistory,
  clearDefaultInputDevice,
  loadAudioPrefs,
  loadBpmMap,
  loadCompleted,
  loadEvalHistory,
  loadLastLessonId,
  loadSwitchBest,
  saveAudioPref,
  saveDefaultInputDevice,
  saveBpmMap,
  saveCompleted,
  saveLastLessonId,
  saveSwitchBest,
  type EvalHistoryItem,
} from '@/beginner/storage'
import type { PickupCalibrationProfile } from '@/audio/pickupCalibration'
import { loadCachedPickupProfile, loadPickupProfile } from '@/db/pickupProfileDb'

const PASS_CENTS = 35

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
  detail?: string
}

export default function BeginnerPage({
  onOpenSettings,
  onOpenSpider,
}: {
  onOpenSettings?: () => void
  onOpenSpider?: () => void
}) {
  const initialPrefs = useMemo(() => loadAudioPrefs(), [])
  const [completedLessons, setCompletedLessons] = useState<string[]>(loadCompleted)
  const [selectedLessonId, setSelectedLessonId] = useState<string>(() => {
    const saved = loadLastLessonId()
    if (saved && LESSONS.some((l) => l.id === saved)) return saved
    return getNextRecommendedLesson(loadCompleted()).id
  })
  const initialLesson = useMemo(
    () => LESSONS.find((l) => l.id === selectedLessonId) ?? LESSONS[0],
    [selectedLessonId],
  )
  const [bpmByLesson, setBpmByLesson] = useState<Record<string, number>>(loadBpmMap)
  const [bpm, setBpm] = useState<number>(() => loadBpmMap()[selectedLessonId] ?? initialLesson.targetBpm)
  const [switchBestMap, setSwitchBestMap] = useState<Record<string, number>>(loadSwitchBest)

  // Drawer & guide UI states
  const [courseDrawerOpen, setCourseDrawerOpen] = useState<boolean>(false)
  const [aiDrawerOpen, setAiDrawerOpen] = useState<boolean>(false)
  const [lessonQaCount, setLessonQaCount] = useState<number>(0)
  const [guideExpanded, setGuideExpanded] = useState<boolean>(true)

  // Exercise sub-configurations
  const [f532132Preset, setF532132Preset] = useState<F532132PresetId>('C-G-Am-Em')
  const [f532132RootBass, setF532132RootBass] = useState<boolean>(true)
  const [travisStep, setTravisStep] = useState<TravisStepId>('step1')
  const [scaleId, setScaleId] = useState<ScaleId>('pent')
  const [patternIdx, setPatternIdx] = useState<number>(0)

  // Display & practice state
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('follow')
  const [labelMode, setLabelMode] = useState<LabelMode>('note')
  const [showRightFinger, setShowRightFinger] = useState<boolean>(true)
  const [showLeftFinger, setShowLeftFinger] = useState<boolean>(true)
  const [metronomeOn, setMetronomeOn] = useState<boolean>(true)
  const [loopBarIdx, setLoopBarIdx] = useState<number | null>(null)
  const [autoLoop, setAutoLoop] = useState<boolean>(false)
  const [loopPassCount, setLoopPassCount] = useState<number>(0)

  const [sessionActive, setSessionActive] = useState<boolean>(false)
  const [countInLeft, setCountInLeft] = useState<number>(0)
  const [cursorIdx, setCursorIdx] = useState<number>(0)
  const [playheadBeat, setPlayheadBeat] = useState<number | null>(null)
  const [errorIdxs, setErrorIdxs] = useState<Set<number>>(new Set())
  const [buzzIdxs, setBuzzIdxs] = useState<Set<number>>(new Set())
  const [demoIdxs, setDemoIdxs] = useState<number[]>([])
  const [demoPlaying, setDemoPlaying] = useState<boolean>(false)
  const [feedback, setFeedback] = useState<InlineFeedback | null>(null)
  const [report, setReport] = useState<EvalReport | null>(null)
  const [simpleSummary, setSimpleSummary] = useState<SimpleRunSummary | null>(null)
  const [evalHistory, setEvalHistory] = useState<EvalHistoryItem[]>(loadEvalHistory)

  // Chord-check & chord-switch states
  const [chordCheckStates, setChordCheckStates] = useState<Record<string, Partial<Record<number, StringCheckState>>>>({})
  const [switchTargetIdx, setSwitchTargetIdx] = useState<0 | 1>(0)
  const [switchCount, setSwitchCount] = useState<number>(0)
  const [switchChallengeSecLeft, setSwitchChallengeSecLeft] = useState<number | null>(null)

  // Audio device & calibration state
  const [audioDevices, setAudioDevices] = useState<AudioInputDevice[]>([])
  const [outputDevices, setOutputDevices] = useState<AudioOutputDevice[]>([])
  const [deviceId, setDeviceId] = useState<string>(
    initialPrefs.defaultDeviceId || initialPrefs.deviceId,
  )
  const [defaultDeviceId, setDefaultDeviceId] = useState<string>(initialPrefs.defaultDeviceId)
  const [defaultDeviceLabel, setDefaultDeviceLabel] = useState<string>(
    initialPrefs.defaultDeviceLabel,
  )
  const [outputDeviceId, setOutputDeviceId] = useState<string>(initialPrefs.outputDeviceId)
  const supportsOutputSelect = useMemo(() => supportsOutputDeviceSelection(), [])
  const [channelMode, setChannelMode] = useState<InputChannelMode>(initialPrefs.channelMode)
  const [channelCount, setChannelCount] = useState<number>(2)
  const [gain, setGain] = useState<number>(initialPrefs.gain)
  const [noiseFloor, setNoiseFloor] = useState<number>(initialPrefs.noiseFloor)
  const [latencyOffsetMs, setLatencyOffsetMs] = useState<number>(initialPrefs.latencyOffsetMs)
  const [monitorEnabled, setMonitorEnabled] = useState<boolean>(initialPrefs.monitorEnabled)
  const [monitorVolume, setMonitorVolume] = useState<number>(initialPrefs.monitorVolume)
  const [monitorTone, setMonitorTone] = useState<MonitorToneMode>(initialPrefs.monitorTone)
  const [hasLastTake, setHasLastTake] = useState<boolean>(false)
  const [replayingTake, setReplayingTake] = useState<boolean>(false)
  const [liveRunning, setLiveRunning] = useState<boolean>(false)
  const [listenStarting, setListenStarting] = useState<boolean>(false)
  const [ctxSuspended, setCtxSuspended] = useState<boolean>(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null)
  const [levelRms, setLevelRms] = useState<number>(0)
  const [livePitch, setLivePitch] = useState<LivePitchSnapshot | null>(null)
  const [liveChordPcs, setLiveChordPcs] = useState<number[]>([])
  const [calibrating, setCalibrating] = useState<boolean>(false)
  const [latencyCalibHits, setLatencyCalibHits] = useState<number | null>(null)
  const [pickupProfile, setPickupProfile] = useState<PickupCalibrationProfile | null>(
    () => loadCachedPickupProfile(),
  )

  const lessonIdx = LESSONS.findIndex((l) => l.id === selectedLessonId)
  const lesson = lessonIdx >= 0 ? LESSONS[lessonIdx] : LESSONS[0]
  const scale = SCALES.find((s) => s.id === scaleId) ?? SCALES[0]

  const fullNotes = useMemo<PracticeNote[]>(() => {
    if (lesson.evalKind === 'f532132') {
      return build532132Notes(f532132Preset, f532132RootBass)
    }
    if (lesson.arp53231323) {
      return build53231323Notes(f532132Preset, f532132RootBass)
    }
    if (lesson.travisStage) {
      return buildTravisNotes(travisStep)
    }
    if (lesson.kind === 'chord_check') {
      return buildChordCheckNotes(lesson.chordNames ?? [])
    }
    if (lesson.scale) {
      return generateScaleNotes(scale.pcs, PATTERN_STARTS[patternIdx])
    }
    return lesson.notes ?? []
  }, [
    lesson,
    f532132Preset,
    f532132RootBass,
    travisStep,
    scale,
    patternIdx,
  ])

  const fullStrumEvents = useMemo<StrumBeat[]>(() => {
    if (lesson.kind !== 'strum' || !lesson.progression || !lesson.strumPattern) return []
    return buildStrumEvents(lesson.progression, lesson.strumPattern, lesson.beatsPerBar)
  }, [lesson])

  const activeNotes = useMemo<PracticeNote[]>(() => {
    if (loopBarIdx === null) return fullNotes
    const slice = fullNotes.filter((n, i) => (n.barIdx ?? Math.floor(i / 4)) === loopBarIdx)
    if (slice.length === 0) return fullNotes
    const baseBeat = beatOf(slice[0], 0)
    return slice.map((n, i) => ({ ...n, beat: beatOf(n, i) - baseBeat }))
  }, [fullNotes, loopBarIdx])

  const activeStrumEvents = useMemo<StrumBeat[]>(() => {
    if (loopBarIdx === null) return fullStrumEvents
    const slice = fullStrumEvents.filter((e) => e.barIdx === loopBarIdx)
    if (slice.length === 0) return fullStrumEvents
    const baseBeat = slice[0].beat
    return slice.map((e) => ({ ...e, beat: e.beat - baseBeat }))
  }, [fullStrumEvents, loopBarIdx])

  const evalHistoryKey = useMemo(() => {
    if (lesson.evalKind === 'f532132') return `f532132:${f532132Preset}`
    return lesson.id
  }, [lesson, f532132Preset])

  const filteredHistory = useMemo(
    () => evalHistory.filter((h) => h.key === evalHistoryKey),
    [evalHistory, evalHistoryKey],
  )

  // Live refs
  const aliveRef = useRef(true)
  const handleRef = useRef<GuitarInputHandle | null>(null)
  const unsubscribeFramesRef = useRef<(() => void) | null>(null)
  const trackerRef = useRef<RealtimeGuitarTracker | null>(null)
  const pickupProfileRef = useRef<PickupCalibrationProfile | null>(pickupProfile)
  const listenStartingRef = useRef(false)
  const listenGenRef = useRef(0)
  const wakeRef = useRef<(() => void) | null>(null)
  const freqBufRef = useRef<Float32Array<ArrayBuffer> | null>(null)

  const notesRef = useRef(activeNotes)
  const strumEventsRef = useRef(activeStrumEvents)
  const lessonRef = useRef(lesson)
  const modeRef = useRef(practiceMode)
  const bpmRef = useRef(bpm)
  const metronomeRef = useRef(metronomeOn)
  const autoLoopRef = useRef(autoLoop)
  const loopBarIdxRef = useRef(loopBarIdx)
  const loopPassCountRef = useRef(loopPassCount)
  const latencyMsRef = useRef(latencyOffsetMs)
  const monitorEnabledRef = useRef(monitorEnabled)
  const sessionActiveRef = useRef(sessionActive)
  const cursorRef = useRef(0)
  const attemptsRef = useRef<Map<number, RecordedAttempt>>(new Map())
  const strumAttemptsRef = useRef<StrumAttemptRecord[]>([])
  const noteIdToIdxRef = useRef<Map<number, number>>(new Map())
  const errorIdxsRef = useRef<Set<number>>(new Set())
  const buzzIdxsRef = useRef<Set<number>>(new Set())
  const gridStartSecRef = useRef<number | null>(null)
  const sessionStartSecRef = useRef<number>(0)
  const finishTimerRef = useRef<number | null>(null)
  const playheadRafRef = useRef<number>(0)
  const countInTimersRef = useRef<number[]>([])
  const clickNodesRef = useRef<Set<{ osc: OscillatorNode; gain: GainNode }>>(new Set())
  const sessionGenRef = useRef(0)
  const demoTimersRef = useRef<number[]>([])
  const demoGenRef = useRef(0)
  const lastUiPushRef = useRef(0)
  const calibratePeakRef = useRef(0)
  const calibratingRef = useRef(false)
  const evalHistoryKeyRef = useRef(evalHistoryKey)

  const calibActiveRef = useRef(false)
  const calibClickTimesRef = useRef<number[]>([])
  const calibOffsetsRef = useRef<number[]>([])
  const calibTimersRef = useRef<number[]>([])

  const switchTargetIdxRef = useRef<0 | 1>(0)
  const switchCountRef = useRef(0)
  const switchChallengeActiveRef = useRef(false)
  const switchTimerRef = useRef<number | null>(null)

  // Last-take recording & replay refs
  const takeChunksRef = useRef<Float32Array[]>([])
  const takeSampleCountRef = useRef(0)
  const takeSampleRateRef = useRef(48000)
  const lastTakeRef = useRef<{ samples: Float32Array; sampleRate: number } | null>(null)
  const replaySourceRef = useRef<AudioBufferSourceNode | null>(null)
  const replayCtxRef = useRef<AudioContext | null>(null)

  useEffect(() => { notesRef.current = activeNotes }, [activeNotes])
  useEffect(() => { strumEventsRef.current = activeStrumEvents }, [activeStrumEvents])
  useEffect(() => { lessonRef.current = lesson }, [lesson])
  useEffect(() => { modeRef.current = practiceMode }, [practiceMode])
  useEffect(() => { bpmRef.current = bpm }, [bpm])
  useEffect(() => { metronomeRef.current = metronomeOn }, [metronomeOn])
  useEffect(() => { autoLoopRef.current = autoLoop }, [autoLoop])
  useEffect(() => { loopBarIdxRef.current = loopBarIdx }, [loopBarIdx])
  useEffect(() => { loopPassCountRef.current = loopPassCount }, [loopPassCount])
  useEffect(() => { latencyMsRef.current = latencyOffsetMs }, [latencyOffsetMs])
  useEffect(() => { monitorEnabledRef.current = monitorEnabled }, [monitorEnabled])
  useEffect(() => { sessionActiveRef.current = sessionActive }, [sessionActive])
  useEffect(() => { evalHistoryKeyRef.current = evalHistoryKey }, [evalHistoryKey])

  useEffect(() => {
    const tracker = trackerRef.current
    if (!tracker) return
    tracker.setPolyphonicMode(lesson.kind === 'arpeggio' || lesson.kind === 'chord_check')
    tracker.setStrumMode(lesson.kind === 'strum' || lesson.kind === 'chord_switch')
    const cur = activeNotes[cursorIdx]
    tracker.setExpectedMidi(
      cur && lesson.kind !== 'strum' && lesson.kind !== 'chord_switch' ? cur.midi : null,
    )
  }, [activeNotes, cursorIdx, lesson.kind])

  useEffect(() => {
    let cancelled = false
    void loadPickupProfile().then((p) => {
      if (!cancelled && p) setPickupProfile(p)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    pickupProfileRef.current = pickupProfile
    trackerRef.current?.setCalibrationProfile(pickupProfile)
  }, [pickupProfile])

  useEffect(() => { saveCompleted(completedLessons) }, [completedLessons])
  useEffect(() => { saveBpmMap(bpmByLesson) }, [bpmByLesson])
  useEffect(() => { saveSwitchBest(switchBestMap) }, [switchBestMap])
  useEffect(() => { saveLastLessonId(selectedLessonId) }, [selectedLessonId])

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
    if (switchTimerRef.current !== null) {
      window.clearInterval(switchTimerRef.current)
      switchTimerRef.current = null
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
        // ignore already stopped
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

  const startSessionRef = useRef<(modeOverride?: PracticeMode) => Promise<void>>(async () => {})

  const finalizeSession = useCallback(() => {
    clearTimers()
    commitLastTake()
    const nowCtx = handleRef.current?.context.currentTime ?? 0
    trackerRef.current?.flush(nowCtx)
    sessionActiveRef.current = false
    setSessionActive(false)
    setCountInLeft(0)
    setPlayheadBeat(null)

    const curLesson = lessonRef.current
    const curNotes = notesRef.current
    const curStrums = strumEventsRef.current
    const attempts = attemptsRef.current
    const curBpm = bpmRef.current
    const mode = modeRef.current === 'speed' ? 'speed' : 'follow'
    const isLooping = autoLoopRef.current

    if (curLesson.kind === 'strum') {
      const sum = evaluateStrumRun(curStrums.length, strumAttemptsRef.current)
      if (sum.passed && loopBarIdxRef.current === null) {
        setCompletedLessons((prev) => (prev.includes(curLesson.id) ? prev : [...prev, curLesson.id]))
        setBpmByLesson((prev) => ({ ...prev, [curLesson.id]: Math.max(prev[curLesson.id] ?? 0, curBpm) }))
      }
      if (isLooping) {
        const nextPass = loopPassCountRef.current + 1
        setLoopPassCount(nextPass)
        setFeedback({ kind: sum.passed ? 'ok' : 'info', text: `🔁 第 ${nextPass} 遍完成（${sum.accuracy.label}），继续循环…` })
      } else {
        setSimpleSummary(sum)
        setFeedback({ kind: sum.passed ? 'ok' : 'info', text: sum.headline })
      }
    } else if (curLesson.evalKind && loopBarIdxRef.current === null) {
      const res = evaluateExercise(curLesson.evalKind, curNotes, attempts, {
        bpm: curBpm,
        mode,
        gridStartSec: gridStartSecRef.current,
      })
      setEvalHistory(
        appendEvalHistory({
          key: evalHistoryKeyRef.current,
          kind: curLesson.evalKind,
          score: res.overallScore,
          grade: res.grade,
          bpm: curBpm,
          actualBpm: res.actualBpm,
          evaluatedAt: res.evaluatedAt,
        }),
      )
      if (res.overallScore >= 75) {
        setCompletedLessons((prev) => (prev.includes(curLesson.id) ? prev : [...prev, curLesson.id]))
      }
      setBpmByLesson((prev) => ({ ...prev, [curLesson.id]: Math.max(prev[curLesson.id] ?? 0, curBpm) }))
      if (isLooping) {
        const nextPass = loopPassCountRef.current + 1
        setLoopPassCount(nextPass)
        setFeedback({ kind: res.overallScore >= 70 ? 'ok' : 'info', text: `🔁 第 ${nextPass} 遍完成（${res.grade}级 ${res.overallScore}分），继续循环…` })
      } else {
        setReport(res)
        setFeedback({
          kind: res.overallScore >= 70 ? 'ok' : 'info',
          text: `评估完成：${res.grade} 级 · ${res.overallScore} 分（${res.correctNotes}/${res.totalNotes} 命中）`,
        })
      }
    } else {
      const sum = evaluateSimpleRun(curNotes, attempts, {
        bpm: curBpm,
        mode,
        gridStartSec: gridStartSecRef.current,
      })
      if (sum.passed && loopBarIdxRef.current === null) {
        setCompletedLessons((prev) => (prev.includes(curLesson.id) ? prev : [...prev, curLesson.id]))
        setBpmByLesson((prev) => ({ ...prev, [curLesson.id]: Math.max(prev[curLesson.id] ?? 0, curBpm) }))
      }
      if (isLooping) {
        const nextPass = loopPassCountRef.current + 1
        setLoopPassCount(nextPass)
        setFeedback({ kind: sum.passed ? 'ok' : 'info', text: `🔁 第 ${nextPass} 遍完成（${sum.accuracy.label}），继续循环…` })
      } else {
        setSimpleSummary(sum)
        setFeedback({ kind: sum.passed ? 'ok' : 'info', text: sum.headline })
      }
    }

    if (isLooping) {
      window.setTimeout(() => {
        if (aliveRef.current && autoLoopRef.current) {
          void startSessionRef.current(mode)
        }
      }, mode === 'speed' ? 450 : 350)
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

      if (!sessionActiveRef.current) {
        // 待机试音反馈：点开始前拨响也有动作级提示（绝不推进光标/不写入 attempts）。
        const sbLesson = lessonRef.current
        if (sbLesson.kind === 'chord_switch' || sbLesson.kind === 'strum') {
          if (ev.postSamples && ev.sampleRate) {
            let sbChordName: string | undefined
            if (sbLesson.kind === 'chord_switch' && sbLesson.switchPair) {
              sbChordName = sbLesson.switchPair[switchTargetIdxRef.current]
            } else if (sbLesson.kind === 'strum') {
              const sbStrums = strumEventsRef.current
              sbChordName =
                sbStrums[Math.min(cursorRef.current, Math.max(0, sbStrums.length - 1))]?.chordName
            }
            const sbChord = OPEN_CHORDS.find((c) => c.name === sbChordName)
            if (sbChord) {
              const sbVerdict = evaluateChordSpectrum(ev.postSamples, ev.sampleRate, sbChord, OPEN_MIDI)
              if (sbVerdict.passed) {
                setFeedback({
                  kind: 'ok',
                  text: '待机试扫：✓ 清晰！按 Space 开始',
                  detail: '手型到位！按 Space 或点「跟弹学懂」正式开始',
                })
              } else {
                setFeedback({
                  kind: 'warn',
                  text: `待机试扫 ${sbChord.name}：还没扫干净`,
                  detail: sbVerdict.message,
                })
              }
            }
          }
          return
        }
        const sbNotes = notesRef.current
        if (sbNotes.length > 0) {
          const sbIdx = Math.min(cursorRef.current, sbNotes.length - 1)
          const expSb = sbNotes[sbIdx]
          const diagSb = diagnoseNoteAttempt(
            {
              stringIdx: expSb.stringIdx,
              fret: expSb.fret,
              midi: expSb.midi,
              leftFinger: leftFingerFor(expSb, sbNotes),
              finger: expSb.finger,
            },
            { midi: ev.midi, cents: ev.cents, clarity: ev.clarity, passCents: PASS_CENTS },
            { standby: true },
          )
          setFeedback({
            kind: diagSb.kind,
            text: diagSb.headline,
            detail: diagSb.actionTip || undefined,
          })
        }
        return
      }
      if (ev.onsetTimeSec < sessionStartSecRef.current) return
      const curLesson = lessonRef.current

      if (curLesson.kind === 'chord_switch' && curLesson.switchPair) {
        if (!ev.postSamples || !ev.sampleRate) return
        const pair = curLesson.switchPair
        const targetIdx = switchTargetIdxRef.current
        const targetChord = OPEN_CHORDS.find((c) => c.name === pair[targetIdx])
        const otherChord = OPEN_CHORDS.find((c) => c.name === pair[targetIdx === 0 ? 1 : 0])
        if (!targetChord) return

        const verdict = evaluateChordSpectrum(ev.postSamples, ev.sampleRate, targetChord, OPEN_MIDI, {
          compareChord: otherChord ?? null,
        })
        if (verdict.passed) {
          const nextCount = switchCountRef.current + 1
          switchCountRef.current = nextCount
          setSwitchCount(nextCount)
          const nextTarget: 0 | 1 = targetIdx === 0 ? 1 : 0
          switchTargetIdxRef.current = nextTarget
          setSwitchTargetIdx(nextTarget)
          setFeedback({
            kind: 'ok',
            text: `${verdict.message} · 请切到 ${pair[nextTarget]}`,
          })
        } else {
          setFeedback({ kind: 'bad', text: verdict.message })
        }
        return
      }

      if (curLesson.kind === 'strum') {
        const curStrums = strumEventsRef.current
        if (curStrums.length === 0 || !ev.postSamples || !ev.sampleRate) return
        const effectiveOnsetSec = ev.onsetTimeSec - latencyMsRef.current / 1000
        const curMode = modeRef.current
        let targetIdx = cursorRef.current

        if (curMode === 'speed' && gridStartSecRef.current !== null) {
          const secPerBeat = 60 / Math.max(30, bpmRef.current)
          if (effectiveOnsetSec < gridStartSecRef.current - 0.35 * secPerBeat) return
          let bestIdx = -1
          let bestDist = Infinity
          const usedSet = new Set(strumAttemptsRef.current.map((r) => r.idx))
          for (let i = 0; i < curStrums.length; i++) {
            if (usedSet.has(i)) continue
            const slotSec = gridStartSecRef.current + curStrums[i].beat * secPerBeat
            const dist = Math.abs(effectiveOnsetSec - slotSec)
            const tol = Math.max(0.24, secPerBeat * 0.45)
            if (dist <= tol && dist < bestDist) {
              bestDist = dist
              bestIdx = i
            }
          }
          if (bestIdx === -1) return
          targetIdx = bestIdx
        } else if (targetIdx >= curStrums.length) {
          return
        }

        const expStrum = curStrums[targetIdx]
        const targetChord = OPEN_CHORDS.find((c) => c.name === expStrum.chordName)
        if (!targetChord) return
        const verdict = evaluateChordSpectrum(ev.postSamples, ev.sampleRate, targetChord, OPEN_MIDI)
        const secPerBeat = 60 / Math.max(30, bpmRef.current)
        const timingOffsetMs =
          curMode === 'speed' && gridStartSecRef.current !== null
            ? Math.round((effectiveOnsetSec - (gridStartSecRef.current + expStrum.beat * secPerBeat)) * 1000)
            : null

        strumAttemptsRef.current.push({
          idx: targetIdx,
          barIdx: expStrum.barIdx,
          chordName: expStrum.chordName,
          onsetTimeSec: effectiveOnsetSec,
          timingOffsetMs,
          passed: verdict.passed,
          coverage: verdict.coverage,
          mutedBassHit: verdict.mutedBassHit,
          message: verdict.message,
        })

        if (curMode === 'speed') {
          if (!verdict.passed) {
            errorIdxsRef.current.add(targetIdx)
            setErrorIdxs(new Set(errorIdxsRef.current))
          }
          const next = Math.min(curStrums.length - 1, targetIdx + 1)
          cursorRef.current = next
          setCursorIdx(next)
          setFeedback({ kind: verdict.passed ? 'ok' : 'bad', text: verdict.message })
        } else if (verdict.passed) {
          errorIdxsRef.current.delete(targetIdx)
          setErrorIdxs(new Set(errorIdxsRef.current))
          setFeedback({ kind: 'ok', text: verdict.message })
          const next = targetIdx + 1
          cursorRef.current = next
          setCursorIdx(next)
          if (next >= curStrums.length) {
            window.setTimeout(() => {
              if (sessionActiveRef.current) finalizeSession()
            }, 220)
          }
        } else {
          errorIdxsRef.current.add(targetIdx)
          setErrorIdxs(new Set(errorIdxsRef.current))
          setFeedback({ kind: 'bad', text: verdict.message })
        }
        return
      }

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
        Math.abs(ev.cents ?? 999) <= PASS_CENTS &&
        (curLesson.kind !== 'chord_check' || ev.clarity >= 0.72)

      const diag = diagnoseNoteAttempt(
        {
          stringIdx: exp.stringIdx,
          fret: exp.fret,
          midi: exp.midi,
          leftFinger: leftFingerFor(exp, curNotes),
          finger: exp.finger,
        },
        { midi: ev.midi, cents: ev.cents, clarity: ev.clarity, passCents: PASS_CENTS },
      )

      const attempt: RecordedAttempt = {
        noteIdx: targetIdx,
        onsetTimeSec: effectiveOnsetSec,
        detectedMidi: ev.midi,
        cents: ev.cents,
        clarity: ev.clarity,
        peakDb: ev.peakDb,
        sustainMs: 0,
        buzzRatio: 0,
        pitchOk,
        octaveFolded: ev.octaveFolded,
      }

      if (curLesson.evalKind) {
        if (!attemptsRef.current.has(targetIdx)) {
          attemptsRef.current.set(targetIdx, attempt)
        }
      } else {
        attemptsRef.current.set(targetIdx, attempt)
      }
      noteIdToIdxRef.current.set(ev.id, targetIdx)

      if (curLesson.kind === 'chord_check' && exp.chordName) {
        const cName = exp.chordName
        const state: StringCheckState = pitchOk
          ? 'ok'
          : ev.midi === null || ev.clarity < 0.72
            ? 'muted'
            : 'wrong'
        setChordCheckStates((prev) => ({
          ...prev,
          [cName]: { ...(prev[cName] ?? {}), [exp.stringIdx]: state },
        }))
      }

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
          kind: diag.kind,
          text: diag.headline,
          detail: diag.actionTip || undefined,
        })
        return
      }

      if (pitchOk) {
        errorIdxsRef.current.delete(targetIdx)
        setErrorIdxs(new Set(errorIdxsRef.current))
        const next = targetIdx + 1
        setFeedback({
          kind: diag.kind,
          text: diag.headline,
          detail: diag.actionTip || undefined,
        })
        if (next >= curNotes.length) {
          cursorRef.current = curNotes.length
          setCursorIdx(curNotes.length)
          window.setTimeout(() => {
            if (sessionActiveRef.current) finalizeSession()
          }, 240)
        } else {
          cursorRef.current = next
          setCursorIdx(next)
          trackerRef.current?.setExpectedMidi(curNotes[next].midi)
        }
      } else {
        errorIdxsRef.current.add(targetIdx)
        setErrorIdxs(new Set(errorIdxsRef.current))
        setFeedback({
          kind: diag.kind,
          text: diag.headline,
          detail: diag.actionTip || undefined,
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
      if (ev.steadyCents !== null && ev.steadyCents !== undefined && existing.pitchOk) {
        existing.cents = ev.steadyCents
      }
    }
    const finNote = notesRef.current[idx]
    if (finNote) {
      const noise = diagnoseFinalizeNoise(
        { stringIdx: finNote.stringIdx, fret: finNote.fret },
        {
          buzzRatio: ev.buzzRatio,
          bleedRatio: ev.bleedRatio,
          bleedMidi: ev.bleedMidi,
          minBodyClarity: ev.minBodyClarity,
          clarity: ev.avgClarity,
        },
      )
      if (noise && sessionActiveRef.current && existing?.pitchOk) {
        if (!buzzIdxsRef.current.has(idx)) {
          buzzIdxsRef.current.add(idx)
          setBuzzIdxs(new Set(buzzIdxsRef.current))
        }
        setFeedback({ kind: 'warn', text: noise.headline, detail: noise.actionTip })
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
    setLiveChordPcs([])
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

      const curLesson = lessonRef.current
      const tracker = new RealtimeGuitarTracker({
        noiseFloor,
        minClarity: 0.78,
        polyphonicMode: curLesson.kind === 'arpeggio' || curLesson.kind === 'chord_check',
        strumMode: curLesson.kind === 'strum' || curLesson.kind === 'chord_switch',
        calibrationProfile: pickupProfileRef.current,
        onOnset: handleNoteOnset,
        onFinalize: handleNoteFinalize,
      })
      const curNote = notesRef.current[cursorRef.current]
      tracker.setExpectedMidi(
        curNote && curLesson.kind !== 'strum' && curLesson.kind !== 'chord_switch' ? curNote.midi : null,
      )
      trackerRef.current = tracker

      freqBufRef.current = new Float32Array(new ArrayBuffer(handle.analyser.frequencyBinCount * 4))

      unsubscribeFramesRef.current = handle.subscribeFrames((pkt) => {
        if (calibratingRef.current && pkt.peak > calibratePeakRef.current) {
          calibratePeakRef.current = pkt.peak
        }

        tracker.processBlock(pkt.samples, pkt.sampleRate, pkt.audioTimeSec)

        if (sessionActiveRef.current && takeSampleCountRef.current < pkt.sampleRate * 60) {
          takeChunksRef.current.push(pkt.samples.slice())
          takeSampleCountRef.current += pkt.samples.length
          takeSampleRateRef.current = pkt.sampleRate
        }

        const now = performance.now()
        if (now - lastUiPushRef.current < 50) return
        lastUiPushRef.current = now

        const rms = tracker.getCurrentRms()
        setLevelRms(rms)
        setLivePitch(tracker.getLivePitch())
        setCtxSuspended(handle.context.state === 'suspended')

        if (
          (lessonRef.current.kind === 'strum' || lessonRef.current.kind === 'chord_switch') &&
          freqBufRef.current &&
          rms >= tracker.getNoiseFloor()
        ) {
          handle.analyser.getFloatFrequencyData(freqBufRef.current)
          setLiveChordPcs(
            pitchClassesFromSpectrum(
              freqBufRef.current,
              handle.sampleRate / handle.analyser.fftSize,
              0.28,
            ),
          )
        } else {
          setLiveChordPcs((prev) => (prev.length > 0 ? [] : prev))
        }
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
    if (next) {
      setFeedback({
        kind: 'info',
        text: '实时返听已开启（若无声请点右上角「校准」选输出耳机或点测试输出声音）',
      })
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
    sessionGenRef.current++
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
    strumAttemptsRef.current = []
    noteIdToIdxRef.current.clear()
    errorIdxsRef.current.clear()
    setErrorIdxs(new Set())
    buzzIdxsRef.current.clear()
    setBuzzIdxs(new Set())
    gridStartSecRef.current = null
    sessionStartSecRef.current = 0
    setFeedback(null)
    setReport(null)
    setSimpleSummary(null)
    setLoopPassCount(0)
    setChordCheckStates({})
    switchChallengeActiveRef.current = false
    setSwitchChallengeSecLeft(null)
    switchCountRef.current = 0
    setSwitchCount(0)
    switchTargetIdxRef.current = 0
    setSwitchTargetIdx(0)
    trackerRef.current?.reset()
    const first = notesRef.current[0]
    trackerRef.current?.setExpectedMidi(
      first && lessonRef.current.kind !== 'strum' && lessonRef.current.kind !== 'chord_switch'
        ? first.midi
        : null,
    )
  }, [clearTimers, commitLastTake, stopDemo, stopTakeReplay])

  const startSession = useCallback(
    async (modeOverride?: PracticeMode) => {
      const mode = modeOverride ?? modeRef.current
      setPracticeMode(mode)
      modeRef.current = mode
      if (typeof window !== 'undefined' && window.innerWidth < 1024) setGuideExpanded(false)
      resetSession()
      const gen = sessionGenRef.current
      takeChunksRef.current = []
      takeSampleCountRef.current = 0

      if (!handleRef.current) {
        await startListen()
        if (gen !== sessionGenRef.current || !aliveRef.current) return
      }
      if (handleRef.current?.context.state === 'suspended') {
        await handleRef.current.context.resume().catch(() => undefined)
        if (gen !== sessionGenRef.current || !aliveRef.current) return
      }

      sessionStartSecRef.current = handleRef.current?.context.currentTime ?? 0
      sessionActiveRef.current = true
      setSessionActive(true)

      const curLesson = lessonRef.current

      if (mode === 'speed') {
        const curBpm = bpmRef.current
        const secPerBeat = 60 / Math.max(30, curBpm)
        const bpb = curLesson.beatsPerBar || 4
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
        const curStrums = strumEventsRef.current
        const totalBeats =
          curLesson.kind === 'strum'
            ? curStrums.length
              ? Math.max(...curStrums.map((s) => s.beat)) + 1
              : bpb
            : curNotes.length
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
        setFeedback({
          kind: 'info',
          text:
            curLesson.kind === 'chord_check'
              ? '按住和弦，从高亮弦开始一根根慢拨'
              : curLesson.kind === 'chord_switch'
                ? '按好第一个和弦并扫响它，系统自动切下一个'
                : curLesson.kind === 'strum'
                  ? '按提示方向扫响当前和弦'
                  : '准备就绪，直接拨响高亮音',
        })
      }
    },
    [finalizeSession, playClick, resetSession, startListen],
  )

  useEffect(() => {
    startSessionRef.current = startSession
  }, [startSession])

  const startSwitchChallenge = useCallback(async () => {
    await startSession('follow')
    switchChallengeActiveRef.current = true
    setSwitchChallengeSecLeft(60)
    const startAt = Date.now()
    switchTimerRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startAt) / 1000)
      const left = Math.max(0, 60 - elapsed)
      setSwitchChallengeSecLeft(left)
      if (left <= 0) {
        if (switchTimerRef.current !== null) {
          window.clearInterval(switchTimerRef.current)
          switchTimerRef.current = null
        }
        switchChallengeActiveRef.current = false
        sessionActiveRef.current = false
        setSessionActive(false)
        const count = switchCountRef.current
        const curLesson = lessonRef.current
        const target = curLesson.switchTargetPerMin ?? 25
        setSwitchBestMap((prev) => ({
          ...prev,
          [curLesson.id]: Math.max(prev[curLesson.id] ?? 0, count),
        }))
        if (count >= Math.min(target, 20)) {
          setCompletedLessons((prev) => (prev.includes(curLesson.id) ? prev : [...prev, curLesson.id]))
        }
        setFeedback({
          kind: count >= target ? 'ok' : 'info',
          text: `60 秒挑战结束：干净切换 ${count} 次（目标 ${target} 次）`,
        })
      }
    }, 250)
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
    resetSession()
    const gen = ++demoGenRef.current
    setDemoPlaying(true)
    const secPerBeat = 60 / Math.max(40, bpm)

    if (lesson.kind === 'strum' && activeStrumEvents.length > 0) {
      const events: Array<{ freq: number; atSec: number; durSec: number }> = []
      activeStrumEvents.forEach((ev, i) => {
        const chord = OPEN_CHORDS.find((c) => c.name === ev.chordName)
        if (!chord) return
        const strings = chord.frets
          .map((fret, s) => (fret === null ? null : { s, midi: OPEN_MIDI[s] + fret }))
          .filter((x): x is { s: number; midi: number } => x !== null)
        const ordered = ev.dir === 'D' ? strings : [...strings].reverse().slice(0, 4)
        ordered.forEach((item, k) => {
          events.push({
            freq: midiToFrequency(item.midi),
            atSec: ev.beat * secPerBeat + k * 0.022,
            durSec: secPerBeat * 0.75,
          })
        })
        const t = window.setTimeout(() => {
          if (demoGenRef.current === gen) {
            setDemoIdxs([i])
            setCursorIdx(i)
          }
        }, ev.beat * secPerBeat * 1000)
        demoTimersRef.current.push(t)
      })
      void playNotes(events)
      const endSec = activeStrumEvents[activeStrumEvents.length - 1].beat * secPerBeat + secPerBeat
      demoTimersRef.current.push(
        window.setTimeout(() => {
          if (demoGenRef.current === gen) {
            setDemoIdxs([])
            setDemoPlaying(false)
            setCursorIdx(0)
          }
        }, endSec * 1000),
      )
      return
    }

    const demoSource =
      lesson.kind === 'chord_switch' && lesson.switchPair
        ? buildChordCheckNotes(lesson.switchPair)
        : activeNotes
    const events = demoSource.map((note, i) => ({
      freq: midiToFrequency(note.midi),
      atSec: beatOf(note, i) * secPerBeat,
      durSec: secPerBeat * 0.85,
    }))
    void playNotes(events)
    demoSource.forEach((_, i) => {
      const t = window.setTimeout(() => {
        if (demoGenRef.current === gen) {
          setDemoIdxs([i])
          setCursorIdx(i)
        }
      }, beatOf(demoSource[i], i) * secPerBeat * 1000)
      demoTimersRef.current.push(t)
    })
    const endSec = demoSource.length
      ? beatOf(demoSource[demoSource.length - 1], demoSource.length - 1) * secPerBeat + secPerBeat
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
  }, [activeNotes, activeStrumEvents, bpm, demoPlaying, lesson.kind, lesson.switchPair, resetSession, stopDemo])

  const selectLesson = useCallback(
    (next: Lesson) => {
      setSelectedLessonId(next.id)
      setLoopBarIdx(null)
      setAutoLoop(false)
      setGuideExpanded(true)
      const targetBpm = bpmByLesson[next.id] ?? next.targetBpm
      setBpm(targetBpm)
      bpmRef.current = targetBpm
      resetSession()
    },
    [bpmByLesson, resetSession],
  )

  const goToNextLesson = useCallback(() => {
    if (lessonIdx >= 0 && lessonIdx + 1 < LESSONS.length) {
      selectLesson(LESSONS[lessonIdx + 1])
    } else {
      selectLesson(getNextRecommendedLesson(completedLessons))
    }
  }, [completedLessons, lessonIdx, selectLesson])

  const goToPrevLesson = useCallback(() => {
    if (lessonIdx > 0) selectLesson(LESSONS[lessonIdx - 1])
  }, [lessonIdx, selectLesson])

  // Keyboard shortcuts for hands-on-guitar ergonomics
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT'
      if (e.key === 'Escape') {
        if (report || simpleSummary) {
          setReport(null)
          setSimpleSummary(null)
        } else if (aiDrawerOpen) {
          setAiDrawerOpen(false)
        } else if (courseDrawerOpen) {
          setCourseDrawerOpen(false)
        } else if (sessionActiveRef.current) {
          resetSession()
        }
        return
      }
      if (inInput) return
      if (e.code === 'Space') {
        e.preventDefault()
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur()
        }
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
      } else if (e.key === 'c' || e.key === 'C') {
        setCourseDrawerOpen((v) => !v)
      } else if (e.key === 'a' || e.key === 'A') {
        setAiDrawerOpen((v) => !v)
      } else if (e.key === '[') {
        goToPrevLesson()
      } else if (e.key === ']') {
        goToNextLesson()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [aiDrawerOpen, courseDrawerOpen, goToNextLesson, goToPrevLesson, handleToggleMonitor, playDemo, report, resetSession, simpleSummary, startSession])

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
      const db = (20 * Math.log10(measured)).toFixed(0)
      setFeedback({ kind: 'ok', text: `底噪校准完成，已设置门限 ${db} dB` })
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
    if (lesson.kind === 'strum' || lesson.kind === 'chord_switch') {
      const targetChordName =
        lesson.kind === 'strum'
          ? activeStrumEvents[Math.min(cursorIdx, Math.max(0, activeStrumEvents.length - 1))]?.chordName
          : lesson.switchPair?.[switchTargetIdx]
      const chord = OPEN_CHORDS.find((c) => c.name === targetChordName)
      if (!chord || liveChordPcs.length === 0) return []
      const out: DetectedMarker[] = []
      chord.frets.forEach((fret, s) => {
        if (fret === null) return
        const midi = OPEN_MIDI[s] + fret
        if (liveChordPcs.includes(pitchClass(midi))) {
          out.push({ stringIdx: s, fret, label: midiToPcName(midi), state: 'correct' })
        }
      })
      return out
    }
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
  }, [activeStrumEvents, currentNote, cursorIdx, lesson.kind, lesson.switchPair, liveChordPcs, livePitch, sessionActive, switchTargetIdx])

  const mainlineLessons = useMemo(() => LESSONS.filter((l) => l.module <= 3), [])
  const mainlineDone = useMemo(
    () => mainlineLessons.filter((l) => completedLessons.includes(l.id)).length,
    [completedLessons, mainlineLessons],
  )

  const maxFretNeeded = useMemo(() => {
    const maxF = activeNotes.reduce((m, n) => Math.max(m, n.fret), 0)
    return maxF <= 5 ? 7 : 12
  }, [activeNotes])

  const totalCount =
    lesson.kind === 'strum'
      ? Math.max(1, activeStrumEvents.length)
      : Math.max(1, activeNotes.length)
  const progressPct = Math.min(100, Math.round((cursorIdx / totalCount) * 100))

  const activeChordObj = useMemo(() => {
    if (lesson.kind === 'strum') {
      const ev = activeStrumEvents[Math.min(cursorIdx, Math.max(0, activeStrumEvents.length - 1))]
      return OPEN_CHORDS.find((c) => c.name === ev?.chordName) ?? null
    }
    if (currentNote?.chordName) {
      return OPEN_CHORDS.find((c) => c.name === currentNote.chordName) ?? null
    }
    return null
  }, [activeStrumEvents, currentNote, cursorIdx, lesson.kind])

  const switchPairChords = useMemo(() => {
    if (lesson.kind !== 'chord_switch' || !lesson.switchPair) return null
    const a = OPEN_CHORDS.find((c) => c.name === lesson.switchPair![0])
    const b = OPEN_CHORDS.find((c) => c.name === lesson.switchPair![1])
    if (!a || !b) return null
    const anchors: number[] = []
    for (let s = 0; s < 6; s++) {
      if (a.frets[s] !== null && a.frets[s]! > 0 && a.frets[s] === b.frets[s] && a.fingers[s] === b.fingers[s]) {
        anchors.push(s)
      }
    }
    return { a, b, anchors }
  }, [lesson.kind, lesson.switchPair])

  const guideIdx = demoIdxs[0] ?? cursorIdx
  const liveHandCue = useMemo(() => {
    const clampedNoteIdx =
      activeNotes.length > 0 ? Math.max(0, Math.min(guideIdx, activeNotes.length - 1)) : guideIdx
    const cueNote = activeNotes[clampedNoteIdx]
    const clampedStrumIdx =
      activeStrumEvents.length > 0
        ? Math.max(0, Math.min(guideIdx, activeStrumEvents.length - 1))
        : guideIdx
    const cueStrum =
      lesson.kind === 'strum' ? (activeStrumEvents[clampedStrumIdx] ?? null) : null
    const nextStrumEv =
      lesson.kind === 'strum' ? (activeStrumEvents[clampedStrumIdx + 1] ?? null) : null
    const switchTargetChord =
      lesson.kind === 'chord_switch' && lesson.switchPair
        ? (OPEN_CHORDS.find((c) => c.name === lesson.switchPair![switchTargetIdx]) ?? null)
        : null
    const switchNextChord =
      lesson.kind === 'chord_switch' && lesson.switchPair
        ? (OPEN_CHORDS.find((c) => c.name === lesson.switchPair![switchTargetIdx === 0 ? 1 : 0]) ??
          null)
        : null
    const cueChord =
      lesson.kind === 'chord_switch'
        ? switchTargetChord
        : lesson.kind === 'strum'
          ? (OPEN_CHORDS.find((c) => c.name === cueStrum?.chordName) ?? null)
          : cueNote?.chordName
            ? (OPEN_CHORDS.find((c) => c.name === cueNote.chordName) ?? null)
            : null
    return computeLiveHandCue({
      lesson,
      activeNotes,
      cursorIdx: clampedNoteIdx,
      activeChord: cueChord,
      activeStrum: cueStrum,
      nextStrum: nextStrumEv,
      switchTargetChord,
      switchNextChord,
      anchorStrings: switchPairChords?.anchors ?? null,
    })
  }, [
    activeNotes,
    activeStrumEvents,
    guideIdx,
    lesson,
    switchPairChords,
    switchTargetIdx,
  ])

  const liveHandsProps = useMemo(() => {
    const rightMode: RightHandMode =
      lesson.kind === 'strum' || lesson.kind === 'chord_switch'
        ? 'strum'
        : lesson.evalKind === 'spider'
          ? 'pick'
          : 'fingerstyle'

    const activeLeftSet = new Set<number>()
    const chordNames: string[] = [
      ...(lesson.chordNames ?? []),
      ...(lesson.switchPair ?? []),
      ...(lesson.progression ?? []),
    ]
    chordNames.forEach((name) => {
      OPEN_CHORDS.find((c) => c.name === name)?.fingers.forEach((f) => {
        if (f !== null) activeLeftSet.add(f)
      })
    })
    activeNotes.forEach((note) => {
      const lf = leftFingerFor(note, activeNotes)
      if (lf !== null && lf >= 1 && lf <= 4) activeLeftSet.add(lf)
      if (note.chordName) {
        OPEN_CHORDS.find((c) => c.name === note.chordName)?.fingers.forEach((f) => {
          if (f !== null) activeLeftSet.add(f)
        })
      }
    })
    const activeLeftFingers = activeLeftSet.size > 0 ? [...activeLeftSet].sort((a, b) => a - b) : null

    const allowedRight = new Set(['p', 'i', 'm', 'a'])
    const activeRightSet = new Set<string>()
    activeNotes.forEach((note) => {
      if (note.finger && allowedRight.has(note.finger)) activeRightSet.add(note.finger)
    })
    const activeRightFingers = activeRightSet.size > 0 ? [...activeRightSet] : null

    const clampedStrumIdx =
      activeStrumEvents.length > 0
        ? Math.max(0, Math.min(guideIdx, activeStrumEvents.length - 1))
        : 0
    const curStrum = lesson.kind === 'strum' ? (activeStrumEvents[clampedStrumIdx] ?? null) : null
    const cueChord =
      lesson.kind === 'chord_switch' && lesson.switchPair
        ? (OPEN_CHORDS.find((c) => c.name === lesson.switchPair![switchTargetIdx]) ?? null)
        : activeChordObj

    const pressedContacts: LeftFingerContact[] = []
    if (cueChord) {
      cueChord.frets.forEach((fret, sIdx) => {
        const finger = cueChord.fingers[sIdx]
        if (fret !== null && fret >= 1 && finger !== null && finger >= 1 && finger <= 4) {
          pressedContacts.push({
            finger,
            stringIdx: sIdx,
            fret,
            active: guideNote ? guideNote.stringIdx === sIdx : true,
            keep: liveHandCue.leftKeepFingers.includes(finger),
          })
        }
      })
    }

    const targetStringIdx = guideNote ? guideNote.stringIdx : null
    const targetFret = guideNote ? guideNote.fret : null
    const highlightLeftFinger = guideNote ? leftFingerFor(guideNote, activeNotes) : null
    const defaultRightForString = (sIdx: number | null): string | null => {
      if (sIdx === null) return null
      if (sIdx <= 2) return 'p'
      if (sIdx === 3) return 'i'
      if (sIdx === 4) return 'm'
      return 'a'
    }
    const highlightRightFinger =
      rightMode === 'strum'
        ? null
        : (guideNote?.finger && allowedRight.has(guideNote.finger)
            ? guideNote.finger
            : defaultRightForString(targetStringIdx))

    const strokeDir: 'down' | 'up' | null =
      rightMode === 'strum'
        ? (curStrum?.dir === 'U' ? 'up' : 'down')
        : rightMode === 'pick'
          ? (guideIdx % 2 === 0 ? 'down' : 'up')
          : null

    const actionKey = `${lesson.id}-${guideIdx}-${switchTargetIdx}-${curStrum?.dir ?? ''}-${livePitch?.midi ?? ''}`

    return {
      mode: rightMode,
      activeLeftFingers,
      activeRightFingers,
      highlightLeftFinger,
      highlightRightFinger,
      keepLeftFingers: liveHandCue.leftKeepFingers,
      targetStringIdx,
      targetFret,
      pressedContacts: pressedContacts.length > 0 ? pressedContacts : null,
      strokeDir,
      actionKey,
    }
  }, [
    activeChordObj,
    activeNotes,
    activeStrumEvents,
    guideIdx,
    guideNote,
    lesson,
    liveHandCue.leftKeepFingers,
    livePitch?.midi,
    switchTargetIdx,
  ])

  const speedPresets = [
    { label: '慢 70%', bpm: Math.max(40, Math.round(lesson.targetBpm * 0.7)) },
    { label: '中 85%', bpm: Math.max(40, Math.round(lesson.targetBpm * 0.85)) },
    { label: '原速', bpm: lesson.targetBpm },
  ]

  const uniqueBars = useMemo(() => {
    const map = new Map<number, string | undefined>()
    if (lesson.kind === 'strum') {
      fullStrumEvents.forEach((ev) => {
        if (!map.has(ev.barIdx)) map.set(ev.barIdx, ev.chordName)
      })
    } else {
      fullNotes.forEach((n, i) => {
        const b = n.barIdx ?? Math.floor(i / 4)
        if (!map.has(b)) map.set(b, n.chordName)
      })
    }
    return [...map.entries()].map(([barIdx, chordName]) => ({ barIdx, chordName }))
  }, [fullNotes, fullStrumEvents, lesson.kind])

  const stageBorderClass =
    feedback?.kind === 'ok'
      ? 'border-emerald-500/60'
      : feedback?.kind === 'bad' || feedback?.kind === 'warn'
        ? 'border-amber-500/60'
        : 'border-[var(--border2)]'

  const isLessonCompleted = completedLessons.includes(lesson.id)
  const systemPassRule = useMemo(() => {
    if (lesson.kind === 'chord_switch') {
      const need = Math.min(lesson.switchTargetPerMin ?? 25, 20)
      return `点「60秒挑战」，1分钟内干净切换 ≥ ${need} 次自动通关`
    }
    if (lesson.kind === 'strum') {
      return '选「全部」范围，跟弹或稳拍命中 ≥ 75% 且漏拍 ≤ 20% 自动通关'
    }
    if (lesson.evalKind) {
      return '选「全部」范围完成一轮，综合评估 ≥ 75 分自动通关'
    }
    if (lesson.kind === 'chord_check') {
      return '逐弦验音完整走完（命中 ≥ 80% 清晰无闷音）自动通关'
    }
    return '选「全部」范围弹完，跟弹或稳拍命中 ≥ 80%（稳拍平均偏差 ≤ 95ms）自动通关'
  }, [lesson.evalKind, lesson.kind, lesson.switchTargetPerMin])

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 1. Top Context Bar */}
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--panel)]/65 px-4 py-2 lg:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          {/* Left: Course Drawer Trigger + Prev/Next + Lesson Title + Tips */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCourseDrawerOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-xs font-semibold hover:border-[rgb(var(--acc)/0.6)] hover:bg-[var(--sunken)]"
              title="打开课程目录 (C)"
            >
              <Menu className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
              <span>Stage {lesson.module}</span>
              <span className="hidden text-[var(--faint)] sm:inline">· {mainlineDone}/{mainlineLessons.length}</span>
            </button>

            <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--panel)]">
              <button
                type="button"
                disabled={lessonIdx <= 0}
                onClick={goToPrevLesson}
                aria-label="上一课 ([)"
                title="上一课 ([)"
                className="p-1.5 text-[var(--muted)] hover:bg-[var(--sunken)] disabled:opacity-35"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={lessonIdx < 0 || lessonIdx >= LESSONS.length - 1}
                onClick={goToNextLesson}
                aria-label="下一课 (])"
                title="下一课 (])"
                className="border-l border-[var(--border)] p-1.5 text-[var(--muted)] hover:bg-[var(--sunken)] disabled:opacity-35"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-bold sm:text-base">{lesson.title}</h1>
                {isLessonCompleted ? (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
                    ✓ 已通关
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setGuideExpanded(true)}
                    title={systemPassRule}
                    className="hidden shrink-0 rounded-full border border-[rgb(var(--acc)/0.35)] bg-[rgb(var(--acc)/0.08)] px-2 py-0.5 text-[11px] font-medium text-[rgb(var(--acc))] hover:bg-[rgb(var(--acc)/0.16)] xl:inline-block"
                  >
                    通关：{lesson.kind === 'chord_switch' ? `60秒切 ≥${Math.min(lesson.switchTargetPerMin ?? 25, 20)}次` : lesson.evalKind ? '综合 ≥75分' : lesson.kind === 'strum' ? '全课命中 ≥75%' : '全课命中 ≥80%'}
                  </button>
                )}
              </div>
            </div>

            {/* Toggle Lesson Guide */}
            <button
              type="button"
              onClick={() => setGuideExpanded((v) => !v)}
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
                guideExpanded
                  ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.1)] font-medium text-[rgb(var(--acc))]'
                  : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)] hover:text-[var(--text)]'
              }`}
            >
              <BookOpen className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">教学</span>
            </button>

            {/* Open AI Coach Drawer */}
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
              {lessonQaCount > 0 && (
                <span className="rounded-full bg-[rgb(var(--acc)/0.18)] px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-[rgb(var(--acc))]">
                  {lessonQaCount}
                </span>
              )}
            </button>
          </div>

          {/* Right: Compact Audio Status Pill */}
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
            expectedMidi={
              currentNote && lesson.kind !== 'strum' && lesson.kind !== 'chord_switch'
                ? currentNote.midi
                : null
            }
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

      {/* 2. Main Body: Single-Viewport Desktop Stage + Docked Right Tutorial Sidebar */}
      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 py-2 lg:px-5">
          <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 flex-col gap-2 overflow-hidden">
            {/* Optional 1-line sub-config strip */}
          {(lesson.evalKind === 'f532132' ||
            lesson.arp53231323 ||
            lesson.travisStage ||
            lesson.scale) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)]/80 px-3 py-2 text-xs">
              {(lesson.evalKind === 'f532132' || lesson.arp53231323) && (
                <>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[var(--faint)]">和弦组合：</span>
                    {F532132_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setF532132Preset(p.id)
                          setLoopBarIdx(null)
                          resetSession()
                        }}
                        className={`rounded-md border px-2 py-0.5 ${
                          f532132Preset === p.id
                            ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                            : 'border-[var(--border)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[var(--muted)]">
                    <input
                      type="checkbox"
                      checked={f532132RootBass}
                      onChange={(e) => {
                        setF532132RootBass(e.target.checked)
                        resetSession()
                      }}
                      className="accent-[rgb(var(--acc))]"
                    />
                    自动跟根音（G/Em 6弦 · Dm 4弦）
                  </label>
                </>
              )}

              {lesson.travisStage && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[var(--faint)]">阶段：</span>
                  {([
                    ['step1', '第1阶 · Am 双低音'],
                    ['step2', '第2阶 · 拇指+食指'],
                    ['step3', '第3阶 · 完整 Travis 图案'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setTravisStep(id)
                        resetSession()
                      }}
                      className={`rounded-md border px-2.5 py-0.5 ${
                        travisStep === id
                          ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                          : 'border-[var(--border)] text-[var(--muted)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {lesson.scale && (
                <>
                  <div className="flex flex-wrap gap-1">
                    {SCALES.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setScaleId(s.id)
                          resetSession()
                        }}
                        className={`rounded-md border px-2 py-0.5 ${
                          scaleId === s.id
                            ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                            : 'border-[var(--border)] text-[var(--muted)]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[var(--faint)]">把位：</span>
                    {PATTERN_STARTS.map((start, i) => (
                      <button
                        key={start}
                        type="button"
                        onClick={() => {
                          setPatternIdx(i)
                          resetSession()
                        }}
                        className={`rounded-md border px-2 py-0.5 tabular-nums ${
                          patternIdx === i
                            ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                            : 'border-[var(--border)] text-[var(--muted)]'
                        }`}
                      >
                        {start}品
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Hero Stage Card (flex-1 so Prompt + HandCue + Fretboard + TabStaff fit in 1 viewport!) */}
          <section
            className={`relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-sm transition-colors ${stageBorderClass}`}
          >
            {/* Arm's-Length Prompt Banner */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--sunken)]/40 px-4 py-2">
              {lesson.kind === 'chord_check' ? (
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc))] text-base font-bold text-white">
                    {currentNote?.chordName ?? '✓'}
                  </span>
                  <div>
                    <p className="text-base font-bold sm:text-lg">
                      {currentNote
                        ? `拨响 ${currentNote.chordName} 的 ${6 - currentNote.stringIdx}弦${currentNote.fret === 0 ? '空弦' : `${currentNote.fret}品`}（${midiToNoteName(currentNote.midi)}）`
                        : '全部弦验音完成！'}
                    </p>
                    <p className="text-xs text-[var(--faint)]">按住和弦从低音弦到 1 弦一根根慢拨</p>
                  </div>
                </div>
              ) : lesson.kind === 'chord_switch' ? (
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc))] text-base font-bold text-white">
                    {lesson.switchPair?.[switchTargetIdx] ?? '↔'}
                  </span>
                  <div>
                    <p className="text-base font-bold sm:text-lg">
                      当前目标：切到{' '}
                      <span className="text-[rgb(var(--acc))]">{lesson.switchPair?.[switchTargetIdx]}</span> 和弦并扫响
                    </p>
                    <p className="text-xs text-[var(--faint)]">
                      已切换 {switchCount} 次 · 历史最佳 {switchBestMap[lesson.id] ?? 0} / 目标{' '}
                      {lesson.switchTargetPerMin ?? 30} 次
                    </p>
                  </div>
                </div>
              ) : lesson.kind === 'strum' ? (
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc))] text-xl font-bold text-white">
                    {activeStrumEvents[Math.min(cursorIdx, Math.max(0, activeStrumEvents.length - 1))]?.dir === 'U'
                      ? '↑'
                      : '↓'}
                  </span>
                  <div>
                    <p className="text-base font-bold sm:text-lg">
                      {activeChordObj?.name ?? ''} 和弦 ·{' '}
                      {activeStrumEvents[Math.min(cursorIdx, Math.max(0, activeStrumEvents.length - 1))]?.dir === 'U'
                        ? '上扫 ↑（轻扫高音弦）'
                        : '下扫 ↓'}
                    </p>
                    <p className="text-xs text-[var(--faint)]">
                      第 {Math.min(cursorIdx + 1, Math.max(1, activeStrumEvents.length))} /{' '}
                      {activeStrumEvents.length} 拍
                    </p>
                  </div>
                </div>
              ) : (
                guideNote && (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc))] text-base font-bold text-white">
                      {guideNote.finger || '♪'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lg font-bold tracking-tight sm:text-xl">
                        {6 - guideNote.stringIdx}弦{guideNote.fret === 0 ? '空弦' : `${guideNote.fret}品`}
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
                )
              )}

              {/* Right-aligned Feedback Pill + Subtle Display Toggles */}
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {livePitch &&
                  lesson.kind !== 'strum' &&
                  lesson.kind !== 'chord_switch' &&
                  (() => {
                    const absCents = Math.abs(Math.round(livePitch.cents))
                    const signedCents = `${livePitch.cents > 0 ? '+' : ''}${Math.round(livePitch.cents)}c`
                    return (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                          absCents <= 10
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : absCents <= 25
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'bg-red-500/15 text-red-600 dark:text-red-300'
                        }`}
                        title="实时音准偏差"
                      >
                        {signedCents}
                      </span>
                    )
                  })()}
                {feedback && (
                  <span
                    key={feedback.text}
                    className={`gx-pop rounded-full px-3 py-1 text-xs font-semibold ${
                      feedback.kind === 'ok'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        : feedback.kind === 'bad' || feedback.kind === 'warn'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                          : 'bg-[var(--sunken)] text-[var(--muted)]'
                    }`}
                  >
                    {feedback.text}
                  </span>
                )}

                {lesson.kind !== 'chord_check' &&
                  lesson.kind !== 'chord_switch' &&
                  lesson.kind !== 'strum' && (
                    <div className="flex items-center gap-1 text-[11px]">
                      <span className="mr-1 tabular-nums text-[var(--faint)]">
                        {Math.min(cursorIdx + 1, Math.max(1, activeNotes.length))}/{activeNotes.length}
                      </span>
                      {(['note', 'fret', 'none'] as LabelMode[]).map((m) => (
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
                          {m === 'note' ? '音名' : m === 'fret' ? '品位' : '隐藏'}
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
                  )}
              </div>
            </div>

            {/* Thin progress bar across banner bottom */}
            <div className="h-[3px] w-full shrink-0 bg-[var(--track)]">
              <div
                className="h-full bg-[rgb(var(--acc))] transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* 此刻摆手指令条（紧凑一行：左手 / 右手 / 下一拍） */}
            <div className="grid shrink-0 gap-1.5 border-b border-[var(--border)] bg-[var(--sunken)]/35 px-4 py-1.5 text-xs sm:grid-cols-3">
              <p className="min-w-0 leading-snug text-[var(--text)]">
                <span className="mr-1 font-bold text-[rgb(var(--acc))]">左手</span>
                {liveHandCue.leftAction}
                {liveHandCue.leftKeepFingers.length > 0 && (
                  <span className="ml-1.5 whitespace-nowrap rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                    保留 {liveHandCue.leftKeepFingers.join('/')}指
                  </span>
                )}
              </p>
              <p className="min-w-0 leading-snug text-[var(--text)]">
                <span className="mr-1 font-bold text-[rgb(var(--acc))]">右手</span>
                {liveHandCue.rightAction}
              </p>
              <p className="min-w-0 leading-snug text-[var(--muted)]">
                <span className="mr-1 font-bold text-[var(--faint)]">下一拍</span>
                {liveHandCue.nextPreview || '—'}
              </p>
            </div>
            {feedback?.detail && (
              <div
                className={`shrink-0 truncate border-b border-[var(--border)] px-4 py-1 text-xs font-semibold ${
                  feedback.kind === 'ok'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : feedback.kind === 'bad' || feedback.kind === 'warn'
                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : 'bg-[var(--sunken)]/40 text-[var(--muted)]'
                }`}
                title={feedback.detail}
              >
                {feedback.detail}
              </div>
            )}

            {/* Centered Count-In Overlay */}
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

            {/* Instrument Stage Body */}
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {lesson.kind === 'chord_check' ? (
                <div className="mx-auto grid min-h-0 w-full max-w-[1240px] flex-1 grid-cols-1 items-center gap-6 overflow-y-auto px-5 py-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,440px)]">
                  <div
                    className={`flex min-w-0 items-center justify-center ${
                      (lesson.chordNames?.length ?? 0) > 1 ? 'grid grid-cols-1 gap-4 sm:grid-cols-2' : ''
                    }`}
                  >
                    {(lesson.chordNames ?? []).map((name) => {
                      const chord = OPEN_CHORDS.find((c) => c.name === name)
                      if (!chord) return null
                      const isCurChord = currentNote?.chordName === name
                      const multi = (lesson.chordNames?.length ?? 0) > 1
                      return (
                        <ChordDiagram
                          key={name}
                          chord={chord}
                          size={multi ? 'full' : 'xl'}
                          showLegend
                          activeStringIdx={isCurChord && currentNote ? currentNote.stringIdx : null}
                          stringStates={chordCheckStates[name]}
                          highlighted={isCurChord}
                        />
                      )
                    })}
                  </div>

                  {/* Compact right-side 6-string check list */}
                  <div className="min-w-0 space-y-3">
                    {(lesson.chordNames ?? []).map((name) => {
                      const chord = OPEN_CHORDS.find((c) => c.name === name)
                      if (!chord) return null
                      const states = chordCheckStates[name] ?? {}
                      return (
                        <div key={name} className="space-y-1.5">
                          <p className="text-xs font-bold text-[var(--muted)]">{name} 和弦逐弦检查</p>
                          {[5, 4, 3, 2, 1, 0].map((s) => {
                            const fret = chord.frets[s]
                            const st = states[s]
                            const isCurrent =
                              sessionActive &&
                              currentNote?.chordName === name &&
                              currentNote?.stringIdx === s
                            return (
                              <div
                                key={s}
                                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                                  fret === null
                                    ? 'border-[var(--border)] bg-[var(--sunken)]/30 opacity-45'
                                    : st === 'ok'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                                      : st === 'muted'
                                        ? 'border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                                        : st === 'wrong'
                                          ? 'border-red-500/50 bg-red-500/10 text-red-500'
                                          : isCurrent
                                            ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc)/0.12)] font-semibold text-[rgb(var(--acc))]'
                                            : 'border-[var(--border)] bg-[var(--sunken)]/50'
                                }`}
                              >
                                <span className="font-medium">
                                  {6 - s} 弦 · {fret === null ? '× 不弹' : fret === 0 ? '空弦' : `${fret} 品`}
                                </span>
                                <span className="text-xs font-semibold">
                                  {fret === null
                                    ? '跳过'
                                    : st === 'ok'
                                      ? '✓ 清晰'
                                      : st === 'muted'
                                        ? '⚠ 闷音/打品，请重拨'
                                        : st === 'wrong'
                                          ? '✗ 偏音'
                                          : isCurrent
                                            ? '● 待拨弦'
                                            : '待检'}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : lesson.kind === 'chord_switch' && switchPairChords ? (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-4 sm:p-5">
                  <div className="flex w-full max-w-[1160px] flex-wrap items-center justify-center gap-4 sm:gap-6">
                    <ChordDiagram
                      chord={switchPairChords.a}
                      size="full"
                      className="min-w-[260px] max-w-[500px] flex-1"
                      showLegend
                      anchorStrings={switchPairChords.anchors}
                      highlighted={switchTargetIdx === 0}
                    />
                    <div className="flex shrink-0 flex-col items-center gap-2">
                      <span className="text-3xl font-bold text-[var(--faint)]">↔</span>
                      {switchChallengeSecLeft !== null && (
                        <span className="rounded-full bg-amber-500/15 px-3 py-1 text-sm font-bold tabular-nums text-amber-600 dark:text-amber-300">
                          {switchChallengeSecLeft}s
                        </span>
                      )}
                    </div>
                    <ChordDiagram
                      chord={switchPairChords.b}
                      size="full"
                      className="min-w-[260px] max-w-[500px] flex-1"
                      showLegend
                      anchorStrings={switchPairChords.anchors}
                      highlighted={switchTargetIdx === 1}
                    />
                  </div>
                </div>
              ) : lesson.kind === 'strum' ? (
                <div className="flex min-h-0 flex-1 flex-wrap items-center gap-5 overflow-y-auto p-3 sm:p-4">
                  {activeChordObj && <ChordDiagram chord={activeChordObj} size="lg" highlighted />}
                  <div className="min-w-64 flex-1">
                    {uniqueBars.length > 1 && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-[var(--faint)]">练习范围：</span>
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
                            {b.chordName ? `${b.chordName}·` : ''}第{b.barIdx + 1}小节
                          </button>
                        ))}
                      </div>
                    )}
                    <TabStaff
                      notes={fullNotes}
                      activeIdx={0}
                      playheadBeat={playheadBeat}
                      loopBarIdx={loopBarIdx}
                      onToggleLoopBar={(b) => {
                        setLoopBarIdx((prev) => (prev === b ? null : b))
                        resetSession()
                      }}
                      strumEvents={fullStrumEvents}
                      strumActiveIdx={
                        loopBarIdx === null
                          ? (demoIdxs[0] ?? Math.min(cursorIdx, Math.max(0, fullStrumEvents.length - 1)))
                          : fullStrumEvents.findIndex((e) => e.barIdx === loopBarIdx) +
                            Math.min(cursorIdx, Math.max(0, activeStrumEvents.length - 1))
                      }
                      strumErrorIdxs={errorIdxs}
                      buzzIdxs={buzzIdxs}
                      onSelectIdx={(i) => {
                        cursorRef.current = i
                        setCursorIdx(i)
                      }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  {/* Flexible Fretboard Area (adapts to viewport, never pushes Hands/TabStaff off-screen) */}
                  <div className="flex min-h-[145px] flex-1 items-center gap-3 px-4 py-1.5">
                    {activeChordObj && (
                      <div className="hidden shrink-0 sm:block">
                        <ChordDiagram
                          chord={activeChordObj}
                          size="sm"
                          activeStringIdx={currentNote?.stringIdx ?? null}
                        />
                      </div>
                    )}
                    <div className="h-full max-h-[290px] min-w-0 flex-1">
                      <Fretboard
                        notes={activeNotes}
                        targetIdx={Math.min(cursorIdx, Math.max(0, activeNotes.length - 1))}
                        doneCount={cursorIdx}
                        activeIdxs={demoIdxs}
                        labelMode={practiceMode === 'sight' ? 'none' : labelMode}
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
                      <HandGuideStrip compact {...liveHandsProps} />
                    </div>
                  </div>

                  {/* Compact TabStaff Dock (always visible in single viewport) */}
                  <div className="shrink-0 border-t border-[var(--border)] bg-[var(--sunken)]/20 px-3 py-1">
                    {uniqueBars.length > 1 && (
                      <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-[var(--faint)]">练习范围：</span>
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
                            {b.chordName ? `${b.chordName}·` : ''}第{b.barIdx + 1}小节
                          </button>
                        ))}
                        {loopBarIdx !== null && (
                          <span className="ml-auto text-[10px] font-medium text-amber-600 dark:text-amber-300">
                            单节精练中 · 切回「全部」走完即可通关
                          </span>
                        )}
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
                </>
              )}

              {/* For Chord / Switch / Strum stages: Live Animated Hands directly below the Chord Diagrams */}
              {(lesson.kind === 'chord_check' ||
                lesson.kind === 'chord_switch' ||
                lesson.kind === 'strum') && (
                <div className="shrink-0 border-t border-[var(--border)] bg-[var(--sunken)]/18 px-4 py-2.5">
                  <div className="mx-auto w-full max-w-[1240px]">
                    <HandGuideStrip {...liveHandsProps} />
                  </div>
                </div>
              )}
            </div>
          </section>
          </div>
        </div>

        {/* Right-Hand Docked Collapsible Teaching Sidebar (default open, wider & clearer!) */}
        <LessonGuidePanel
          key={lesson.id}
          lesson={lesson}
          expanded={guideExpanded}
          onToggle={() => setGuideExpanded((v) => !v)}
          positionTag={liveHandCue.positionTag}
          isCompleted={isLessonCompleted}
          systemPassRule={systemPassRule}
          activeChordName={activeChordObj?.name ?? currentNote?.chordName ?? null}
          chordNames={[
            ...new Set(
              [
                ...(lesson.chordNames ?? []),
                ...(lesson.switchPair ?? []),
                ...(lesson.progression ?? []),
                ...(activeChordObj ? [activeChordObj.name] : []),
                ...fullNotes.map((n) => n.chordName),
                ...fullStrumEvents.map((e) => e.chordName),
              ].filter((name): name is string => typeof name === 'string' && name.length > 0),
            ),
          ]}
        />
      </main>

      {/* 3. Bottom Fixed Transport Dock */}
      <footer className="shrink-0 border-t border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2.5 backdrop-blur lg:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2.5">
          {/* Left: Demo & Loop status */}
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
                title="回放刚才那一遍你自己的弹奏"
              >
                {replayingTake ? (
                  <Square className="size-3 fill-current" aria-hidden />
                ) : (
                  <Play className="size-3 fill-current" aria-hidden />
                )}
                <span>{replayingTake ? '停止回放' : '回放刚才'}</span>
              </button>
            )}

            {lesson.kind !== 'chord_check' && lesson.kind !== 'chord_switch' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setAutoLoop((v) => !v)}
                  title="循环练习整课或当前小节 (L)"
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
                        ? `循环第 ${loopBarIdx + 1} 小节`
                        : '整课循环中'
                      : '循环练习'}
                  </span>
                  {autoLoop && loopPassCount > 0 && (
                    <span className="rounded-full bg-[rgb(var(--acc))] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                      第{loopPassCount + 1}遍
                    </span>
                  )}
                </button>
                {loopBarIdx !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setLoopBarIdx(null)
                      resetSession()
                    }}
                    title="切回整课范围"
                    aria-label="切回整课范围"
                    className="flex h-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--faint)] hover:bg-[var(--sunken)] hover:text-[var(--text)]"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Center: Big Primary Action Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {lesson.kind === 'chord_switch' ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    sessionActive && switchChallengeSecLeft === null
                      ? resetSession()
                      : void startSession('follow')
                  }
                  className={`flex h-10 items-center gap-1.5 rounded-xl px-5 text-sm font-semibold text-white shadow-sm transition-all ${
                    sessionActive && switchChallengeSecLeft === null
                      ? 'bg-red-600 hover:bg-red-500'
                      : 'bg-[rgb(var(--acc))] hover:opacity-90'
                  }`}
                >
                  {sessionActive && switchChallengeSecLeft === null ? (
                    <Square className="size-3.5 fill-current" aria-hidden />
                  ) : (
                    <Play className="size-4 fill-current" aria-hidden />
                  )}
                  <span>{sessionActive && switchChallengeSecLeft === null ? '停止练习' : '自由切换'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    switchChallengeSecLeft !== null ? resetSession() : void startSwitchChallenge()
                  }
                  className={`flex h-10 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                    switchChallengeSecLeft !== null
                      ? 'border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                      : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--text)] hover:bg-[var(--track)]'
                  }`}
                >
                  <Timer className="size-4" aria-hidden />
                  <span>{switchChallengeSecLeft !== null ? `停止挑战 (${switchChallengeSecLeft}s)` : '60 秒挑战'}</span>
                </button>
              </>
            ) : lesson.kind === 'chord_check' ? (
              <button
                type="button"
                onClick={() => (sessionActive ? resetSession() : void startSession('follow'))}
                className={`flex h-10 items-center gap-1.5 rounded-xl px-6 text-sm font-semibold text-white shadow-sm transition-all ${
                  sessionActive ? 'bg-red-600 hover:bg-red-500' : 'bg-[rgb(var(--acc))] hover:opacity-90'
                }`}
              >
                {sessionActive ? (
                  <Square className="size-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="size-4 fill-current" aria-hidden />
                )}
                <span>{sessionActive ? '停止验音' : '开始逐弦验音'}</span>
              </button>
            ) : (
              <>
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
                  <span>{sessionActive && practiceMode === 'follow' ? '停止跟弹' : '跟弹学懂'}</span>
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
                  <span>{sessionActive && practiceMode === 'speed' ? '停止稳拍' : '稳拍验收'}</span>
                </button>
              </>
            )}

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

          {/* Right: Speed Presets + Shortcut Hint */}
          <div className="flex items-center gap-3">
            {lesson.kind !== 'chord_check' && lesson.kind !== 'chord_switch' && (
              <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 p-1 text-xs">
                {speedPresets.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => handleBpmChange(p.bpm)}
                    className={`hidden rounded-lg px-2 py-1 sm:inline-block ${
                      Math.abs(bpm - p.bpm) <= 1
                        ? 'bg-[var(--panel)] font-semibold text-[rgb(var(--acc))] shadow-xs'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {p.label}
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
            )}

            <span className="hidden text-[11px] text-[var(--faint)] xl:inline">
              Space 开始/停 · H 返听 · L 循环 · D 示范 · R 重置
            </span>
          </div>
        </div>
      </footer>

      {/* 4. Slide-over Course Roadmap Drawer */}
      <CourseDrawer
        open={courseDrawerOpen}
        onClose={() => setCourseDrawerOpen(false)}
        selectedLessonId={selectedLessonId}
        completedLessons={completedLessons}
        bpmByLesson={bpmByLesson}
        switchBestMap={switchBestMap}
        onSelectLesson={selectLesson}
        onOpenSpider={onOpenSpider}
      />

      {/* 4b. Slide-over AI Coach Drawer */}
      <AiCoachDrawer
        open={aiDrawerOpen}
        lesson={lesson}
        onClose={() => setAiDrawerOpen(false)}
        onOpenSettings={() => onOpenSettings?.()}
        onLessonQaCountChange={setLessonQaCount}
      />

      {/* 5. Centered Post-Run Result Overlay */}
      {(report || simpleSummary) && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={() => {
              setReport(null)
              setSimpleSummary(null)
            }}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <div className="relative z-10 max-h-[88vh] w-full max-w-3xl overflow-y-auto p-1">
            {report && lesson.evalKind ? (
              <EvalReportPanel
                report={report}
                history={filteredHistory}
                onRetry={() => void startSession(practiceMode === 'speed' ? 'speed' : 'follow')}
                onAdjustBpm={(delta) => handleBpmChange(bpm + delta)}
                onLoopBar={(bar) => {
                  setLoopBarIdx(bar)
                  setAutoLoop(true)
                  resetSession()
                }}
                onNextLesson={goToNextLesson}
                onClose={() => setReport(null)}
                canReplayTake={hasLastTake}
                replayingTake={replayingTake}
                onToggleReplayTake={toggleTakeReplay}
              />
            ) : (
              simpleSummary && (
                <RunSummaryCard
                  summary={simpleSummary}
                  onRetry={() => void startSession(practiceMode === 'speed' ? 'speed' : 'follow')}
                  onLoopBar={(bar) => {
                    setLoopBarIdx(bar)
                    setAutoLoop(true)
                    resetSession()
                  }}
                  onNextLesson={goToNextLesson}
                  onClose={() => setSimpleSummary(null)}
                  canReplayTake={hasLastTake}
                  replayingTake={replayingTake}
                  onToggleReplayTake={toggleTakeReplay}
                />
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}

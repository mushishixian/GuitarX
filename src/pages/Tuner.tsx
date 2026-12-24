import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleUserRound,
  Flame,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Volume2,
} from 'lucide-react'

import { audioLog } from '@/audio/debugLog'
import {
  listAudioInputs,
  startGuitarInput,
  type AudioInputDevice,
  type GuitarInputHandle,
} from '@/audio/input'
import { adaptiveWindowSize, analyzeTone, detectPitch, frequencyToPitch, type PitchResult, type ToneAnalysis } from '@/audio/pitch'
import { playFrequency } from '@/audio/playback'
import { midiToFrequency, pluckTone } from '@/audio/synth'
import ThemeToggle from '@/components/ThemeToggle'

const SAMPLE_RATE = 44100
const CYCLE_MS = 2200

const STRINGS = [
  { no: 6, name: 'E2', midi: 40 },
  { no: 5, name: 'A2', midi: 45 },
  { no: 4, name: 'D3', midi: 50 },
  { no: 3, name: 'G3', midi: 55 },
  { no: 2, name: 'B3', midi: 59 },
  { no: 1, name: 'E4', midi: 64 },
] as const

// Target MIDI note per string (same order as STRINGS) per tuning preset.
const PRESETS = [
  { label: '降D（Drop D）', short: 'Drop D', targets: [38, 45, 50, 55, 59, 64] },
  { label: '降半音（Half-Step Down）', short: 'Eb', targets: [39, 44, 49, 54, 58, 63] },
  { label: 'DADGAD', short: 'DADGAD', targets: [38, 45, 50, 55, 57, 62] },
  { label: '全音降调（D Standard）', short: 'D Std', targets: [38, 43, 48, 53, 57, 62] },
  { label: 'Open G', short: 'Open G', targets: [38, 43, 50, 55, 59, 62] },
] as const

const panel = 'rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4'

function TunerGauge({ result }: { result: Omit<PitchResult, 'clarity'> | null }) {
  const cx = 200
  const cy = 205
  const point = (value: number, r: number) => {
    const a = ((value * 2.2 - 90) * Math.PI) / 180
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  }
  const targetCents = result ? Math.max(-50, Math.min(50, result.cents)) : 0
  // 指针平滑：直接写 SVG transform，不走 setState（每帧重渲染整页太贵）。
  const needleRef = useRef<SVGGElement | null>(null)
  const currentRef = useRef(0)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const diff = targetCents - currentRef.current
      if (Math.abs(diff) < 0.05) {
        currentRef.current = targetCents
        needleRef.current?.setAttribute('transform', `rotate(${targetCents * 2.2} 200 205)`)
        return
      }
      currentRef.current += diff * 0.18
      needleRef.current?.setAttribute('transform', `rotate(${currentRef.current * 2.2} 200 205)`)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [targetCents])
  const inTune = result !== null && Math.abs(result.cents) <= 6
  const status = !result
    ? '等待输入'
    : inTune
      ? `${result.cents} cents · 音高准确（In Tune）`
      : result.cents > 0
        ? `+${result.cents} cents · 偏高`
        : `${result.cents} cents · 偏低`

  return (
    <svg viewBox="0 0 400 312" className="mx-auto h-full w-full" aria-hidden>
      {Array.from({ length: 21 }, (_, i) => -50 + i * 5).map((v) => {
        const [x1, y1] = point(v, 148)
        const [x2, y2] = point(v, v % 10 === 0 ? 164 : 158)
        return (
          <line
            key={v}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={v === 0 ? '#34d399' : 'var(--gauge-tick)'}
            strokeWidth="1.5"
          />
        )
      })}
      {Array.from({ length: 11 }, (_, i) => -50 + i * 10).map((v) => {
        const [x, y] = point(v, 180)
        return (
          <text key={v} x={x} y={y} textAnchor="middle" fontSize="13" fill="var(--gauge-label)">
            {v > 0 ? `+${v}` : v}
          </text>
        )
      })}
      <circle cx={cx} cy={cy} r={94} fill="var(--gauge-bg)" stroke="var(--gauge-border)" />
      <g ref={needleRef} transform={`rotate(${targetCents * 2.2} ${cx} ${cy})`}>
        <line
          x1={cx}
          y1={cy}
          x2={cx}
          y2={cy - 150}
          stroke={inTune ? '#34d399' : 'var(--gauge-needle)'}
          strokeWidth="3.5"
        />
        <polygon
          points={`${cx - 7},${cy - 142} ${cx + 7},${cy - 142} ${cx},${cy - 156}`}
          fill={inTune ? '#34d399' : 'var(--gauge-needle)'}
        />
      </g>
      <text
        x={cx}
        y={cy - 12}
        textAnchor="middle"
        fontSize="68"
        fontWeight="700"
        fill="var(--gauge-text)"
      >
        {result?.note ?? '--'}
      </text>
      <text x={cx} y={cy + 24} textAnchor="middle" fontSize="19" fill="var(--gauge-label)">
        {result ? `${result.frequency.toFixed(2)} Hz` : ''}
      </text>
      <rect
        x={cx - 105}
        y={cy + 38}
        width="210"
        height="26"
        rx="13"
        fill={inTune ? 'rgba(16,185,129,0.15)' : 'rgba(63,63,70,0.4)'}
      />
      <text
        x={cx}
        y={cy + 55}
        textAnchor="middle"
        fontSize="13"
        fill={inTune ? '#6ee7b7' : 'var(--gauge-needle)'}
      >
        {status}
      </text>
    </svg>
  )
}

function InputWaveform({
  samples,
  gain,
}: {
  samples: Float32Array | null
  gain: number
}) {
  const bars = useMemo(() => {
    if (!samples) return []
    const count = 110
    const bucket = Math.floor(samples.length / count)
    const scale = 0.4 + (gain / 100) * 1.4
    return Array.from({ length: count }, (_, i) => {
      let max = 0
      for (let j = i * bucket; j < (i + 1) * bucket; j++) {
        max = Math.max(max, Math.abs(samples[j] ?? 0))
      }
      return Math.max(4, max * 160 * scale)
    })
  }, [samples, gain])

  return (
    <div
      className="mt-2 flex h-12 items-center gap-[2px] overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 px-2 dark:bg-zinc-950/60"
      aria-hidden
    >
      {bars.map((h, i) => (
        <span
          key={i}
          className="w-[2px] flex-1 rounded-full bg-emerald-300/70"
          style={{ height: `${Math.min(96, h)}%` }}
        />
      ))}
    </div>
  )
}

function formatInputError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError') return '浏览器未授权麦克风权限：请点地址栏图标允许后重试。'
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return '未找到所选音频设备，请刷新设备后重试。'
    if (e.name === 'NotReadableError') return '设备被其他程序占用，请关闭占用声卡的程序后重试。'
  }
  return e instanceof Error ? e.message : String(e)
}

/** Scrolling live waveform drawn straight from the ring buffer every frame. */
function LiveWaveform({
  ring,
  ringPos,
}: {
  ring: Float32Array
  ringPos: { current: number }
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const canvas = canvasRef.current
      if (!canvas) return
      const dpr = window.devicePixelRatio || 1
      const w = Math.round(canvas.clientWidth * dpr)
      const h = Math.round(canvas.clientHeight * dpr)
      if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w
        canvas.height = h
      }
      const ctx = canvas.getContext('2d')
      if (!ctx || canvas.width === 0) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.strokeStyle = 'rgba(148,163,184,0.35)'
      ctx.lineWidth = 1
      for (const fy of [0.25, 0.5, 0.75]) {
        ctx.beginPath()
        ctx.moveTo(0, canvas.height * fy)
        ctx.lineTo(canvas.width, canvas.height * fy)
        ctx.stroke()
      }
      const display = 4096
      const startIdx = (ringPos.current - display + ring.length * 2) % ring.length
      const trace = () => {
        ctx.beginPath()
        for (let x = 0; x < canvas.width; x++) {
          const idx = Math.floor((x / canvas.width) * display)
          const raw = ring[(startIdx + idx) % ring.length] ?? 0
          // 显示增益 x2.2 并限幅：真实峰值约 0.3 时占满大半个波形高度。
          const v = Math.max(-1, Math.min(1, raw * 2.2))
          const y = canvas.height / 2 - v * (canvas.height / 2) * 0.95
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
      }
      ctx.strokeStyle = 'rgba(52,211,153,0.18)'
      ctx.lineWidth = Math.max(4, dpr * 5)
      trace()
      ctx.stroke()
      ctx.strokeStyle = '#34d399'
      ctx.lineWidth = Math.max(2, dpr * 2)
      trace()
      ctx.stroke()
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ring, ringPos])

  return (
    <canvas
      ref={canvasRef}
      className="mt-2 h-44 w-full rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950/60"
      aria-label="实时输入波形"
    />
  )
}

function HeadstockGuide({
  stringIdx,
  noteName,
  inTune,
}: {
  stringIdx: number
  noteName: string
  inTune: boolean
}) {
  const current = STRINGS[stringIdx]
  const next = STRINGS[stringIdx + 1]
  // Post positions per string, in STRINGS order (6弦E2 .. 1弦E4).
  const posts = [
    { x: 78, y: 44 },
    { x: 76, y: 72 },
    { x: 74, y: 100 },
    { x: 146, y: 100 },
    { x: 144, y: 72 },
    { x: 142, y: 44 },
  ]
  const nutSlots = [86, 97, 108, 119, 130, 141]
  // Labels outside each side, top -> bottom.
  const sideLabels: Array<{ text: string; x: number; y: number; anchor: 'end' | 'start' }> = [
    { text: 'E', x: 40, y: 48, anchor: 'end' },
    { text: 'A', x: 40, y: 76, anchor: 'end' },
    { text: 'D', x: 40, y: 104, anchor: 'end' },
    { text: 'E', x: 180, y: 48, anchor: 'start' },
    { text: 'B', x: 180, y: 76, anchor: 'start' },
    { text: 'G', x: 180, y: 104, anchor: 'start' },
  ]
  return (
    <section className={panel}>
      <h2 className="font-semibold">琴头调音指导</h2>
      <svg
        viewBox="0 0 220 205"
        className="mx-auto mt-2 h-44 text-zinc-500 dark:text-zinc-400"
        aria-hidden
      >
        {/* Headstock outline + neck */}
        <path
          d="M64 26 Q110 8 156 26 L160 66 Q162 108 150 134 L146 148 L74 148 L70 134 Q58 108 60 66 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <line x1="74" y1="148" x2="74" y2="196" stroke="currentColor" strokeWidth="1.2" />
        <line x1="146" y1="148" x2="146" y2="196" stroke="currentColor" strokeWidth="1.2" />
        <line x1="74" y1="166" x2="146" y2="166" stroke="currentColor" strokeWidth="0.8" opacity="0.6" />
        <rect x="74" y="148" width="72" height="5" fill="currentColor" opacity="0.8" />

        {/* Tuner buttons behind the headstock */}
        {posts.map((p, i) => {
          const left = i < 3
          const isActive = i === stringIdx
          return (
            <rect
              key={`btn-${i}`}
              x={left ? p.x - 34 : p.x + 16}
              y={p.y - 5}
              width="18"
              height="10"
              rx="5"
              fill={isActive ? '#8b5cf6' : 'currentColor'}
              opacity={isActive ? 1 : 0.55}
            />
          )
        })}

        {/* Strings from nut slots to their posts */}
        {posts.map((p, i) => (
          <line
            key={`str-${i}`}
            x1={nutSlots[i]}
            y1="148"
            x2={p.x}
            y2={p.y}
            stroke="currentColor"
            strokeWidth={2.2 - i * 0.22}
            opacity={i === stringIdx ? 1 : 0.7}
          />
        ))}

        {/* Posts */}
        {posts.map((p, i) => (
          <g key={`post-${i}`}>
            {i === stringIdx && (
              <circle cx={p.x} cy={p.y} r="10" fill="none" stroke="#8b5cf6" strokeWidth="1.5" />
            )}
            <circle
              cx={p.x}
              cy={p.y}
              r="6"
              fill={i === stringIdx ? '#8b5cf6' : 'none'}
              stroke="currentColor"
              strokeWidth="1.5"
            />
          </g>
        ))}

        {/* String labels */}
        {sideLabels.map((l) => (
          <text
            key={`${l.text}-${l.x}`}
            x={l.x}
            y={l.y}
            textAnchor={l.anchor}
            fontSize="16"
            fill="currentColor"
          >
            {l.text}
          </text>
        ))}
      </svg>
      <p className="text-sm">
        <span className="text-zinc-500 dark:text-zinc-400">当前弦：</span>
        <span className="text-emerald-300">
          {current.no}弦 {noteName} · {inTune ? '音高准确（保持张力）' : '调音中…'}
        </span>
      </p>
      {next && (
        <p className="mt-1 text-sm">
          <span className="text-zinc-500 dark:text-zinc-400">{next.no}弦 {next.name}：</span>
          <span className="text-orange-300">待调</span>
        </p>
      )}
      <p className="mt-1 flex items-center gap-1.5 text-sm text-zinc-500 dark:text-zinc-400">
        <RotateCcw className="size-3.5" aria-hidden />
        指示：顺时针微调 <span className="text-zinc-600">/</span> 逆时针微调
      </p>
    </section>
  )
}

export default function TunerPage() {
  const [mode, setMode] = useState<'auto' | 'manual'>('auto')
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [detectedIdx, setDetectedIdx] = useState(0)
  const [result, setResult] = useState<ToneAnalysis | PitchResult | null>(null)
  const [samples, setSamples] = useState<Float32Array | null>(null)
  const [sensitivity, setSensitivity] = useState(75)
  const [noiseGate, setNoiseGate] = useState(true)
  const [harmonics, setHarmonics] = useState(false)
  const [gain, setGain] = useState(55)
  const [scaleMode, setScaleMode] = useState('Standard')
  const [a4, setA4] = useState(440)
  const [a4Open, setA4Open] = useState(false)
  const [presetIdx, setPresetIdx] = useState<number | null>(null)
  const [presetOpen, setPresetOpen] = useState(false)
  const [headerPresetOpen, setHeaderPresetOpen] = useState(false)
  const [bpBusy, setBpBusy] = useState(false)
  const [bpResult, setBpResult] = useState<string | null>(null)
  const [source, setSource] = useState<'mock' | 'real'>('real')
  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [liveRunning, setLiveRunning] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [trackEnded, setTrackEnded] = useState(false)
  const [trackInfo, setTrackInfo] = useState<string | null>(null)
  const [levelDb, setLevelDb] = useState<number | null>(null)
  const [latencyMs, setLatencyMs] = useState<number | null>(null)
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null)
  const handleRef = useRef<GuitarInputHandle | null>(null)
  const ctxResumeRef = useRef<(() => void) | null>(null)
  const frameRef = useRef<Float32Array<ArrayBuffer>>(new Float32Array(8192))
  const ringRef = useRef<Float32Array>(new Float32Array(8192))
  const ringPosRef = useRef(0)
  const rafRef = useRef(0)
  const sensitivityRef = useRef(sensitivity)
  const modeRef = useRef(mode)
  const selectedIdxRef = useRef(selectedIdx)
  const targetsRef = useRef<number[]>([])
  const detectedIdxRef = useRef(0)
  const noiseGateRef = useRef(noiseGate)
  const harmonicsRef = useRef(harmonics)
  const a4Ref = useRef(a4)

  useEffect(() => {
    sensitivityRef.current = sensitivity
    modeRef.current = mode
    selectedIdxRef.current = selectedIdx
    targetsRef.current = [...targets]
    detectedIdxRef.current = detectedIdx
    noiseGateRef.current = noiseGate
    harmonicsRef.current = harmonics
    a4Ref.current = a4
  })

  useEffect(() => {
    let cancelled = false
    listAudioInputs()
      .then((d) => {
        if (!cancelled) setDevices(d)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      cancelAnimationFrame(rafRef.current)
      handleRef.current?.stop()
      handleRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refreshDevicesList = useCallback(async () => {
    try {
      setDevices(await listAudioInputs())
    } catch {
      // 保持列表不变，开始采集时的错误提示兜底。
    }
  }, [])

  const stopLive = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    audioLog('tuner', 'stopLive')
    if (ctxResumeRef.current) {
      window.removeEventListener('pointerdown', ctxResumeRef.current)
      window.removeEventListener('keydown', ctxResumeRef.current)
      ctxResumeRef.current = null
    }
    handleRef.current?.stop()
    handleRef.current = null
    setLiveRunning(false)
    setLiveError(null)
    setTrackEnded(false)
    setTrackInfo(null)
    setLevelDb(null)
    setLatencyMs(null)
    setDeviceLabel(null)
    ringRef.current.fill(0)
    ringPosRef.current = 0
  }, [])

  const startLive = useCallback(async () => {
    setLiveError(null)
    stopLive()
    let handle: GuitarInputHandle
    try {
      handle = await startGuitarInput(deviceId || undefined)
    } catch (e) {
      // 选中的设备被拔掉/换了（deviceId 失效）：清空选择后用默认设备重试一次。
      const gone =
        e instanceof DOMException &&
        (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')
      if (deviceId && gone) {
        setDeviceId('')
        try {
          handle = await startGuitarInput(undefined)
        } catch (e2) {
          setLiveError(formatInputError(e2))
          return
        }
      } else {
        setLiveError(formatInputError(e))
        return
      }
    }
    handleRef.current = handle
    setLiveRunning(true)
    setTrackEnded(false)
    const track = handle.stream.getAudioTracks()[0]
    const settings = track?.getSettings()
    if (track) {
      track.onended = () => {
        audioLog('input', 'track ended (device unplugged?)')
        setTrackEnded(true)
      }
    }
    const ctxHint = (state: AudioContextState) =>
      state === 'running' ? 'running' : `${state}（点一下页面唤醒）`
    setTrackInfo(
      `采样率 ${handle.sampleRate} Hz · 声道 ${settings?.channelCount ?? '?'} · ${track?.label || '未知设备'} · ctx ${ctxHint(handle.context.state)}`,
    )
    if (settings?.deviceId) setDeviceId(settings.deviceId)
    setLatencyMs(Math.round(handle.context.baseLatency * 1000))
    setDeviceLabel(track?.label || '未知设备')
    void refreshDevicesList()

    // 自动启动时上下文可能被浏览器暂停：页面任意点击/按键时唤醒一次。
    const resumeCtx = () => {
      void handle.context.resume().catch(() => undefined)
    }
    ctxResumeRef.current = resumeCtx
    window.addEventListener('pointerdown', resumeCtx)
    window.addEventListener('keydown', resumeCtx)
    resumeCtx()

    const analyser = handle.analyser
    const frame = frameRef.current
    const ring = ringRef.current
    let lastTs = 0
    let lastPitchAt = 0
    let lastRms = 0
    let lastCtxState = handle.context.state
    let lastResumeAt = 0
    let lastFreq = 0
    let committedMidi = -1
    let missCount = 0
    let lastMatchLog = ''
    const midiHistory: number[] = []
    audioLog('tuner', 'startLive', {
      sampleRate: handle.sampleRate,
      device: track?.label,
      deviceId: settings?.deviceId,
      ctxState: handle.context.state,
      noiseGate: noiseGateRef.current,
      harmonics: harmonicsRef.current,
      a4: a4Ref.current,
      mode: modeRef.current,
    })

    const draw = (now: number) => {
      rafRef.current = requestAnimationFrame(draw)
      const dtMs = lastTs === 0 ? 16 : Math.min(now - lastTs, 100)
      lastTs = now
      analyser.getFloatTimeDomainData(frame)
      if (handle.context.state !== lastCtxState) {
        lastCtxState = handle.context.state
        audioLog('input', 'ctx state changed', { state: lastCtxState })
        setTrackInfo(
          `采样率 ${handle.sampleRate} Hz · 声道 ${settings?.channelCount ?? '?'} · ${track?.label || '未知设备'} · ctx ${ctxHint(lastCtxState)}`,
        )
      }
      if (handle.context.state === 'suspended' && now - lastResumeAt > 1000) {
        lastResumeAt = now
        void handle.context.resume().catch(() => undefined)
      }
      const advance = Math.max(
        1,
        Math.min(frame.length, Math.round((dtMs / 1000) * handle.sampleRate)),
      )
      let pos = ringPosRef.current
      let sum = 0
      for (let i = frame.length - advance; i < frame.length; i++) {
        const v = frame[i] ?? 0
        ring[pos] = v
        pos = (pos + 1) % ring.length
        sum += v * v
      }
      ringPosRef.current = pos
      lastRms = Math.sqrt(sum / advance)

      // 10Hz 统一刷新 UI：电平 + 音高（更高的频率对读数没有意义，还拖累渲染）。
      if (now - lastPitchAt < 100) return
      lastPitchAt = now
      setLevelDb(lastRms > 0 ? 20 * Math.log10(lastRms) : -60)

      // 噪声门：开 = 真实门限，关 = 近乎不设限。
      const gate = noiseGateRef.current ? 0.01 : 0.0005
      if (lastRms < gate) {
        if (++missCount >= 3) {
          if (committedMidi !== -1) audioLog('tuner', 'gate closed -> note cleared', { rms: +lastRms.toFixed(5), gate })
          committedMidi = -1
          midiHistory.length = 0
          setResult(null)
        }
        return
      }

      // 自适应窗长：低音弦用更长窗口（准确度），高音弦更短（速度）。
      const windowSize = Math.min(
        frame.length,
        adaptiveWindowSize(handle.sampleRate, lastFreq || 82.4),
      )
      const minClarity = 1 - (sensitivityRef.current / 100) * 0.3
      const detected = detectPitch(
        frame.subarray(frame.length - windowSize),
        handle.sampleRate,
        minClarity,
      )
      if (!detected) {
        audioLog('pitch', 'no detection', { rms: +lastRms.toFixed(5), windowSize, minClarity: +minClarity.toFixed(2) })
        if (++missCount >= 3) {
          committedMidi = -1
          setResult(null)
        }
        return
      }
      missCount = 0
      lastFreq = detected.frequency
      audioLog('pitch', 'detected', {
        hz: +detected.frequency.toFixed(2),
        midi: detected.midi,
        note: detected.note,
        cents: detected.cents,
        clarity: +detected.clarity.toFixed(3),
        rms: +lastRms.toFixed(5),
        windowSize,
      })

      // 中值滤波 + 迟滞：最近 5 帧音级的中值出现 ≥3 次才切换，抑制八度/邻音闪烁。
      midiHistory.push(detected.midi)
      if (midiHistory.length > 5) midiHistory.shift()
      const sortedHist = [...midiHistory].sort((a, b) => a - b)
      const median = sortedHist[Math.floor(sortedHist.length / 2)]
      const prevCommitted = committedMidi
      if (midiHistory.filter((v) => v === median).length >= 3) committedMidi = median
      else if (committedMidi === -1) committedMidi = median
      if (committedMidi !== prevCommitted) {
        audioLog('tuner', 'committed note', { from: prevCommitted, to: committedMidi, history: [...midiHistory] })
      }

      if (detected.midi !== committedMidi) return

      const a4Now = a4Ref.current
      const targetsNow = targetsRef.current
      // 泛音模式：12 品泛音高八度，先折回基频再比对。
      const effFreq =
        harmonicsRef.current && detected.midi >= 12
          ? detected.frequency / 2
          : detected.frequency

      // 自动切换目标弦：只有进入某根弦 ±50 音分内才切换，避免弹别的音时乱跳。
      let nearestIdx = -1
      let nearestCents = Infinity
      for (let i = 0; i < targetsNow.length; i++) {
        const tf = midiToFrequency(targetsNow[i]) * (a4Now / 440)
        const c = 1200 * Math.log2(effFreq / tf)
        if (Math.abs(c) < Math.abs(nearestCents)) {
          nearestCents = c
          nearestIdx = i
        }
      }
      if (modeRef.current === 'auto' && nearestIdx >= 0 && Math.abs(nearestCents) <= 50) {
        detectedIdxRef.current = nearestIdx
        setDetectedIdx(nearestIdx)
      }

      // 指针永远相对“当前目标弦”判定：手动 = 选中弦，自动 = 最近匹配到的弦。
      const activeIdx = modeRef.current === 'manual' ? selectedIdxRef.current : detectedIdxRef.current
      const targetMidi = targetsNow[activeIdx]
      const targetHz = midiToFrequency(targetMidi) * (a4Now / 440)
      const cents = 1200 * Math.log2(effFreq / targetHz)

      const matchKey = `${activeIdx}:${Math.round(cents / 5)}`
      if (matchKey !== lastMatchLog) {
        lastMatchLog = matchKey
        audioLog('tuner', 'needle', {
          stringIdx: activeIdx,
          targetMidi,
          targetNote: frequencyToPitch(midiToFrequency(targetMidi)).note,
          targetHz: +targetHz.toFixed(2),
          cents: Math.round(cents),
          inTune: Math.abs(cents) <= 6,
          hz: +detected.frequency.toFixed(2),
          effHz: +effFreq.toFixed(2),
          nearestIdx,
          nearestCents: Math.round(nearestCents),
          harmonics: harmonicsRef.current,
          a4: a4Now,
        })
      }

      setResult({
        frequency: detected.frequency,
        midi: targetMidi,
        note: frequencyToPitch(midiToFrequency(targetMidi)).note,
        cents: Math.round(cents),
        clarity: detected.clarity,
      })
    }
    rafRef.current = requestAnimationFrame(draw)
  }, [deviceId, refreshDevicesList, stopLive])

  // 麦克风拔插时刷新设备列表；若当前流已断（被拔掉）自动重连默认设备。
  useEffect(() => {
    if (source !== 'real') return
    const onDeviceChange = () => {
      audioLog('input', 'devicechange')
      void refreshDevicesList()
      const track = handleRef.current?.stream.getAudioTracks()[0]
      if (!track || track.readyState === 'ended') {
        setTrackEnded(false)
        void startLive()
      }
    }
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
  }, [source, refreshDevicesList, startLive])

  // 进调音器页默认接真实声卡并自动开始监听（模拟只作切换备选）。
  const autoStartedRef = useRef(false)
  useEffect(() => {
    if (autoStartedRef.current) return
    autoStartedRef.current = true
    void startLive()
  }, [startLive])

  const targets = presetIdx === null ? STRINGS.map((s) => s.midi) : PRESETS[presetIdx].targets
  const activeIdx = mode === 'manual' ? selectedIdx : detectedIdx
  const inTune = result !== null && Math.abs(result.cents) <= 6
  const targetFreq = (idx: number) => midiToFrequency(targets[idx]) * (a4 / 440)

  // Mock input: cycle synthesized plucks through the same detection path
  // a real sound-card line input will use. Higher sensitivity lowers the
  // clarity threshold.
  useEffect(() => {
    if (source !== 'mock') return
    let step = 0
    const minClarity = 1 - (sensitivity / 100) * 0.3
    const run = () => {
      const idx = mode === 'manual' ? selectedIdx : step % STRINGS.length
      step++
      const drift = ((step * 37) % 13) - 6
      const freq = midiToFrequency(targets[idx]) * Math.pow(2, drift / 1200)
      const tone = pluckTone(freq, 0.6, SAMPLE_RATE)
      const detected = analyzeTone(tone, SAMPLE_RATE, { minClarity })
      setResult(detected)
      setSamples(tone.slice(1024, 1024 + 16384))
      setDetectedIdx(idx)
    }
    run()
    const timer = setInterval(run, CYCLE_MS)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, selectedIdx, presetIdx, sensitivity, source])

  const playReferenceTone = () => {
    playFrequency(targetFreq(activeIdx), 1.2)
  }

  const runBasicPitch = async () => {
    setBpBusy(true)
    setBpResult('加载模型中…')
    try {
      const total = Math.round(SAMPLE_RATE * 1.8)
      const mix = new Float32Array(total)
      ;[40, 47, 52, 55, 59, 64].forEach((midi, i) => {
        const tone = pluckTone(midiToFrequency(midi), 0.9, SAMPLE_RATE)
        const off = Math.round(i * 0.12 * SAMPLE_RATE)
        for (let j = 0; j < tone.length && off + j < total; j++) {
          mix[off + j] += tone[j] * 0.6
        }
      })
      let peak = 0
      for (const v of mix) peak = Math.max(peak, Math.abs(v))
      if (peak > 0.9) mix.forEach((v, i) => (mix[i] = (v * 0.9) / peak))

      const ac = new AudioContext()
      const buf = ac.createBuffer(1, mix.length, SAMPLE_RATE)
      buf.copyToChannel(mix, 0)
      await ac.close().catch(() => {})
      const offCtx = new OfflineAudioContext(1, Math.ceil(mix.length / 2), 22050)
      const src = offCtx.createBufferSource()
      src.buffer = buf
      src.connect(offCtx.destination)
      src.start()
      const mono = (await offCtx.startRendering()).getChannelData(0)

      const { BasicPitch, noteFramesToTime, outputToNotesPoly } =
        await import('@spotify/basic-pitch')
      const engine = new BasicPitch('/basic-pitch-model/model.json')
      const frames: number[][] = []
      const onsets: number[][] = []
      const contours: number[][] = []
      await engine.evaluateModel(
        mono,
        (f, o, c) => {
          frames.push(...f)
          onsets.push(...o)
          contours.push(...c)
        },
        (p) => setBpResult(`推理中… ${Math.round(p * 100)}%`),
      )
      const events = noteFramesToTime(outputToNotesPoly(frames, onsets, 0.5, 0.3, 5))
      const names = [...new Set(events.map((e) => frequencyToPitch(midiToFrequency(e.pitchMidi)).note))]
      setBpResult(
        events.length ? `识别到 ${events.length} 个音：${names.join(' · ')}` : '未识别到音符',
      )
    } catch (e) {
      setBpResult(`识别失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBpBusy(false)
    }
  }

  const resetTuning = () => {
    setA4(440)
    setPresetIdx(null)
    setSensitivity(75)
    setGain(55)
    setScaleMode('Standard')
  }

  return (
    <>
      <header className="relative z-30 flex flex-nowrap items-center gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800 lg:px-6">
        <p className="shrink-0 whitespace-nowrap text-sm">
          <span className="text-zinc-500">工作台 / </span>
          <span className="font-medium text-zinc-900 dark:text-white">智能调音器</span>
        </p>
        <span
          className={`flex min-w-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm whitespace-nowrap ${
            liveError || trackEnded
              ? 'border-red-500/40 bg-red-500/10 text-red-400'
              : liveRunning
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400'
          }`}
        >
          <span
            className={`size-2 shrink-0 rounded-full ${
              liveError || trackEnded
                ? 'bg-red-500'
                : liveRunning
                  ? 'bg-emerald-400'
                  : 'bg-zinc-400'
            }`}
            aria-hidden
          />
          <span className="truncate">
            {liveError
              ? `麦克风异常：${liveError}`
              : trackEnded
                ? '麦克风已断开（检查 USB 线）'
                : liveRunning
                  ? `麦克风在线 · ${deviceLabel ?? '声卡'}${levelDb !== null ? ` · 电平 ${levelDb <= -60 ? '-∞' : levelDb.toFixed(0)} dB` : ''}`
                  : devices.length === 0
                    ? '未检测到录音设备'
                    : '麦克风未连接'}
          </span>
        </span>
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setA4Open((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={a4Open}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-sm text-zinc-600 dark:text-zinc-300 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-800/70"
          >
            基准 A4:
            <span className="font-medium text-zinc-900 dark:text-white">{a4} Hz</span>
            <ChevronDown
              className={`size-3.5 text-zinc-500 transition-transform ${a4Open ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
          {a4Open && (
            <>
              <button
                type="button"
                aria-label="关闭基准音高菜单"
                className="fixed inset-0 z-10 cursor-default"
                onClick={() => setA4Open(false)}
              />
              <div
                role="listbox"
                aria-label="基准音高 A4"
                className="absolute right-0 z-20 mt-1.5 w-36 overflow-hidden rounded-xl border border-zinc-300 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 py-1.5 shadow-2xl shadow-black/60"
              >
                {[440, 442, 443, 445].map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="option"
                    aria-selected={v === a4}
                    onClick={() => {
                      setA4(v)
                      setA4Open(false)
                    }}
                    className={`flex w-full items-center justify-between px-3.5 py-2 text-sm transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800 ${
                      v === a4 ? 'font-medium text-zinc-900 dark:text-white' : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {v} Hz
                    {v === a4 && <Check className="size-4 text-violet-400" aria-hidden />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="relative hidden shrink-0 xl:block">
          <button
            type="button"
            onClick={() => setHeaderPresetOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={headerPresetOpen}
            className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-zinc-200 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/70"
          >
            {presetIdx === null ? '标准 EADGBE' : PRESETS[presetIdx].label}
            <ChevronDown
              className={`size-3.5 text-zinc-500 transition-transform ${headerPresetOpen ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
          {headerPresetOpen && (
            <>
              <button
                type="button"
                aria-label="关闭调弦预设菜单"
                className="fixed inset-0 z-10 cursor-default"
                onClick={() => setHeaderPresetOpen(false)}
              />
              <div
                role="listbox"
                aria-label="调弦预设"
                className="absolute left-0 z-20 mt-1.5 w-52 overflow-hidden rounded-xl border border-zinc-300 bg-white py-1.5 shadow-2xl shadow-black/30 dark:border-zinc-700/80 dark:bg-zinc-900 dark:shadow-black/60"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={presetIdx === null}
                  onClick={() => {
                    setPresetIdx(null)
                    setHeaderPresetOpen(false)
                  }}
                  className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-sm transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800 ${
                    presetIdx === null
                      ? 'font-medium text-zinc-900 dark:text-white'
                      : 'text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  标准 EADGBE（默认）
                  {presetIdx === null && <Check className="size-4 text-violet-400" aria-hidden />}
                </button>
                {PRESETS.map((preset, i) => (
                  <button
                    key={preset.label}
                    type="button"
                    role="option"
                    aria-selected={presetIdx === i}
                    onClick={() => {
                      setPresetIdx(i)
                      setHeaderPresetOpen(false)
                    }}
                    className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-sm transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800 ${
                      presetIdx === i
                        ? 'font-medium text-zinc-900 dark:text-white'
                        : 'text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {preset.label}
                    {presetIdx === i && <Check className="size-4 text-violet-400" aria-hidden />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 2xl:flex">
            <Timer className="size-4" aria-hidden />
            120 BPM · 4/4 拍
          </span>
          <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-orange-500/30 bg-orange-500/10 px-3 py-1.5 text-sm text-orange-300 2xl:flex">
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
        </span>
      </header>

      <main className="grid min-h-0 flex-1 gap-3 overflow-y-auto p-4 lg:p-5 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[minmax(0,1fr)] xl:overflow-visible">
        {/* Tuner panel */}
        <section className={`${panel} flex min-h-0 flex-col`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">
              智能吉他调音器 ·{' '}
              {mode === 'auto' ? '自动识别模式 (Auto Mode)' : '手动选弦模式 (Manual Mode)'}
            </h2>
            <div className="flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-0.5 text-sm">
              {(
                [
                  ['auto', '自动识别'],
                  ['manual', '手动选弦'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setMode(value)}
                  className={`rounded-md px-3 py-1 ${
                    mode === value ? 'bg-zinc-300 dark:bg-zinc-700 text-zinc-900 dark:text-white' : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1">
            <TunerGauge result={result} />
          </div>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {STRINGS.map((s, i) => (
              <button
                key={s.name}
                type="button"
                onClick={() => {
                  setMode('manual')
                  setSelectedIdx(i)
                }}
                className={`rounded-lg border px-2 py-2 text-center ${
                  i === activeIdx
                    ? 'border-violet-500/70 bg-violet-600 text-white'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800/70'
                }`}
              >
                <span className="block text-sm font-medium">
                  {s.no}弦 | {frequencyToPitch(midiToFrequency(targets[i])).note}
                </span>
                <span className={`block text-[11px] ${i === activeIdx ? 'text-violet-200' : 'text-zinc-500'}`}>
                  {targetFreq(i).toFixed(1)}Hz
                </span>
              </button>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
            <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => {
                  stopLive()
                  setSource('mock')
                }}
                className={`rounded-md px-2.5 py-1 ${source === 'mock' ? 'bg-zinc-300 font-medium text-zinc-900 dark:bg-zinc-700 dark:text-white' : 'text-zinc-500 dark:text-zinc-400'}`}
              >
                模拟输入
              </button>
              <button
                type="button"
                onClick={() => setSource('real')}
                className={`rounded-md px-2.5 py-1 ${source === 'real' ? 'bg-zinc-300 font-medium text-zinc-900 dark:bg-zinc-700 dark:text-white' : 'text-zinc-500 dark:text-zinc-400'}`}
              >
                声卡输入
              </button>
            </div>
            <select
              value={deviceId}
              disabled={source !== 'real' || liveRunning}
              onChange={(e) => setDeviceId(e.target.value)}
              aria-label="音频输入设备"
              className="min-w-44 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm dark:border-zinc-800 dark:bg-zinc-900 disabled:opacity-50"
            >
              <option value="">默认音频输入设备</option>
              {devices.map((d, i) => (
                <option key={`${d.deviceId}-${i}`} value={d.deviceId}>
                  {d.label || `音频输入 ${i + 1}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void refreshDevicesList()}
              disabled={source !== 'real'}
              className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800"
            >
              <RefreshCw className="size-3.5" aria-hidden />
              刷新设备
            </button>
            {liveRunning ? (
              <button
                type="button"
                onClick={stopLive}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-red-500"
              >
                停止监听
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startLive()}
                disabled={source !== 'real'}
                className="rounded-lg bg-violet-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50"
              >
                开始监听（声卡）
              </button>
            )}
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {liveRunning
                ? (trackInfo ?? '采集中…')
                : source === 'real'
                  ? '选声卡设备后点开始监听，拨弦看指针和波形'
                  : '模拟模式：合成音演示，点「声卡输入」接真实吉他'}
            </span>
          </div>
          {liveError && (
            <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-500">
              {liveError}
            </p>
          )}

          {source === 'real' ? (
            <LiveWaveform ring={ringRef.current} ringPos={ringPosRef} />
          ) : (
            <InputWaveform samples={samples} gain={gain} />
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <button
              type="button"
              onClick={playReferenceTone}
              className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-left hover:bg-zinc-200 dark:hover:bg-zinc-800/70"
            >
              <Volume2 className="size-4 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden />
              <span className="text-sm">
                听音模式
                <span className="block text-[11px] text-zinc-500">Play Reference Tone</span>
              </span>
            </button>
            <button
              type="button"
              onClick={resetTuning}
              className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-left hover:bg-zinc-200 dark:hover:bg-zinc-800/70"
            >
              <RotateCcw className="size-4 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden />
              <span className="text-sm">重调基准</span>
            </button>
            <label className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2">
              <SlidersHorizontal className="size-4 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden />
              <span className="min-w-0 flex-1 text-sm">
                灵敏度调节
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={sensitivity}
                  onChange={(e) => setSensitivity(Number(e.target.value))}
                  className="mt-1 w-full accent-violet-500"
                  aria-label="灵敏度调节"
                />
              </span>
              <span className="text-sm text-zinc-600 dark:text-zinc-300">{sensitivity}%</span>
            </label>
            <button
              type="button"
              onClick={() => setNoiseGate((v) => !v)}
              className="flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-2 text-left hover:bg-zinc-200 dark:hover:bg-zinc-800/70"
            >
              <AudioLines className="size-4 shrink-0 text-zinc-500 dark:text-zinc-400" aria-hidden />
              <span className="text-sm">
                环境降噪
                <span className="block text-[11px] text-zinc-500">
                  Noise Gate: {noiseGate ? 'On' : 'Off'}
                </span>
              </span>
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-zinc-200 dark:border-zinc-800 pt-3 text-xs text-zinc-500 dark:text-zinc-400">
            <label className="flex items-center gap-2">
              输入增幅度：
              <input
                type="range"
                min={0}
                max={100}
                value={gain}
                onChange={(e) => setGain(Number(e.target.value))}
                className="w-20 accent-emerald-500"
                aria-label="输入增幅度"
              />
            </label>
            <span>音频延迟：{latencyMs !== null ? `${latencyMs} ms` : '-- ms'}</span>
            <button
              type="button"
              onClick={playReferenceTone}
              className="flex items-center gap-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 py-1 hover:bg-zinc-200 dark:hover:bg-zinc-800"
            >
              <Volume2 className="size-3.5" aria-hidden />
              参考音
            </button>
            <span className="ml-auto flex items-center gap-1.5">
              音高刻度模式：
              {['Standard', 'Chromatic', 'Strobe'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setScaleMode(m)}
                  className={`rounded-md px-1.5 py-1 text-[11px] ${
                    scaleMode === m ? 'bg-zinc-300 dark:bg-zinc-700 text-zinc-900 dark:text-white' : 'border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'
                  }`}
                >
                  {m}
                </button>
              ))}
            </span>
          </div>
        </section>

        {/* Right column */}
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <HeadstockGuide
            stringIdx={activeIdx}
            noteName={frequencyToPitch(midiToFrequency(targets[activeIdx])).note}
            inTune={inTune}
          />

          <section className={panel}>
            <h2 className="font-semibold">调音工具与预设</h2>
            <div className="relative mt-3">
              <button
                type="button"
                onClick={() => setPresetOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={presetOpen}
                className="flex w-full items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2 text-left text-sm text-zinc-800 transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700"
              >
                <span>
                  {presetIdx === null ? '标准 EADGBE（默认）' : PRESETS[presetIdx].label}
                </span>
                <ChevronDown
                  className={`size-4 text-zinc-500 transition-transform ${presetOpen ? 'rotate-180' : ''}`}
                  aria-hidden
                />
              </button>
              {presetOpen && (
                <>
                  <button
                    type="button"
                    aria-label="关闭调弦预设菜单"
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setPresetOpen(false)}
                  />
                  <div
                    role="listbox"
                    aria-label="调弦预设"
                    className="absolute left-0 right-0 z-20 mt-1.5 overflow-hidden rounded-xl border border-zinc-300 bg-white py-1.5 shadow-2xl shadow-black/30 dark:border-zinc-700/80 dark:bg-zinc-900 dark:shadow-black/60"
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={presetIdx === null}
                      onClick={() => {
                        setPresetIdx(null)
                        setPresetOpen(false)
                      }}
                      className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-sm transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800 ${
                        presetIdx === null
                          ? 'font-medium text-zinc-900 dark:text-white'
                          : 'text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      标准 EADGBE（默认）
                      {presetIdx === null && (
                        <Check className="size-4 text-violet-400" aria-hidden />
                      )}
                    </button>
                    {PRESETS.map((preset, i) => (
                      <button
                        key={preset.label}
                        type="button"
                        role="option"
                        aria-selected={presetIdx === i}
                        onClick={() => {
                          setPresetIdx(i)
                          setPresetOpen(false)
                        }}
                        className={`flex w-full items-center justify-between px-3.5 py-2 text-left text-sm transition-colors hover:bg-zinc-200 dark:hover:bg-zinc-800 ${
                          presetIdx === i
                            ? 'font-medium text-zinc-900 dark:text-white'
                            : 'text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {preset.label}
                        {presetIdx === i && (
                          <Check className="size-4 text-violet-400" aria-hidden />
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setHarmonics((v) => !v)}
              className="mt-3 flex w-full items-center justify-between text-sm text-zinc-600 dark:text-zinc-300"
            >
              <span>泛音调音（Harmonics 12th fret）</span>
              <span
                className={`relative h-5 w-9 rounded-full transition-colors ${harmonics ? 'bg-violet-600' : 'bg-zinc-300 dark:bg-zinc-700'}`}
              >
                <span
                  className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${harmonics ? 'left-4.5' : 'left-0.5'}`}
                />
              </span>
            </button>
            <p className="mt-4 flex items-center gap-1.5 text-sm text-zinc-500 dark:text-zinc-400">
              <CheckCircle2 className="size-4 text-emerald-400" aria-hidden />
              弦衰张力评估：<span className="text-emerald-300">正常</span>
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-zinc-500 dark:text-zinc-400">
              <CheckCircle2 className="size-4 text-emerald-400" aria-hidden />
              近期调音稳定性：<span className="text-emerald-300">良好</span>
            </p>
          </section>

          <section className={panel}>
            <h2 className="font-semibold">多音识别实验 · Basic Pitch</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              合成 Em 琶音（六根弦交叠共鸣）送入 Spotify Basic Pitch，验证复音识别。
            </p>
            <button
              type="button"
              onClick={() => void runBasicPitch()}
              disabled={bpBusy}
              className="mt-3 w-full rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-60"
            >
              {bpBusy ? '识别中…' : '运行识别测试'}
            </button>
            {bpResult && (
              <p className="mt-2 break-words text-sm text-zinc-600 dark:text-zinc-300">
                {bpResult}
              </p>
            )}
          </section>
        </div>
      </main>
    </>
  )
}

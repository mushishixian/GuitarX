import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  AudioWaveform,
  Cable,
  Mic,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Volume2,
} from 'lucide-react'

import {
  listAudioInputs,
  startGuitarInput,
  type AudioInputDevice,
  type GuitarInputHandle,
} from '@/audio/input'
import { detectPitch, type PitchResult } from '@/audio/pitch'
import {
  clearDefaultInputDevice,
  formatMissingDefaultMicError,
  loadAudioPrefs,
  saveAudioPref,
  saveDefaultInputDevice,
} from '@/beginner/storage'
import AppSelect from '@/components/AppSelect'
import PickupCalibrationWizard from '@/components/PickupCalibrationWizard'
import type { PickupCalibrationProfile } from '@/audio/pickupCalibration'
import { loadCachedPickupProfile, loadPickupProfile } from '@/db/pickupProfileDb'

const OPEN_STRINGS = [
  { midi: 40, label: '6弦 E2' },
  { midi: 45, label: '5弦 A2' },
  { midi: 50, label: '4弦 D3' },
  { midi: 55, label: '3弦 G3' },
  { midi: 59, label: '2弦 B3' },
  { midi: 64, label: '1弦 E4' },
] as const

const HARDWARE_CHECKLIST = [
  'Windows「设置 → 声音 → 输入」已选外置声卡，拨弦时系统电平条在动。',
  '吉他接声卡 Hi-Z / INST 输入（电吉他开 INST），48V 幻象电源关闭。',
  '增益调到峰值约 −12 dB：电平以绿为主、偶尔到黄，不要出现 CLIP。',
  '若波形不动：多半是接错声道（吉他只在单声道）或选错设备，点「刷新设备」换一个再试。',
  '关闭占用声卡的 DAW / 会议软件，避免设备被独占。',
  '如采集不到声音，请确认 Windows 麦克风隐私权限已开启并允许本应用访问。',
] as const

const SILENCE_RMS = 0.005
const RING_SIZE = 8192
const WAVE_DISPLAY = 4096

const panel = 'rounded-xl border border-[var(--border)] bg-[var(--panel)]'

interface Level {
  rms: number
  peak: number
  dbfs: number
}

function formatError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError') {
      return '浏览器未授权麦克风权限：请点浏览器地址栏左侧的图标允许麦克风，然后重试。'
    }
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') {
      return '未找到所选音频设备：请点「刷新设备」重新枚举后重试。'
    }
    if (e.name === 'NotReadableError') {
      return '设备无法读取，可能被其他程序占用：请关闭占用声卡的 DAW / 会议软件后重试。'
    }
  }
  return e instanceof Error ? e.message : String(e)
}

/** Cents needle gauge, -50..+50 mapped to -75..+75 degrees. */
function PitchGauge({ pitch }: { pitch: PitchResult | null }) {
  const cx = 100
  const cy = 96
  const cents = pitch ? Math.max(-50, Math.min(50, pitch.cents)) : 0
  const inTune = pitch !== null && Math.abs(pitch.cents) <= 6
  const needleColor = inTune ? '#34d399' : 'var(--gauge-needle)'
  const point = (value: number, r: number) => {
    const a = (((value * 1.5 - 90) * Math.PI) / 180) as number
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  }
  const arcPath = (from: number, to: number, r: number) => {
    const [x1, y1] = point(from, r)
    const [x2, y2] = point(to, r)
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`
  }
  return (
    <svg viewBox="0 0 200 112" className="mx-auto h-20 w-full max-w-[170px]" aria-hidden>
      <circle cx={cx} cy={cy} r={54} fill="var(--gauge-bg)" stroke="var(--gauge-border)" />
      <path
        d={arcPath(-50, 50, 70)}
        fill="none"
        stroke="var(--gauge-border)"
        strokeWidth="4"
        strokeLinecap="round"
        opacity="0.7"
      />
      <path
        d={arcPath(-6, 6, 70)}
        fill="none"
        stroke="#34d399"
        strokeWidth="5"
        strokeLinecap="round"
        opacity={pitch ? 0.95 : 0.35}
      />
      {Array.from({ length: 11 }, (_, i) => -50 + i * 10).map((v) => {
        const [x1, y1] = point(v, 66)
        const [x2, y2] = point(v, 76)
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
      <text x={point(-50, 86)[0]} y={point(-50, 86)[1] + 3} textAnchor="middle" fontSize="8" fill="var(--gauge-label)">
        -50
      </text>
      <text x={cx} y={point(0, 86)[1] + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#34d399">
        0
      </text>
      <text x={point(50, 86)[0]} y={point(50, 86)[1] + 3} textAnchor="middle" fontSize="8" fill="var(--gauge-label)">
        +50
      </text>
      <g
        transform={`rotate(${cents * 1.5} ${cx} ${cy})`}
        style={{
          transition: 'transform 90ms linear',
          filter: inTune ? 'drop-shadow(0 0 4px rgba(52,211,153,0.55))' : undefined,
        }}
      >
        <polygon
          points={`${cx - 3.2},${cy - 6} ${cx + 3.2},${cy - 6} ${cx},${cy - 62}`}
          fill={needleColor}
        />
        <line x1={cx} y1={cy + 10} x2={cx} y2={cy - 6} stroke={needleColor} strokeWidth="2.5" />
      </g>
      <circle cx={cx} cy={cy} r="7" fill={needleColor} opacity="0.18" />
      <circle cx={cx} cy={cy} r="4" fill="var(--gauge-label)" />
    </svg>
  )
}

export default function AudioDebugPage() {
  const prefs = useMemo(() => loadAudioPrefs(), [])
  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [selectedId, setSelectedId] = useState(prefs.defaultDeviceId || prefs.deviceId)
  const [defaultDeviceId, setDefaultDeviceId] = useState(prefs.defaultDeviceId)
  const [defaultDeviceLabel, setDefaultDeviceLabel] = useState(prefs.defaultDeviceLabel)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [level, setLevel] = useState<Level | null>(null)
  const [pitch, setPitch] = useState<PitchResult | null>(null)
  const [sensitivity, setSensitivity] = useState(75)
  const [trackInfo, setTrackInfo] = useState<string | null>(null)
  const [pickupProfile, setPickupProfile] = useState<PickupCalibrationProfile | null>(
    () => loadCachedPickupProfile(),
  )
  const [inputDeviceLabel, setInputDeviceLabel] = useState('')

  const captureGenRef = useRef(0)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const specRef = useRef<HTMLCanvasElement | null>(null)
  const meterBarRef = useRef<HTMLDivElement | null>(null)
  const meterTextRef = useRef<HTMLSpanElement | null>(null)
  const handleRef = useRef<GuitarInputHandle | null>(null)
  const frameRef = useRef<Float32Array<ArrayBuffer>>(new Float32Array(8192))
  const freqRef = useRef<Float32Array<ArrayBuffer> | null>(null)
  const ringRef = useRef<Float32Array>(new Float32Array(RING_SIZE))
  const ringPosRef = useRef(0)
  const sensitivityRef = useRef(sensitivity)
  const rafRef = useRef(0)

  const refreshDevices = useCallback(async () => {
    try {
      setDevices(await listAudioInputs())
    } catch {
      // enumerateDevices 不可用时保持空列表，由开始采集时的错误提示兜底。
    }
  }, [])

  useEffect(() => {
    sensitivityRef.current = sensitivity
  }, [sensitivity])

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
    let cancelled = false
    listAudioInputs()
      .then((d) => {
        if (!cancelled) setDevices(d)
      })
      .catch(() => {})
    const onChange = () => void refreshDevices()
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange)
    return () => {
      cancelled = true
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange)
      cancelAnimationFrame(rafRef.current)
      handleRef.current?.stop()
      handleRef.current = null
    }
  }, [refreshDevices])

  const stopCapture = useCallback(() => {
    captureGenRef.current++
    cancelAnimationFrame(rafRef.current)
    handleRef.current?.stop()
    handleRef.current = null
    setRunning(false)
    setLevel(null)
    setPitch(null)
    if (meterBarRef.current) meterBarRef.current.style.width = '0%'
    if (meterTextRef.current) meterTextRef.current.textContent = ''
    ringRef.current.fill(0)
    ringPosRef.current = 0
    for (const ref of [canvasRef, specRef]) {
      const c = ref.current
      if (c) c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    }
  }, [])

  const startCapture = useCallback(async (devOverride?: string): Promise<GuitarInputHandle | null> => {
    setError(null)
    stopCapture()
    const gen = captureGenRef.current
    const targetDev = devOverride !== undefined ? devOverride : (selectedId || defaultDeviceId)
    let handle: GuitarInputHandle
    try {
      handle = await startGuitarInput(targetDev || undefined, {
        channelMode: prefs.channelMode,
        gain: prefs.gain,
        highPassHz: 60,
        enableWorklet: true,
      })
    } catch (e) {
      if (gen !== captureGenRef.current) return null
      const gone =
        e instanceof DOMException &&
        (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')
      if (gone && defaultDeviceId && targetDev === defaultDeviceId) {
        setError(formatMissingDefaultMicError(defaultDeviceLabel))
        return null
      }
      setError(formatError(e))
      return null
    }
    if (gen !== captureGenRef.current) {
      handle.stop()
      return null
    }
    handleRef.current = handle
    setRunning(true)

    const track = handle.stream.getAudioTracks()[0]
    setInputDeviceLabel(track?.label ?? '')
    const settings = track?.getSettings()
    setTrackInfo(
      `采样率 ${handle.sampleRate} Hz · 声道 ${settings?.channelCount ?? '?'} · 设备 ${track?.label || '未知'} · ctx ${handle.context.state}`,
    )
    if (settings?.deviceId) {
      setSelectedId(settings.deviceId)
      saveAudioPref('device', settings.deviceId)
    }
    if (targetDev && targetDev === defaultDeviceId && track?.label && track.label !== defaultDeviceLabel) {
      setDefaultDeviceLabel(track.label)
      saveDefaultInputDevice(defaultDeviceId, track.label)
    }
    // 拿到权限后标签才会变成真实设备名，重新枚举刷新下拉显示。
    void refreshDevices()

    const analyser = handle.analyser
    const frame = frameRef.current
    if (!freqRef.current || freqRef.current.length !== analyser.frequencyBinCount) {
      freqRef.current = new Float32Array(new ArrayBuffer(analyser.frequencyBinCount * 4))
    }
    const freqData = freqRef.current
    const ring = ringRef.current
    let lastTs = 0
    let lastLevelAt = 0
    let lastPitchAt = 0
    let lastRms = 0

    const sizeCanvas = (c: HTMLCanvasElement | null) => {
      if (!c) return
      const dpr = window.devicePixelRatio || 1
      const w = Math.round(c.clientWidth * dpr)
      const h = Math.round(c.clientHeight * dpr)
      if (w > 0 && h > 0 && (c.width !== w || c.height !== h)) {
        c.width = w
        c.height = h
      }
    }

    const draw = (now: number) => {
      rafRef.current = requestAnimationFrame(draw)
      const dtMs = lastTs === 0 ? 16 : Math.min(now - lastTs, 100)
      lastTs = now
      analyser.getFloatTimeDomainData(frame)

      // 把分析器窗口里最新的一段追加进环形缓冲，波形随真实时间滚动。
      const advance = Math.max(
        1,
        Math.min(frame.length, Math.round((dtMs / 1000) * handle.sampleRate)),
      )
      let pos = ringPosRef.current
      for (let i = frame.length - advance; i < frame.length; i++) {
        ring[pos] = frame[i] ?? 0
        pos = (pos + 1) % RING_SIZE
      }
      ringPosRef.current = pos

      // 逐帧电平：直接写 DOM，不走 React 状态（避免 10Hz 刷新带来的滞后感）。
      let peak = 0
      let sum = 0
      for (let i = frame.length - advance; i < frame.length; i++) {
        const v = Math.abs(frame[i] ?? 0)
        peak = Math.max(peak, v)
        sum += v * v
      }
      const rms = Math.sqrt(sum / advance)
      lastRms = rms
      const db = peak > 0 ? 20 * Math.log10(peak) : -60
      const pct = Math.max(0, Math.min(100, ((db + 50) / 50) * 100))
      if (meterBarRef.current) {
        meterBarRef.current.style.width = `${pct.toFixed(1)}%`
        meterBarRef.current.style.background =
          peak > 0.99
            ? '#ef4444'
            : 'linear-gradient(90deg, #10b981 0%, #34d399 55%, #facc15 78%, #f97316 92%, #ef4444 100%)'
        const trackW = meterBarRef.current.parentElement?.clientWidth ?? 0
        meterBarRef.current.style.backgroundSize = trackW > 0 ? `${trackW}px 100%` : '100% 100%'
        meterBarRef.current.style.backgroundRepeat = 'no-repeat'
      }
      if (meterTextRef.current && now - lastLevelAt >= 100) {
        meterTextRef.current.textContent = `${db <= -60 ? '-∞' : db.toFixed(1)} dB`
      }

      // 数值读数仍走状态刷新（10Hz 足够看数字）。
      if (now - lastLevelAt >= 100) {
        lastLevelAt = now
        setLevel({ rms, peak, dbfs: rms > 0 ? 20 * Math.log10(rms) : -Infinity })
      }

      // 滚动波形：画环形缓冲里最近 WAVE_DISPLAY 个采样。
      const canvas = canvasRef.current
      sizeCanvas(canvas)
      if (canvas && canvas.width > 0) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const dpr = window.devicePixelRatio || 1
          ctx.clearRect(0, 0, canvas.width, canvas.height)
          const bgGrad = ctx.createLinearGradient(0, 0, 0, canvas.height)
          bgGrad.addColorStop(0, 'rgba(52,211,153,0.08)')
          bgGrad.addColorStop(0.5, 'rgba(52,211,153,0.02)')
          bgGrad.addColorStop(1, 'rgba(56,189,248,0.07)')
          ctx.fillStyle = bgGrad
          ctx.fillRect(0, 0, canvas.width, canvas.height)
          // 示波器坐标网格：竖线 12 格、横线 6 格，中心线稍亮。
          ctx.lineWidth = 1
          for (let i = 1; i < 12; i++) {
            ctx.strokeStyle = 'rgba(148,163,184,0.12)'
            ctx.beginPath()
            ctx.moveTo((canvas.width / 12) * i, 0)
            ctx.lineTo((canvas.width / 12) * i, canvas.height)
            ctx.stroke()
          }
          for (let i = 1; i < 6; i++) {
            ctx.strokeStyle =
              i === 3 ? 'rgba(148,163,184,0.35)' : 'rgba(148,163,184,0.12)'
            ctx.beginPath()
            ctx.moveTo(0, (canvas.height / 6) * i)
            ctx.lineTo(canvas.width, (canvas.height / 6) * i)
            ctx.stroke()
          }
          const startIdx = (pos - WAVE_DISPLAY + RING_SIZE * 2) % RING_SIZE
          const midY = canvas.height / 2
          const pointsY: number[] = []
          for (let x = 0; x < canvas.width; x++) {
            const idx = Math.floor((x / canvas.width) * WAVE_DISPLAY)
            const v = ring[(startIdx + idx) % RING_SIZE] ?? 0
            pointsY.push(midY - v * midY * 0.95)
          }
          // 波形下方半透明渐变填充。
          const fillGrad = ctx.createLinearGradient(0, 0, 0, canvas.height)
          fillGrad.addColorStop(0, 'rgba(52,211,153,0.32)')
          fillGrad.addColorStop(0.5, 'rgba(52,211,153,0.10)')
          fillGrad.addColorStop(1, 'rgba(56,189,248,0.04)')
          ctx.fillStyle = fillGrad
          ctx.beginPath()
          pointsY.forEach((y, x) => {
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          })
          ctx.lineTo(canvas.width - 1, canvas.height)
          ctx.lineTo(0, canvas.height)
          ctx.closePath()
          ctx.fill()
          // 发光渐变波形线。
          const lineGrad = ctx.createLinearGradient(0, 0, canvas.width, 0)
          lineGrad.addColorStop(0, '#34d399')
          lineGrad.addColorStop(0.55, '#2dd4bf')
          lineGrad.addColorStop(1, '#38bdf8')
          ctx.strokeStyle = lineGrad
          ctx.lineWidth = Math.max(1.25, dpr * 1.25)
          ctx.shadowColor = 'rgba(52,211,153,0.55)'
          ctx.shadowBlur = 8 * dpr
          ctx.beginPath()
          pointsY.forEach((y, x) => {
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          })
          ctx.stroke()
          ctx.shadowBlur = 0
        }
      }

      // 频谱小条：对数分布，纯视觉反馈。
      const spec = specRef.current
      sizeCanvas(spec)
      if (spec && spec.width > 0) {
        const ctx = spec.getContext('2d')
        if (ctx) {
          analyser.getFloatFrequencyData(freqData)
          ctx.clearRect(0, 0, spec.width, spec.height)
          ctx.strokeStyle = 'rgba(148,163,184,0.15)'
          ctx.lineWidth = 1
          for (let i = 1; i < 4; i++) {
            ctx.beginPath()
            ctx.moveTo(0, (spec.height / 4) * i)
            ctx.lineTo(spec.width, (spec.height / 4) * i)
            ctx.stroke()
          }
          const bars = 48
          const w = spec.width / bars
          const specGrad = ctx.createLinearGradient(0, 0, spec.width, 0)
          specGrad.addColorStop(0, '#10b981')
          specGrad.addColorStop(0.42, '#0ea5e9')
          specGrad.addColorStop(0.72, '#8b5cf6')
          specGrad.addColorStop(1, '#f59e0b')
          ctx.fillStyle = specGrad
          for (let b = 0; b < bars; b++) {
            const lo = Math.floor(Math.pow(b + 1, 1.6) * 2)
            const hi = Math.max(lo + 1, Math.floor(Math.pow(b + 2, 1.6) * 2))
            let m = -Infinity
            for (let i = lo; i < hi && i < freqData.length; i++) {
              m = Math.max(m, freqData[i] ?? -Infinity)
            }
            const hFrac = Math.max(0, Math.min(1, (m + 100) / 70))
            const bh = hFrac * spec.height
            ctx.fillRect(b * w + 1, spec.height - bh, Math.max(1, w - 2), bh)
          }
        }
      }

      if (now - lastPitchAt >= 60) {
        lastPitchAt = now
        if (lastRms < SILENCE_RMS) {
          setPitch(null)
          return
        }
        const minClarity = 1 - (sensitivityRef.current / 100) * 0.3
        setPitch(detectPitch(frame.slice(), handle.sampleRate, minClarity))
      }
    }
    rafRef.current = requestAnimationFrame(draw)
    return handle
  }, [prefs, selectedId, defaultDeviceId, defaultDeviceLabel, refreshDevices, stopCapture])

  const nearestString = pitch
    ? (OPEN_STRINGS.find((s) => s.midi === pitch.midi)?.label ?? '—（非空弦音）')
    : '—'
  const clipped = (level?.peak ?? 0) > 0.99
  const defaultDeviceMissing = Boolean(
    defaultDeviceId && !devices.some((d) => d.deviceId === defaultDeviceId),
  )
  const selectedDeviceIdx = devices.findIndex((d) => d.deviceId === selectedId)
  const selectedDeviceLabel = selectedId
    ? selectedDeviceIdx >= 0
      ? devices[selectedDeviceIdx]?.label || `音频输入 ${selectedDeviceIdx + 1}`
      : selectedId === defaultDeviceId
        ? defaultDeviceLabel || '默认麦克风'
        : '音频输入'
    : ''
  const currentDeviceShort = running && inputDeviceLabel ? inputDeviceLabel : selectedDeviceLabel
  const centsState = !pitch
    ? null
    : Math.abs(pitch.cents) <= 6
      ? {
          label: '按准',
          className: 'text-emerald-600 dark:text-emerald-300',
        }
      : pitch.cents < 0
        ? { label: '偏低', className: 'text-rose-500 dark:text-rose-300' }
        : { label: '偏高', className: 'text-amber-600 dark:text-amber-300' }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
          <AudioWaveform className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-[var(--text)] dark:text-white">
            声卡信号调试与校准
          </h1>
          <p className="text-xs text-[var(--faint)]">
            实时监测波形、频谱、电平与拾音器自校准
          </p>
        </div>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {currentDeviceShort && (
            <span
              className="hidden max-w-44 items-center gap-1.5 truncate rounded-full border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1 text-xs text-[var(--muted)] sm:inline-flex"
              title={currentDeviceShort}
            >
              <Mic className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{currentDeviceShort}</span>
            </span>
          )}
          <span
            className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
              running
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                : 'border-[var(--border)] bg-[var(--panel)] text-[var(--faint)]'
            }`}
          >
            <span className="relative flex size-2" aria-hidden>
              {running && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              )}
              <span
                className={`relative inline-flex size-2 rounded-full ${
                  running ? 'bg-emerald-500' : 'border border-zinc-400 bg-transparent'
                }`}
              />
            </span>
            <Cable className="size-4" aria-hidden />
            {running ? '实时采集中' : '待机'}
          </span>
        </span>
      </header>

      <main className="grid min-h-0 flex-1 gap-3 overflow-hidden max-xl:overflow-y-auto p-3 lg:p-4 xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="flex min-h-0 flex-col gap-3">
          <section className={`${panel} shrink-0 p-3.5`}>
            <div className="flex items-center gap-2.5">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
                <Mic className="size-4" aria-hidden />
              </span>
              <div>
                <h2 className="font-semibold">设备与采集</h2>
                <p className="text-xs text-[var(--faint)]">选择输入设备并固定默认麦克风</p>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <AppSelect
                value={selectedId}
                options={[
                  { value: '', label: '默认音频输入设备' },
                  ...(defaultDeviceMissing
                    ? [
                        {
                          value: defaultDeviceId,
                          label: `${defaultDeviceLabel || '默认麦克风'}（未连接）`,
                          description: '已设为固定默认麦克风',
                          disabled: false,
                        },
                      ]
                    : []),
                  ...devices.map((d, i) => ({
                    value: d.deviceId,
                    label: d.label || `音频输入 ${i + 1}`,
                    description:
                      d.deviceId === defaultDeviceId ? '已设为固定默认麦克风' : undefined,
                  })),
                ]}
                disabled={running}
                onChange={(v) => {
                  setSelectedId(v)
                  saveAudioPref('device', v)
                }}
                ariaLabel="音频输入设备"
                size="md"
                className="min-w-56 flex-1"
              />
              {selectedId && selectedId !== defaultDeviceId && (
                <button
                  type="button"
                  onClick={() => {
                    setDefaultDeviceId(selectedId)
                    setDefaultDeviceLabel(selectedDeviceLabel)
                    saveDefaultInputDevice(selectedId, selectedDeviceLabel)
                  }}
                  title="将当前麦克风设为固定默认麦克风（之后找不到会直接报错，不会静默回退）"
                  className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))]"
                >
                  设为默认
                </button>
              )}
              {selectedId && selectedId === defaultDeviceId && (
                <button
                  type="button"
                  onClick={() => {
                    setDefaultDeviceId('')
                    setDefaultDeviceLabel('')
                    clearDefaultInputDevice()
                  }}
                  title="点击取消固定默认麦克风"
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-600 dark:text-emerald-300"
                >
                  已设为默认 ×
                </button>
              )}
              {!selectedId && defaultDeviceId && (
                <>
                  <span className="text-xs text-[var(--faint)]">默认未启用</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDefaultDeviceId('')
                      setDefaultDeviceLabel('')
                      clearDefaultInputDevice()
                    }}
                    title="取消已固定的默认麦克风"
                    className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--muted)] hover:text-red-500"
                  >
                    取消默认
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void refreshDevices()}
                className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm hover:bg-[var(--sunken)]   dark:hover:bg-[var(--sunken)]"
              >
                <RefreshCw className="size-4" aria-hidden />
                刷新设备
              </button>
              {running ? (
                <button
                  type="button"
                  onClick={stopCapture}
                  className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500"
                >
                  <Square className="size-4" aria-hidden />
                  停止
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCapture()}
                  className="flex items-center gap-1.5 rounded-lg bg-[rgb(var(--acc))] px-4 py-2 text-sm font-medium text-white hover:bg-[rgb(var(--acc))]"
                >
                  <Play className="size-4" aria-hidden />
                  开始采集
                </button>
              )}
            </div>
            {defaultDeviceId && (
              <p
                className={`mt-2 flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                  defaultDeviceMissing
                    ? 'border-red-500/30 bg-red-500/5 text-red-600 dark:text-red-300'
                    : 'border-emerald-500/25 bg-emerald-500/5 text-[var(--muted)]'
                }`}
              >
                <Mic className="size-3.5 shrink-0" aria-hidden />
                <span>
                  固定默认麦克风：{defaultDeviceLabel || '默认麦克风'}
                  {defaultDeviceMissing ? '（未连接，启动时将直接报错）' : ''}
                  {selectedId && selectedId !== defaultDeviceId
                    ? ' · 当前临时使用其他设备，不会覆盖默认'
                    : ''}
                  。找不到时不会静默回退到系统默认。
                </span>
              </p>
            )}
            {trackInfo && running && (
              <p className="mt-1.5 text-xs text-[var(--faint)]">{trackInfo}</p>
            )}
            {error && (
              <p className="mt-2 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-500">
                {error}
              </p>
            )}
            <label className="mt-2 flex items-center gap-3 text-xs">
              <span className="flex shrink-0 items-center gap-1.5 text-[var(--muted)]">
                <SlidersHorizontal className="size-4" aria-hidden />
                灵敏度（降低清晰度门槛）
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={sensitivity}
                onChange={(e) => setSensitivity(Number(e.target.value))}
                aria-label="灵敏度"
                className="w-full flex-1 accent-[rgb(var(--acc))]"
              />
              <span className="shrink-0 rounded-full bg-[rgb(var(--acc)/0.12)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[rgb(var(--acc))]">
                {sensitivity}%
              </span>
            </label>
          </section>

          <section className={`${panel} flex min-h-0 flex-1 flex-col p-3.5`}>
            <div className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
                <AudioLines className="size-4" aria-hidden />
              </span>
              <h2 className="font-semibold">实时波形与频谱</h2>
              <span ref={meterTextRef} className="ml-auto text-sm font-medium tabular-nums text-[var(--muted)]" />
              {clipped && (
                <span className="animate-pulse rounded-md bg-red-600 px-2.5 py-1 text-xs font-bold tracking-wide text-white shadow-sm ring-1 ring-red-400/60">
                  CLIP 爆音
                </span>
              )}
            </div>
            <canvas ref={canvasRef} className="mt-2 min-h-[110px] flex-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] shadow-inner dark:bg-[var(--bg)]" aria-label="实时输入波形" />
            <canvas ref={specRef} className="mt-2 h-16 w-full shrink-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] shadow-inner dark:bg-[var(--bg)]" aria-label="实时频谱" />
            <div className="mt-2 flex shrink-0 items-center gap-2">
              <Volume2 className="size-4 shrink-0 text-[var(--faint)]" aria-hidden />
              <div className="h-2 w-full flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                <div ref={meterBarRef} className="h-full rounded-full bg-emerald-500" style={{ width: '0%' }} />
              </div>
            </div>
            <div className="relative ml-6 h-3.5 shrink-0 text-[10px] tabular-nums text-[var(--faint)]" aria-hidden>
              {[
                { label: '-60', left: 0 },
                { label: '-36', left: 28 },
                { label: '-24', left: 52 },
                { label: '-12 推荐', left: 76 },
                { label: '-6', left: 88 },
                { label: '0 dB', left: 100 },
              ].map((m) => (
                <span
                  key={m.label}
                  className={`absolute ${
                    m.left === 0
                      ? 'left-0'
                      : m.left === 100
                        ? 'right-0'
                        : '-translate-x-1/2'
                  } ${m.label.includes('推荐') ? 'font-semibold text-emerald-600 dark:text-emerald-300' : ''}`}
                  style={m.left > 0 && m.left < 100 ? { left: `${m.left}%` } : undefined}
                >
                  {m.label}
                </span>
              ))}
            </div>
            <div className="mt-1.5 grid shrink-0 grid-cols-3 gap-1.5">
              <div className="rounded-lg bg-[var(--sunken)] px-2 py-1.5 text-center">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--faint)]">RMS</p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text)] dark:text-white">
                  {level ? level.rms.toFixed(4) : '—'}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--sunken)] px-2 py-1.5 text-center">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--faint)]">峰值 Peak</p>
                <p
                  className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                    clipped ? 'text-red-500' : 'text-[var(--text)] dark:text-white'
                  }`}
                >
                  {level ? level.peak.toFixed(3) : '—'}
                </p>
              </div>
              <div className="rounded-lg bg-[var(--sunken)] px-2 py-1.5 text-center">
                <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--faint)]">dBFS</p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text)] dark:text-white">
                  {level
                    ? Number.isFinite(level.dbfs)
                      ? `${level.dbfs.toFixed(1)} dBFS`
                      : '-∞ dBFS'
                    : '—'}
                </p>
              </div>
            </div>
            {!level && (
              <p className="mt-1.5 shrink-0 text-xs text-[var(--muted)]">
                尚未采集：点「开始采集」后拨弦，这里应能看到波形和电平。
                {running ? '' : ' · 等待启动'}
              </p>
            )}
          </section>
        </div>

        <div className="flex min-h-0 flex-col gap-2.5 overflow-y-auto">
          <section className={`${panel} shrink-0 p-3.5`}>
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-[rgb(var(--acc)/0.14)] text-[rgb(var(--acc))]">
                <Volume2 className="size-4" aria-hidden />
              </span>
              <h2 className="text-sm font-semibold">音高读数仪</h2>
              {pitch && centsState?.label === '按准' && (
                <span className="ml-auto rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-300">
                  按准
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div className="w-[160px] shrink-0">
                <PitchGauge pitch={pitch} />
              </div>
              <div className="min-w-0 flex-1 text-center">
                <p
                  className={`text-4xl font-bold leading-none ${
                    pitch && centsState?.label === '按准'
                      ? 'text-emerald-500'
                      : 'text-[var(--text)] dark:text-white'
                  }`}
                >
                  {pitch ? pitch.note : '--'}
                </p>
                {pitch && centsState ? (
                  <>
                    <p className="mt-1.5 truncate text-xs tabular-nums text-[var(--faint)]">
                      频率{' '}
                      <span className="font-mono font-semibold text-[var(--text)] dark:text-white">
                        {pitch.frequency.toFixed(2)} Hz
                      </span>
                    </p>
                    <p
                      className={`mt-0.5 truncate text-xs font-semibold tabular-nums ${centsState.className}`}
                    >
                      音分偏差 {pitch.cents > 0 ? '+' : ''}
                      {pitch.cents} 音分 · {centsState.label}
                    </p>
                  </>
                ) : (
                  <p className="mt-1.5 text-xs leading-snug text-[var(--muted)]">
                    等待拨弦…（电平太低时先调声卡增益）
                  </p>
                )}
              </div>
            </div>
            {pitch && centsState && (
              <div className="mt-2 flex items-center gap-1.5">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-[var(--sunken)] px-2.5 py-1.5">
                  <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-[var(--faint)]">
                    最接近空弦
                  </span>
                  <span className="truncate text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                    {nearestString}
                  </span>
                </div>
                <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-[var(--sunken)] px-2.5 py-1.5">
                  <span className="shrink-0 text-[10px] font-medium uppercase tracking-wider text-[var(--faint)]">
                    清晰度 clarity
                  </span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-[var(--muted)]">
                    {pitch.clarity.toFixed(2)}
                  </span>
                  <div className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-[var(--track)]">
                    <div
                      className="h-full rounded-full bg-[rgb(var(--acc))]"
                      style={{ width: `${Math.round(pitch.clarity * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          <div className="shrink-0">
            <PickupCalibrationWizard
              variant="card"
              profile={pickupProfile}
              getHandle={() => handleRef.current}
              ensureHandle={() => startCapture()}
              deviceLabel={inputDeviceLabel || undefined}
              onSaved={(p) => setPickupProfile(p)}
              onCleared={() => setPickupProfile(null)}
            />
          </div>

          <section className={`${panel} shrink-0 p-3`}>
            <h2 className="text-sm font-semibold">硬件检查清单</h2>
            <ol className="mt-2 space-y-1 text-xs">
              {HARDWARE_CHECKLIST.map((item, i) => (
                <li
                  key={item}
                  className="flex items-start gap-2 rounded-lg bg-[var(--sunken)]/60 px-2.5 py-1.5 text-xs leading-snug text-[var(--muted)]"
                >
                  <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.15)] text-[10px] font-bold tabular-nums text-[rgb(var(--acc))]">
                    {i + 1}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </main>
    </div>
  )
}

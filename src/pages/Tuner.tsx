import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  Headphones,
  Mic,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  X,
} from 'lucide-react'

import { audioLog } from '@/audio/debugLog'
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
} from '@/audio/input'
import {
  adaptiveWindowSize,
  analyzeTone,
  detectPitch,
  frequencyToPitch,
  type PitchResult,
  type ToneAnalysis,
} from '@/audio/pitch'
import { playFrequency } from '@/audio/playback'
import { midiToFrequency, pluckTone } from '@/audio/synth'
import {
  clearDefaultInputDevice,
  loadAudioPrefs,
  saveAudioPref,
  saveDefaultInputDevice,
} from '@/beginner/storage'
import AppSelect from '@/components/AppSelect'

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

const PRESETS = [
  { label: '降D（Drop D）', targets: [38, 45, 50, 55, 59, 64] },
  { label: '降半音（Half-Step Down）', targets: [39, 44, 49, 54, 58, 63] },
  { label: 'DADGAD', targets: [38, 45, 50, 55, 57, 62] },
  { label: '全音降调（D Standard）', targets: [38, 43, 48, 53, 57, 62] },
  { label: 'Open G', targets: [38, 43, 50, 55, 59, 62] },
] as const

const CHANNEL_OPTIONS: Array<{ id: InputChannelMode; label: string }> = [
  { id: 'left', label: 'Ch1 左' },
  { id: 'right', label: 'Ch2 右' },
  { id: 'mix', label: '混音' },
]

function formatInputError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError') return '浏览器未授权麦克风权限：请点地址栏图标允许后重试。'
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return '未找到所选音频设备，请刷新设备后重试。'
    if (e.name === 'NotReadableError') return '设备被其他程序占用，请关闭占用声卡的程序后重试。'
  }
  return e instanceof Error ? e.message : String(e)
}

function getTuningDirection(result: Omit<PitchResult, 'clarity'> | null): {
  kind: 'idle' | 'ok' | 'low' | 'high'
  text: string
  short: string
} {
  if (!result) {
    return { kind: 'idle', text: '拨响任意一根琴弦开始调音', short: '等待输入' }
  }
  if (Math.abs(result.cents) <= 6) {
    return { kind: 'ok', text: `✓ 音准完美（${result.cents > 0 ? '+' : ''}${result.cents}c）`, short: '音高准确' }
  }
  if (result.cents < 0) {
    return { kind: 'low', text: `偏低 ${result.cents}c · 慢慢拧紧琴弦 ↑`, short: '拧紧 ↑' }
  }
  return { kind: 'high', text: `偏高 +${result.cents}c · 慢慢放松琴弦 ↓`, short: '放松 ↓' }
}

function TunerGauge({ result }: { result: Omit<PitchResult, 'clarity'> | null }) {
  const cx = 230
  const cy = 172
  const point = (value: number, r: number) => {
    const a = ((value * 2.2 - 90) * Math.PI) / 180
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  }
  const targetCents = result ? Math.max(-50, Math.min(50, result.cents)) : 0
  const needleRef = useRef<SVGGElement | null>(null)
  const currentRef = useRef(0)

  // Keep the original damped needle motion; only the pivot follows the new cx/cy.
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const diff = targetCents - currentRef.current
      if (Math.abs(diff) < 0.05) {
        currentRef.current = targetCents
        needleRef.current?.setAttribute('transform', `rotate(${targetCents * 2.2} ${cx} ${cy})`)
        return
      }
      currentRef.current += diff * 0.18
      needleRef.current?.setAttribute('transform', `rotate(${currentRef.current * 2.2} ${cx} ${cy})`)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [targetCents, cx, cy])

  const dir = getTuningDirection(result)
  const inTune = dir.kind === 'ok'
  const [sweetStartX, sweetStartY] = point(-6, 118)
  const [sweetEndX, sweetEndY] = point(6, 118)

  const pillFill =
    dir.kind === 'ok'
      ? 'rgba(16,185,129,0.16)'
      : dir.kind === 'low'
        ? 'rgba(245,158,11,0.16)'
        : dir.kind === 'high'
          ? 'rgba(244,63,94,0.16)'
          : 'rgba(113,113,122,0.18)'
  const pillText =
    dir.kind === 'ok'
      ? '#10b981'
      : dir.kind === 'low'
        ? '#f59e0b'
        : dir.kind === 'high'
          ? '#f43f5e'
          : 'var(--gauge-label)'
  const needleColor =
    dir.kind === 'ok'
      ? '#10b981'
      : dir.kind === 'low'
        ? '#f59e0b'
        : dir.kind === 'high'
          ? '#f43f5e'
          : 'var(--gauge-needle)'
  const haloInner =
    dir.kind === 'ok'
      ? 'rgba(16,185,129,0.32)'
      : dir.kind === 'low'
        ? 'rgba(245,158,11,0.30)'
        : dir.kind === 'high'
          ? 'rgba(244,63,94,0.28)'
          : 'rgba(148,163,184,0.15)'
  const haloMid =
    dir.kind === 'ok'
      ? 'rgba(16,185,129,0.12)'
      : dir.kind === 'low'
        ? 'rgba(245,158,11,0.11)'
        : dir.kind === 'high'
          ? 'rgba(244,63,94,0.10)'
          : 'rgba(148,163,184,0.05)'

  const rawNote = result?.note ?? '--'
  const noteMatch = /^([A-G]#?)(-?\d+)?$/.exec(rawNote)
  const noteName = noteMatch ? noteMatch[1] : rawNote
  const octave = noteMatch?.[2] ?? ''
  const centsText = result ? `${result.cents > 0 ? '+' : ''}${result.cents}c` : '等待输入'
  // 25 arc LEDs: -48c..+48c every 4c; lit from 0c toward the measured cents.
  const ledValues = Array.from({ length: 25 }, (_, i) => -48 + i * 4)
  const isLedLit = (v: number) => {
    if (!result) return false
    if (inTune) return Math.abs(v) <= 4
    return targetCents >= 0 ? v >= 0 && v <= targetCents : v <= 0 && v >= targetCents
  }

  return (
    <div className="w-full">
      <svg viewBox="0 0 460 320" className="mx-auto h-full max-h-[250px] w-full select-none" aria-hidden>
        <defs>
          <radialGradient id="tuner-halo" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={haloInner} />
            <stop offset="55%" stopColor={haloMid} />
            <stop offset="100%" stopColor="rgba(148,163,184,0)" />
          </radialGradient>
          <linearGradient id="tuner-dial-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.20" />
            <stop offset="48%" stopColor="#94a3b8" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.14" />
          </linearGradient>
          <linearGradient id="tuner-hub-metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e2e8f0" />
            <stop offset="45%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>
          <filter id="tuner-led-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Ambient halo behind the dial, tinted by tuning state */}
        <circle cx={cx} cy={cy} r={168} fill="url(#tuner-halo)" />
        <circle cx={cx} cy={cy} r={158} fill="none" stroke="var(--border)" strokeWidth="1" opacity={0.55} />

        {/* Brushed-metal dial disc with a double ring */}
        <circle cx={cx} cy={cy} r={108} fill="var(--gauge-bg)" stroke="var(--border2)" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r={100} fill="url(#tuner-dial-metal)" stroke="var(--border)" strokeWidth="1" />

        {/* Green sweet-spot arc (-6c to +6c) */}
        <path
          d={`M ${sweetStartX} ${sweetStartY} A 118 118 0 0 1 ${sweetEndX} ${sweetEndY}`}
          fill="none"
          stroke="#10b981"
          strokeWidth="3"
          strokeLinecap="round"
          opacity={0.65}
        />

        {Array.from({ length: 21 }, (_, i) => -50 + i * 5).map((v) => {
          const [x1, y1] = point(v, 126)
          const [x2, y2] = point(v, v % 10 === 0 ? 142 : 136)
          return (
            <line
              key={v}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={v === 0 ? '#10b981' : 'var(--gauge-tick)'}
              strokeWidth={v === 0 ? '2.5' : '1.5'}
            />
          )
        })}

        {Array.from({ length: 11 }, (_, i) => -50 + i * 10).map((v) => {
          const [x, y] = point(v, 162)
          return (
            <text key={v} x={x} y={y} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--gauge-label)">
              {v > 0 ? `+${v}` : v}
            </text>
          )
        })}

        {/* 25 segmented arc LEDs (-50c..+50c nominal, centres -48c..+48c) */}
        {ledValues.map((v) => {
          const lit = isLedLit(v)
          const locked = inTune && Math.abs(v) <= 4
          const color = v < -6 ? '#f59e0b' : v > 6 ? '#f43f5e' : '#10b981'
          const [x1, y1] = point(v - 1.4, 148)
          const [x2, y2] = point(v + 1.4, 148)
          return (
            <path
              key={v}
              d={`M ${x1} ${y1} A 148 148 0 0 1 ${x2} ${y2}`}
              fill="none"
              stroke={color}
              strokeWidth={locked ? '11' : '9'}
              strokeLinecap="round"
              opacity={lit ? 1 : 0.14}
              filter={lit ? 'url(#tuner-led-glow)' : undefined}
            />
          )
        })}

        <g ref={needleRef} transform={`rotate(${targetCents * 2.2} ${cx} ${cy})`}>
          {/* Tapered needle body */}
          <polygon
            points={`${cx - 4.5},${cy} ${cx + 4.5},${cy} ${cx + 1.1},${cy - 118} ${cx - 1.1},${cy - 118}`}
            fill={needleColor}
          />
          {/* Glowing tapered tip */}
          <polygon
            points={`${cx - 4},${cy - 112} ${cx + 4},${cy - 112} ${cx},${cy - 138}`}
            fill={needleColor}
            filter={result ? 'url(#tuner-led-glow)' : undefined}
          />
          {/* Short counter-tail */}
          <polygon points={`${cx - 3},${cy} ${cx + 3},${cy} ${cx},${cy + 20}`} fill="var(--gauge-tick)" opacity={0.8} />
        </g>

        {/* Brushed centre hub */}
        <circle cx={cx} cy={cy} r={16} fill="var(--gauge-bg)" stroke="var(--border2)" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r={10} fill="url(#tuner-hub-metal)" stroke="var(--border2)" strokeWidth="1" />
        <circle cx={cx} cy={cy} r={3.5} fill={needleColor} />

        {/* High-contrast readout: main note + superscript octave */}
        <text x={cx} y={cy + 62} textAnchor="middle" fontSize="52" fontWeight="800" fill="var(--gauge-text)">
          {noteName}
          {octave && (
            <tspan fontSize="28" fontWeight="700" dy="-24">
              {octave}
            </tspan>
          )}
        </text>
        <line x1={cx} y1={cy + 72} x2={cx} y2={cy + 90} stroke="var(--border2)" strokeWidth="1" />
        <text
          x={cx - 10}
          y={cy + 86}
          textAnchor="end"
          fontSize="15"
          fontWeight="600"
          fill="var(--gauge-label)"
        >
          {result ? `${result.frequency.toFixed(1)} Hz` : '-- Hz'}
        </text>
        <text
          x={cx + 10}
          y={cy + 86}
          textAnchor="start"
          fontSize="15"
          fontWeight="700"
          fill={pillText}
        >
          {centsText}
        </text>

        <rect x={cx - 128} y={cy + 96} width="256" height="28" rx="14" fill={pillFill} stroke={pillText} strokeOpacity="0.35" />
        <text x={cx} y={cy + 114} textAnchor="middle" fontSize="13" fontWeight="700" fill={pillText}>
          {dir.text}
        </text>
      </svg>

      {/* Cent balance bar: a glanceable left/right read under the dial */}
      <div className="mx-auto mt-1 w-full max-w-[420px] px-2 pb-1" aria-hidden>
        <div
          className="relative h-2 rounded-full"
          style={{
            background:
              'linear-gradient(90deg, rgba(245,158,11,0.75) 0%, rgba(245,158,11,0.30) 38%, rgba(16,185,129,0.90) 47%, rgba(16,185,129,0.90) 53%, rgba(244,63,94,0.30) 62%, rgba(244,63,94,0.75) 100%)',
          }}
        >
          <span className="absolute left-1/2 top-1/2 h-3.5 w-px -translate-x-1/2 -translate-y-1/2 bg-white/80" />
          <span
            className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white shadow transition-all duration-150"
            style={{
              left: `${((targetCents + 50) / 100) * 100}%`,
              borderColor: pillText,
            }}
          />
        </div>
        <div className="mt-1 flex justify-between text-[10px] font-medium tabular-nums text-[var(--faint)]">
          <span>-50c</span>
          <span className="font-bold text-emerald-500">0c</span>
          <span>+50c</span>
        </div>
      </div>
    </div>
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
    const count = 96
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
    <div className="relative" aria-hidden>
      <div
        className="flex h-14 items-center gap-[2px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--sunken)] px-2"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.14) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      >
        {bars.map((h, i) => (
          <span
            key={i}
            className="w-[2px] flex-1 rounded-full bg-gradient-to-t from-emerald-500/70 via-emerald-400/85 to-emerald-300"
            style={{
              height: `${Math.min(96, h)}%`,
              boxShadow: '0 0 6px rgba(52,211,153,0.55)',
            }}
          />
        ))}
      </div>
      <span className="absolute right-2 top-2 flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 backdrop-blur-sm dark:text-emerald-300">
        波形预览
      </span>
    </div>
  )
}

function LiveWaveform({
  ringRef,
  ringPosRef,
}: {
  ringRef: { current: Float32Array }
  ringPosRef: { current: number }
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

      // Oscilloscope grid (verticals + quartiles), centre line kept stronger.
      ctx.lineWidth = 1
      ctx.strokeStyle = 'rgba(148,163,184,0.14)'
      ctx.beginPath()
      for (let i = 1; i < 8; i++) {
        const gx = (canvas.width / 8) * i
        ctx.moveTo(gx, 0)
        ctx.lineTo(gx, canvas.height)
      }
      for (const frac of [0.25, 0.75]) {
        ctx.moveTo(0, canvas.height * frac)
        ctx.lineTo(canvas.width, canvas.height * frac)
      }
      ctx.stroke()
      ctx.strokeStyle = 'rgba(148,163,184,0.28)'
      ctx.beginPath()
      ctx.moveTo(0, canvas.height * 0.5)
      ctx.lineTo(canvas.width, canvas.height * 0.5)
      ctx.stroke()

      const ring = ringRef.current
      const display = 4096
      const startIdx = (ringPosRef.current - display + ring.length * 2) % ring.length
      const traceWaveform = () => {
        for (let x = 0; x < canvas.width; x++) {
          const idx = Math.floor((x / canvas.width) * display)
          const raw = ring[(startIdx + idx) % ring.length] ?? 0
          const v = Math.max(-1, Math.min(1, raw * 2.2))
          const y = canvas.height / 2 - v * (canvas.height / 2) * 0.92
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
      }

      // Translucent emerald-to-transparent area fill under the waveform.
      const fillGradient = ctx.createLinearGradient(0, 0, 0, canvas.height)
      fillGradient.addColorStop(0, 'rgba(52,211,153,0.32)')
      fillGradient.addColorStop(0.5, 'rgba(52,211,153,0.10)')
      fillGradient.addColorStop(1, 'rgba(52,211,153,0)')
      ctx.beginPath()
      traceWaveform()
      ctx.lineTo(canvas.width, canvas.height)
      ctx.lineTo(0, canvas.height)
      ctx.closePath()
      ctx.fillStyle = fillGradient
      ctx.fill()

      ctx.beginPath()
      traceWaveform()
      ctx.strokeStyle = '#34d399'
      ctx.shadowColor = 'rgba(52,211,153,0.8)'
      ctx.shadowBlur = Math.max(4, dpr * 6)
      ctx.lineWidth = Math.max(1.5, dpr * 1.8)
      ctx.stroke()
      ctx.shadowBlur = 0
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ringRef, ringPosRef])

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        className="block h-14 w-full rounded-xl border border-[var(--border)] bg-[var(--sunken)]"
        aria-label="实时输入波形"
      />
      <span className="absolute right-2 top-2 flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 backdrop-blur-sm dark:text-emerald-300">
        <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden />
        LIVE 实时波形
      </span>
    </div>
  )
}

function HeadstockGuide({
  stringIdx,
  noteName,
  tunedStrings,
  dirKind,
  onSelectString,
}: {
  stringIdx: number
  noteName: string
  tunedStrings: number[]
  dirKind: 'idle' | 'ok' | 'low' | 'high'
  onSelectString: (idx: number) => void
}) {
  const current = STRINGS[stringIdx]
  const tunedSet = new Set(tunedStrings)
  const posts = [
    { x: 118, y: 48 },
    { x: 118, y: 76 },
    { x: 118, y: 104 },
    { x: 182, y: 104 },
    { x: 182, y: 76 },
    { x: 182, y: 48 },
  ]
  const nutSlots = [122, 133, 144, 156, 167, 178]
  // Real gauge order: string index 0 (6th/low E) is thickest, index 5 (1st/high e) thinnest.
  const stringGauges = [2.2, 1.9, 1.6, 1.4, 1.1, 0.8]
  const sideLabels: Array<{ text: string; x: number; y: number; anchor: 'end' | 'start'; idx: number }> = [
    { text: '6·E', x: 72, y: 52, anchor: 'end', idx: 0 },
    { text: '5·A', x: 72, y: 80, anchor: 'end', idx: 1 },
    { text: '4·D', x: 72, y: 108, anchor: 'end', idx: 2 },
    { text: '1·e', x: 228, y: 52, anchor: 'start', idx: 5 },
    { text: '2·B', x: 228, y: 80, anchor: 'start', idx: 4 },
    { text: '3·G', x: 228, y: 108, anchor: 'start', idx: 3 },
  ]
  const dirColor =
    dirKind === 'ok'
      ? '#10b981'
      : dirKind === 'low'
        ? '#f59e0b'
        : dirKind === 'high'
          ? '#f43f5e'
          : 'var(--acc-hex)'
  const dirCapsule =
    dirKind === 'ok' ? '✓ 音准' : dirKind === 'low' ? '拧紧 ↑' : dirKind === 'high' ? '放松 ↓' : ''
  const progressLabels = STRINGS.map((s) => `${s.no}${s.no === 1 ? 'e' : s.name.charAt(0)}`)

  return (
    <section className="flex flex-1 flex-col justify-between rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-3.5 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold">琴头弦钮定位</h2>
        <span className="text-[11px] text-[var(--faint)]">点击弦钮可手动切弦</span>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center py-1">
      <svg viewBox="0 0 300 222" className="mx-auto h-auto max-h-[210px] w-full max-w-[300px] text-[var(--faint)]" aria-hidden>
        <defs>
          <linearGradient id="headstock-wood" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#9a6535" />
            <stop offset="45%" stopColor="#7a4a24" />
            <stop offset="100%" stopColor="#5d3a1a" />
          </linearGradient>
          <linearGradient id="string-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="50%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>
          <linearGradient id="tuner-metal" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#cbd5e1" />
            <stop offset="50%" stopColor="#f8fafc" />
            <stop offset="100%" stopColor="#94a3b8" />
          </linearGradient>
          <radialGradient id="peg-metal" cx="35%" cy="35%" r="80%">
            <stop offset="0%" stopColor="#f1f5f9" />
            <stop offset="55%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#64748b" />
          </radialGradient>
          <clipPath id="headstock-clip">
            <path d="M104 26 Q150 8 196 26 L200 66 Q202 108 190 134 L186 152 L114 152 L110 134 Q98 108 100 66 Z" />
          </clipPath>
        </defs>

        {/* Rosewood/mahogany headstock with clipped, pressed grain */}
        <path
          d="M104 26 Q150 8 196 26 L200 66 Q202 108 190 134 L186 152 L114 152 L110 134 Q98 108 100 66 Z"
          fill="url(#headstock-wood)"
          stroke="#3f2712"
          strokeWidth="1.5"
        />
        <g clipPath="url(#headstock-clip)">
          <path d="M118 18 C130 70 112 118 124 160" fill="none" stroke="rgba(0,0,0,0.22)" strokeWidth="2" />
          <path d="M142 10 C150 66 136 118 148 158" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
          <path d="M166 14 C174 70 160 116 172 158" fill="none" stroke="rgba(0,0,0,0.18)" strokeWidth="2" />
          <path d="M132 8 C126 60 140 110 132 156" fill="none" stroke="rgba(247,213,160,0.20)" strokeWidth="1.5" />
          <ellipse cx="150" cy="80" rx="70" ry="70" fill="#ffffff" opacity="0.06" />
        </g>

        {/* Neck below the nut */}
        <rect x="114" y="158" width="72" height="56" fill="url(#headstock-wood)" stroke="#3f2712" strokeWidth="1.2" />
        <rect x="114" y="158" width="72" height="56" fill="#000000" opacity="0.18" />
        <line x1="114" y1="174" x2="186" y2="174" stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" />
        <line x1="114" y1="190" x2="186" y2="190" stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" />
        <line x1="114" y1="204" x2="186" y2="204" stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" />

        {/* Ivory nut */}
        <rect x="114" y="152" width="72" height="6" rx="2" fill="#f5efe0" stroke="#d6c9a8" strokeWidth="1" />

        {posts.map((p, i) => {
          const left = i < 3
          const isActive = i === stringIdx
          const isTuned = tunedSet.has(i)
          const stateColor = isActive ? dirColor : isTuned ? '#10b981' : undefined
          return (
            <g key={`peg-${i}`} onClick={() => onSelectString(i)} className="cursor-pointer">
              {/* Peg spans 84..112 (left) / 188..216 (right), keeping >=12px from side labels at x=72/228 */}
              <rect
                x={left ? p.x - 34 : p.x + 6}
                y={p.y - 6}
                width="28"
                height="12"
                rx="6"
                fill={stateColor ?? 'url(#tuner-metal)'}
                stroke="rgba(0,0,0,0.25)"
                strokeWidth="1"
                opacity={isActive || isTuned ? 1 : 0.9}
              />
              <line
                x1={nutSlots[i]}
                y1="152"
                x2={p.x}
                y2={p.y}
                stroke={stateColor ?? 'url(#string-metal)'}
                strokeWidth={stringGauges[i]}
                opacity={isActive || isTuned ? 0.98 : 0.9}
              />
              {isActive && (
                <circle
                  cx={p.x}
                  cy={p.y}
                  r="11"
                  fill="none"
                  stroke={stateColor}
                  strokeWidth="1.8"
                  className="gx-pulse-ring"
                />
              )}
              <circle
                cx={p.x}
                cy={p.y}
                r="6.5"
                fill={stateColor ?? 'url(#peg-metal)'}
                stroke={isActive || isTuned ? '#ffffff' : '#475569'}
                strokeWidth="1.5"
              />
              {/* Direction capsule beside the active peg (hidden side label gives it room) */}
              {isActive && dirKind !== 'idle' && (
                <g pointerEvents="none">
                  <rect
                    x={left ? 12 : 226}
                    y={p.y - 10}
                    width="58"
                    height="20"
                    rx="10"
                    fill={dirColor}
                    fillOpacity="0.18"
                    stroke={dirColor}
                    strokeWidth="1.2"
                  />
                  <text
                    x={left ? 41 : 255}
                    y={p.y + 4}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="800"
                    fill={dirColor}
                  >
                    {dirCapsule}
                  </text>
                </g>
              )}
            </g>
          )
        })}

        {sideLabels.map((l) => {
          const isActive = l.idx === stringIdx
          const isTuned = tunedSet.has(l.idx)
          if (isActive && dirKind !== 'idle') return null
          return (
            <text
              key={`${l.text}-${l.x}`}
              x={l.x}
              y={l.y}
              textAnchor={l.anchor}
              fontSize="13"
              fontWeight={isActive ? '800' : '600'}
              fill={isActive ? 'var(--acc-hex)' : isTuned ? '#10b981' : 'currentColor'}
              className="cursor-pointer"
              onClick={() => onSelectString(l.idx)}
            >
              {l.text}
            </text>
          )
        })}
      </svg>
      </div>

      <div className="shrink-0">
      {/* Six-string completion dots: green check once a string is tuned */}
      <div className="mt-3 flex items-center justify-between gap-1" aria-label="已调弦进度">
        {STRINGS.map((s, i) => {
          const tuned = tunedSet.has(i)
          const active = i === stringIdx
          return (
            <button
              key={s.no}
              type="button"
              onClick={() => onSelectString(i)}
              title={`${s.no}弦 ${s.name}`}
              className={`flex size-8 items-center justify-center rounded-full border text-[10px] font-bold transition-colors ${
                tuned
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : active
                    ? 'border-[rgb(var(--acc))] text-[rgb(var(--acc))]'
                    : 'border-[var(--border2)] text-[var(--faint)] hover:border-[var(--border)]'
              }`}
            >
              {tuned ? <Check className="size-3.5" aria-hidden /> : progressLabels[i]}
            </button>
          )
        })}
        <span className="flex items-center self-center text-[11px] leading-none tabular-nums text-[var(--faint)]">
          {tunedStrings.length}/6
        </span>
      </div>

      <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 px-3 py-2 text-xs">
        <span className="text-[var(--faint)]">当前弦：</span>
        <span className="font-bold text-[var(--text)]">
          {current.no}弦 {noteName}
        </span>
        <span
          className={`ml-2 font-semibold ${
            dirKind === 'ok'
              ? 'text-emerald-500'
              : dirKind === 'low'
                ? 'text-amber-500'
                : dirKind === 'high'
                  ? 'text-rose-500'
                  : 'text-[var(--faint)]'
          }`}
        >
          {dirKind === 'ok'
            ? '· 音高准确 ✓'
            : dirKind === 'low'
              ? '· 偏低，拧紧 ↑'
              : dirKind === 'high'
                ? '· 偏高，放松 ↓'
                : '· 待拨弦'}
        </span>
      </div>
      </div>
    </section>
  )
}

export default function TunerPage({ onGoPractice }: { onGoPractice?: () => void }) {
  const initialPrefs = useMemo(() => loadAudioPrefs(), [])
  const [mode, setMode] = useState<'auto' | 'manual'>('auto')
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [detectedIdx, setDetectedIdx] = useState(0)
  const [result, setResult] = useState<ToneAnalysis | PitchResult | null>(null)
  const [samples, setSamples] = useState<Float32Array | null>(null)
  const [sensitivity, setSensitivity] = useState(75)
  const [noiseGate, setNoiseGate] = useState(true)
  const [harmonics, setHarmonics] = useState(false)
  const gain = 55
  const [a4, setA4] = useState(440)
  const [a4Open, setA4Open] = useState(false)
  const [presetIdx, setPresetIdx] = useState<number | null>(null)
  const [headerPresetOpen, setHeaderPresetOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tunedStrings, setTunedStrings] = useState<number[]>([])

  const [source, setSource] = useState<'mock' | 'real'>('real')
  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [outputDevices, setOutputDevices] = useState<AudioOutputDevice[]>([])
  const [deviceId, setDeviceId] = useState(initialPrefs.defaultDeviceId || initialPrefs.deviceId)
  const [defaultDeviceId, setDefaultDeviceId] = useState(initialPrefs.defaultDeviceId)
  const [defaultDeviceLabel, setDefaultDeviceLabel] = useState(initialPrefs.defaultDeviceLabel)
  const [outputDeviceId, setOutputDeviceId] = useState(initialPrefs.outputDeviceId)
  const supportsOutputSelect = useMemo(() => supportsOutputDeviceSelection(), [])
  const [channelMode, setChannelMode] = useState<InputChannelMode>(initialPrefs.channelMode)
  const [monitorEnabled, setMonitorEnabled] = useState(initialPrefs.monitorEnabled)
  const [monitorVolume, setMonitorVolume] = useState(initialPrefs.monitorVolume)
  const [monitorTone] = useState(initialPrefs.monitorTone)
  const monitorEnabledRef = useRef(monitorEnabled)
  const [channelCount, setChannelCount] = useState(2)
  const [liveRunning, setLiveRunning] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [trackEnded, setTrackEnded] = useState(false)
  const [levelDb, setLevelDb] = useState<number | null>(null)
  const [deviceLabel, setDeviceLabel] = useState<string | null>(null)

  const handleRef = useRef<GuitarInputHandle | null>(null)
  const listenGenRef = useRef(0)
  const ctxResumeRef = useRef<(() => void) | null>(null)
  const frameRef = useRef<Float32Array<ArrayBuffer>>(new Float32Array(8192))
  const ringRef = useRef<Float32Array>(new Float32Array(8192))
  const ringPosRef = useRef(0)
  const rafRef = useRef(0)
  const settingsRef = useRef<HTMLDivElement | null>(null)

  const targets = useMemo(
    () => (presetIdx === null ? STRINGS.map((s) => s.midi) : [...PRESETS[presetIdx].targets]),
    [presetIdx],
  )

  const sensitivityRef = useRef(sensitivity)
  const modeRef = useRef(mode)
  const selectedIdxRef = useRef(selectedIdx)
  const targetsRef = useRef<number[]>(targets)
  const detectedIdxRef = useRef(0)
  const noiseGateRef = useRef(noiseGate)
  const harmonicsRef = useRef(harmonics)
  const a4Ref = useRef(a4)
  const inTuneStreakRef = useRef<{ idx: number; count: number }>({ idx: -1, count: 0 })

  useEffect(() => {
    sensitivityRef.current = sensitivity
    modeRef.current = mode
    selectedIdxRef.current = selectedIdx
    targetsRef.current = targets
    detectedIdxRef.current = detectedIdx
    noiseGateRef.current = noiseGate
    harmonicsRef.current = harmonics
    a4Ref.current = a4
    monitorEnabledRef.current = monitorEnabled
  })

  useEffect(() => {
    if (!settingsOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest('[data-app-select-menu="true"]')) return
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [settingsOpen])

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
  }, [])

  const refreshDevicesList = useCallback(async () => {
    try {
      setDevices(await listAudioInputs())
      setOutputDevices(await listAudioOutputs())
    } catch {
      // ignore
    }
  }, [])

  const stopLive = useCallback(() => {
    listenGenRef.current++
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
    setLevelDb(null)
    setDeviceLabel(null)
    ringRef.current.fill(0)
    ringPosRef.current = 0
  }, [])

  const startLive = useCallback(
    async (devOverride?: string) => {
      setLiveError(null)
      stopLive()
      const gen = listenGenRef.current
      const targetDev =
        devOverride !== undefined ? devOverride : deviceId || defaultDeviceId
      const isPinnedDefault = Boolean(defaultDeviceId && targetDev === defaultDeviceId)
      let handle: GuitarInputHandle
      try {
        handle = await startGuitarInput(targetDev || undefined, {
          channelMode,
          monitorEnabled: monitorEnabledRef.current,
          monitorVolume,
          monitorTone,
          outputDeviceId,
        })
      } catch (e) {
        if (gen !== listenGenRef.current) return
        const gone =
          e instanceof DOMException &&
          (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')
        if (targetDev && gone) {
          if (isPinnedDefault) {
            setLiveError(formatMissingDefaultMicError(defaultDeviceLabel))
            return
          }
          setDeviceId('')
          saveAudioPref('device', '')
          try {
            handle = await startGuitarInput(undefined, {
              channelMode,
              monitorEnabled: monitorEnabledRef.current,
              monitorVolume,
              monitorTone,
              outputDeviceId,
            })
          } catch (e2) {
            if (gen !== listenGenRef.current) return
            setLiveError(formatInputError(e2))
            return
          }
        } else {
          setLiveError(formatInputError(e))
          return
        }
      }

      if (gen !== listenGenRef.current) {
        handle.stop()
        return
      }

      handleRef.current = handle
      setLiveRunning(true)
      setTrackEnded(false)
      setChannelCount(handle.channelCount)
      const track = handle.stream.getAudioTracks()[0]
      const settings = track?.getSettings()
      if (track) {
        track.onended = () => setTrackEnded(true)
      }
      if (settings?.deviceId) {
        setDeviceId(settings.deviceId)
        saveAudioPref('device', settings.deviceId)
      }
      if (targetDev && targetDev === defaultDeviceId && track?.label && track.label !== defaultDeviceLabel) {
        setDefaultDeviceLabel(track.label)
        saveDefaultInputDevice(defaultDeviceId, track.label)
      }
      setDeviceLabel(track?.label || '声卡输入')
      void refreshDevicesList()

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
      let lastResumeAt = 0
      let lastFreq = 0
      let committedMidi = -1
      let missCount = 0
      const midiHistory: number[] = []

      const draw = (now: number) => {
        rafRef.current = requestAnimationFrame(draw)
        const dtMs = lastTs === 0 ? 16 : Math.min(now - lastTs, 100)
        lastTs = now
        analyser.getFloatTimeDomainData(frame)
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

        if (now - lastPitchAt < 100) return
        lastPitchAt = now
        setLevelDb(lastRms > 0 ? 20 * Math.log10(lastRms) : -60)

        const gate = noiseGateRef.current ? 0.01 : 0.0005
        if (lastRms < gate) {
          if (++missCount >= 3) {
            committedMidi = -1
            midiHistory.length = 0
            inTuneStreakRef.current = { idx: -1, count: 0 }
            setResult(null)
          }
          return
        }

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
          if (++missCount >= 3) {
            committedMidi = -1
            inTuneStreakRef.current = { idx: -1, count: 0 }
            setResult(null)
          }
          return
        }
        missCount = 0
        lastFreq = detected.frequency

        midiHistory.push(detected.midi)
        if (midiHistory.length > 5) midiHistory.shift()
        const sortedHist = [...midiHistory].sort((a, b) => a - b)
        const median = sortedHist[Math.floor(sortedHist.length / 2)]
        if (midiHistory.filter((v) => v === median).length >= 3) committedMidi = median
        else if (committedMidi === -1) committedMidi = median

        if (detected.midi !== committedMidi) return

        const a4Now = a4Ref.current
        const targetsNow = targetsRef.current
        const effFreq =
          harmonicsRef.current && detected.midi >= 12
            ? detected.frequency / 2
            : detected.frequency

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

        const activeIdx = modeRef.current === 'manual' ? selectedIdxRef.current : detectedIdxRef.current
        const targetMidi = targetsNow[activeIdx]
        const targetHz = midiToFrequency(targetMidi) * (a4Now / 440)
        const cents = Math.round(1200 * Math.log2(effFreq / targetHz))

        if (Math.abs(cents) <= 6) {
          if (inTuneStreakRef.current.idx === activeIdx) {
            inTuneStreakRef.current.count++
          } else {
            inTuneStreakRef.current = { idx: activeIdx, count: 1 }
          }
          if (inTuneStreakRef.current.count >= 4) {
            setTunedStrings((prev) => (prev.includes(activeIdx) ? prev : [...prev, activeIdx]))
          }
        } else {
          inTuneStreakRef.current = { idx: activeIdx, count: 0 }
        }

        setResult({
          frequency: detected.frequency,
          midi: targetMidi,
          note: frequencyToPitch(midiToFrequency(targetMidi)).note,
          cents,
          clarity: detected.clarity,
        })
      }
      rafRef.current = requestAnimationFrame(draw)
    },
    [channelMode, defaultDeviceId, defaultDeviceLabel, deviceId, monitorTone, monitorVolume, outputDeviceId, refreshDevicesList, stopLive],
  )

  useEffect(() => {
    if (source !== 'real') return
    const onDeviceChange = () => {
      void refreshDevicesList()
      const track = handleRef.current?.stream.getAudioTracks()[0]
      if (!track || track.readyState === 'ended') {
        setTrackEnded(false)
        void startLive(defaultDeviceId ? defaultDeviceId : undefined)
      }
    }
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange)
  }, [source, refreshDevicesList, startLive, defaultDeviceId])

  useEffect(() => {
    const t = window.setTimeout(() => {
      void startLive()
    }, 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const activeIdx = mode === 'manual' ? selectedIdx : detectedIdx
  const defaultDeviceMissing = Boolean(
    defaultDeviceId && !devices.some((d) => d.deviceId === defaultDeviceId),
  )
  const targetFreq = (idx: number) => midiToFrequency(targets[idx]) * (a4 / 440)
  const dir = getTuningDirection(result)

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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Context Bar */}
      <div className="relative z-20 shrink-0 border-b border-[var(--border)] bg-[var(--panel)]/65 px-4 py-1.5 lg:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Audio status pill */}
            <span
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium ${
                liveError || trackEnded
                  ? 'border-red-500/40 bg-red-500/10 text-red-500'
                  : source === 'mock'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
                    : liveRunning
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                      : 'border-[var(--border)] bg-[var(--sunken)] text-[var(--muted)]'
              }`}
            >
              <Mic className="size-3.5 shrink-0" aria-hidden />
              <span className="max-w-44 truncate">
                {source === 'mock'
                  ? '模拟演示模式'
                  : liveError
                    ? '声卡异常'
                    : trackEnded
                      ? '设备已断开'
                      : liveRunning
                        ? `${deviceLabel ?? '声卡在线'}${levelDb !== null ? ` · ${levelDb <= -58 ? '-∞' : levelDb.toFixed(0)}dB` : ''}`
                        : '未连接'}
              </span>
            </span>

            {/* Source toggle */}
            <div className="flex rounded-xl border border-[var(--border)] bg-[var(--sunken)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setSource('real')}
                className={`rounded-lg px-2.5 py-1 ${
                  source === 'real' ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-xs' : 'text-[var(--faint)]'
                }`}
              >
                声卡
              </button>
              <button
                type="button"
                onClick={() => {
                  stopLive()
                  setSource('mock')
                }}
                className={`rounded-lg px-2.5 py-1 ${
                  source === 'mock' ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-xs' : 'text-[var(--faint)]'
                }`}
              >
                模拟
              </button>
            </div>

            {/* Tuning preset dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setHeaderPresetOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={headerPresetOpen}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-xs font-medium text-[var(--text)] hover:bg-[var(--sunken)]"
              >
                <span>{presetIdx === null ? '标准 EADGBE' : PRESETS[presetIdx].label}</span>
                <ChevronDown className={`size-3.5 text-[var(--faint)] transition-transform ${headerPresetOpen ? 'rotate-180' : ''}`} />
              </button>
              {headerPresetOpen && (
                <>
                  <button
                    type="button"
                    aria-label="关闭调弦预设"
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setHeaderPresetOpen(false)}
                  />
                  <div
                    role="listbox"
                    className="absolute left-0 z-30 mt-1.5 w-52 overflow-hidden rounded-xl border border-[var(--border2)] bg-[var(--panel)] py-1.5 shadow-2xl"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setPresetIdx(null)
                        setTunedStrings([])
                        setHeaderPresetOpen(false)
                      }}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-[var(--sunken)]"
                    >
                      <span>标准 EADGBE（默认）</span>
                      {presetIdx === null && <Check className="size-3.5 text-[rgb(var(--acc))]" />}
                    </button>
                    {PRESETS.map((preset, i) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setPresetIdx(i)
                          setTunedStrings([])
                          setHeaderPresetOpen(false)
                        }}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-[var(--sunken)]"
                      >
                        <span>{preset.label}</span>
                        {presetIdx === i && <Check className="size-3.5 text-[rgb(var(--acc))]" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* A4 dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setA4Open((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={a4Open}
                className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-xs text-[var(--muted)] hover:bg-[var(--sunken)]"
              >
                <span>A4:</span>
                <span className="font-semibold text-[var(--text)]">{a4}Hz</span>
                <ChevronDown className={`size-3 text-[var(--faint)] transition-transform ${a4Open ? 'rotate-180' : ''}`} />
              </button>
              {a4Open && (
                <>
                  <button
                    type="button"
                    aria-label="关闭基准音高"
                    className="fixed inset-0 z-10 cursor-default"
                    onClick={() => setA4Open(false)}
                  />
                  <div
                    role="listbox"
                    className="absolute left-0 z-30 mt-1.5 w-32 overflow-hidden rounded-xl border border-[var(--border2)] bg-[var(--panel)] py-1.5 shadow-2xl"
                  >
                    {[440, 442, 443, 445].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setA4(v)
                          setTunedStrings([])
                          setA4Open(false)
                        }}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-[var(--sunken)]"
                      >
                        <span>{v} Hz</span>
                        {v === a4 && <Check className="size-3.5 text-[rgb(var(--acc))]" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Live Monitor + Settings popover */}
          <div className="flex items-center gap-2">
            {source === 'real' && (
              <button
                type="button"
                onClick={() => {
                  const next = !monitorEnabledRef.current
                  monitorEnabledRef.current = next
                  setMonitorEnabled(next)
                  saveAudioPref('monitorEnabled', next)
                  if (!handleRef.current) {
                    void startLive()
                    return
                  }
                  if (next && handleRef.current.context.state === 'suspended') {
                    void handleRef.current.context
                      .resume()
                      .then(() => handleRef.current?.setMonitorEnabled(next))
                      .catch(() => undefined)
                  } else {
                    handleRef.current.setMonitorEnabled(next)
                  }
                }}
                aria-pressed={monitorEnabled}
                title="实时播放你的输入音频，建议戴耳机"
                className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors ${
                  monitorEnabled
                    ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc))] text-white'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--sunken)]'
                }`}
              >
                <Headphones className="size-3.5" aria-hidden />
                <span>{monitorEnabled ? '返听开' : '实时返听'}</span>
              </button>
            )}

            <div className="relative" ref={settingsRef}>
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors ${
                settingsOpen
                  ? 'border-[rgb(var(--acc)/0.7)] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                  : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--sunken)]'
              }`}
            >
              <SlidersHorizontal className="size-3.5" aria-hidden />
              <span>声卡与高级设置</span>
            </button>

            {settingsOpen && (
              <div className="absolute right-0 top-full z-40 mt-2 w-[min(92vw,420px)] rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-4 text-xs text-[var(--muted)] shadow-2xl">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-bold text-[var(--text)]">调音器输入设置</span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="rounded p-1 text-[var(--faint)] hover:bg-[var(--sunken)]"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>

                {liveError && (
                  <p className="mb-3 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-500">
                    {liveError}
                  </p>
                )}

                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <AppSelect
                      value={deviceId}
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
                      disabled={source !== 'real'}
                      onChange={(v) => {
                        setDeviceId(v)
                        saveAudioPref('device', v)
                        if (source === 'real') void startLive(v)
                      }}
                      ariaLabel="音频输入设备"
                      size="sm"
                      className="min-w-0 flex-1"
                    />
                    <button
                      type="button"
                      onClick={() => void refreshDevicesList()}
                      className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] p-1.5 hover:bg-[var(--track)]"
                      title="刷新设备"
                    >
                      <RefreshCw className="size-3.5" />
                    </button>
                  </div>

                  {(deviceId || defaultDeviceId) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {defaultDeviceId && (
                        <span className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-300">
                          固定默认：{defaultDeviceLabel || '默认麦克风'}
                          {defaultDeviceMissing ? '（未连接）' : ''}
                        </span>
                      )}
                      {deviceId && deviceId !== defaultDeviceId && (
                        <button
                          type="button"
                          disabled={source !== 'real'}
                          onClick={() => {
                            const idx = devices.findIndex((d) => d.deviceId === deviceId)
                            const label =
                              devices[idx]?.label ||
                              (idx >= 0 ? `音频输入 ${idx + 1}` : deviceLabel || '音频输入')
                            setDefaultDeviceId(deviceId)
                            setDefaultDeviceLabel(label)
                            saveDefaultInputDevice(deviceId, label)
                          }}
                          title="将当前麦克风设为固定默认麦克风（之后找不到会直接报错，不会静默回退）"
                          className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:border-[rgb(var(--acc)/0.6)] hover:text-[rgb(var(--acc))] disabled:opacity-50"
                        >
                          设为默认
                        </button>
                      )}
                      {deviceId && deviceId === defaultDeviceId && (
                        <button
                          type="button"
                          onClick={() => {
                            setDefaultDeviceId('')
                            setDefaultDeviceLabel('')
                            clearDefaultInputDevice()
                          }}
                          title="点击取消固定默认麦克风"
                          className="rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300"
                        >
                          已设为默认 ×
                        </button>
                      )}
                      {!deviceId && defaultDeviceId && (
                        <>
                          <span className="text-[11px] text-[var(--faint)]">默认未启用</span>
                          <button
                            type="button"
                            onClick={() => {
                              setDefaultDeviceId('')
                              setDefaultDeviceLabel('')
                              clearDefaultInputDevice()
                            }}
                            className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2 py-1 text-[11px] font-medium text-[var(--muted)] hover:text-red-500"
                          >
                            取消默认
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {defaultDeviceId && (
                    <p className="text-[11px] text-[var(--faint)]">
                      找不到固定默认麦克风时将直接报错，不会静默回退到系统默认。
                    </p>
                  )}

                  {channelCount >= 2 && (
                    <div className="flex items-center justify-between">
                      <span>声卡输入声道</span>
                      <div className="flex rounded-lg border border-[var(--border)] bg-[var(--sunken)] p-0.5">
                        {CHANNEL_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setChannelMode(opt.id)
                              saveAudioPref('channel', opt.id)
                              handleRef.current?.setChannelMode(opt.id)
                            }}
                            className={`rounded-md px-2 py-0.5 ${
                              channelMode === opt.id
                                ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-xs'
                                : 'text-[var(--faint)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {supportsOutputSelect && outputDevices.length > 0 && (
                    <div className="flex items-center gap-2">
                      <AppSelect
                        value={outputDeviceId}
                        options={[
                          { value: '', label: '默认输出设备（系统耳机/扬声器）' },
                          ...outputDevices.map((d, i) => ({
                            value: d.deviceId,
                            label: d.label || `输出设备 ${i + 1}`,
                          })),
                        ]}
                        onChange={(sinkId) => {
                          setOutputDeviceId(sinkId)
                          saveAudioPref('outputDevice', sinkId)
                          void handleRef.current?.setOutputDevice(sinkId)
                        }}
                        ariaLabel="输出设备（耳机/音箱）"
                        size="sm"
                        className="min-w-0 flex-1"
                      />
                      <button
                        type="button"
                        disabled={!liveRunning}
                        onClick={() => void handleRef.current?.playMonitorTestTone()}
                        className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--track)] disabled:opacity-50"
                      >
                        测试声音
                      </button>
                    </div>
                  )}

                  <label className="flex items-center justify-between gap-3">
                    <span>返听音量（{Math.round(monitorVolume * 100)}%）</span>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={monitorVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        setMonitorVolume(v)
                        saveAudioPref('monitorVolume', v)
                        handleRef.current?.setMonitorVolume(v)
                      }}
                      className="w-36 accent-[rgb(var(--acc))]"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3">
                    <span>识别灵敏度（{sensitivity}%）</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={sensitivity}
                      onChange={(e) => setSensitivity(Number(e.target.value))}
                      className="w-36 accent-[rgb(var(--acc))]"
                    />
                  </label>

                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <AudioLines className="size-3.5" aria-hidden />
                      环境底噪门限
                    </span>
                    <button
                      type="button"
                      onClick={() => setNoiseGate((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 font-medium ${
                        noiseGate
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                          : 'border-[var(--border)] bg-[var(--sunken)]'
                      }`}
                    >
                      {noiseGate ? '已开启' : '已关闭'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <span>12 品泛音调音模式</span>
                    <button
                      type="button"
                      onClick={() => setHarmonics((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 font-medium ${
                        harmonics
                          ? 'border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                          : 'border-[var(--border)] bg-[var(--sunken)]'
                      }`}
                    >
                      {harmonics ? '已开启' : '关闭'}
                    </button>
                  </div>

                  {source === 'real' && (
                    <div className="border-t border-[var(--border)] pt-2.5">
                      {liveRunning ? (
                        <button
                          type="button"
                          onClick={stopLive}
                          className="w-full rounded-lg bg-red-600 py-1.5 font-semibold text-white hover:bg-red-500"
                        >
                          停止声卡监听
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void startLive()}
                          className="w-full rounded-lg bg-[rgb(var(--acc))] py-1.5 font-semibold text-white hover:opacity-90"
                        >
                          重新连接声卡
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Studio Stage */}
      <main className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 lg:px-5">
        {liveError && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-500">
            {liveError}
          </div>
        )}

        {/* All 6 strings tuned celebration banner */}
        {tunedStrings.length === 6 && (
          <div className="gx-pop flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/50 bg-[var(--panel)] px-4 py-3 shadow-sm">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-5 text-emerald-500" aria-hidden />
              <div>
                <p className="text-sm font-bold text-[var(--text)]">6 根琴弦已全部调准！</p>
                <p className="text-xs text-[var(--faint)]">音准已就绪，可以直接开始今天的吉他练习</p>
              </div>
            </div>
            {onGoPractice && (
              <button
                type="button"
                onClick={onGoPractice}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                直接去练琴
                <ArrowRight className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
        )}

        <div className="grid min-h-0 flex-1 items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_350px]">
          {/* Left Hero Gauge Card */}
          <section className="flex min-h-0 flex-col justify-between gap-2.5 rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-xl border border-[var(--border)] bg-[var(--sunken)] p-0.5 text-xs">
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
                    className={`rounded-lg px-3 py-1 transition-colors ${
                      mode === value
                        ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-xs'
                        : 'text-[var(--faint)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={playReferenceTone}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--border2)] bg-[var(--sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] hover:bg-[var(--track)]"
                >
                  <Volume2 className="size-3.5 text-[rgb(var(--acc))]" aria-hidden />
                  听参考音
                </button>
                <button
                  type="button"
                  onClick={() => setTunedStrings([])}
                  className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-xs text-[var(--muted)] hover:bg-[var(--sunken)]"
                  title="清空已调标记"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  <span>已调 {tunedStrings.length}/6</span>
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
              <TunerGauge result={result} />
            </div>

            {/* 6-String Selection Grid */}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {STRINGS.map((s, i) => {
                const isActive = i === activeIdx
                const isTuned = tunedStrings.includes(i)
                return (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => {
                      setMode('manual')
                      setSelectedIdx(i)
                    }}
                    className={`relative overflow-hidden rounded-2xl border px-2 py-2 text-center transition-all ${
                      isActive
                        ? 'border-[rgb(var(--acc))] bg-[rgb(var(--acc))] text-white shadow-[0_0_22px_rgb(var(--acc)/0.35)]'
                        : isTuned
                          ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-700 shadow-[0_0_14px_rgba(16,185,129,0.18)] dark:text-emerald-300'
                          : 'border-[var(--border)] bg-gradient-to-b from-[var(--sunken)] to-[var(--sunken)]/70 text-[var(--muted)] shadow-sm hover:border-[var(--border2)] hover:bg-[var(--sunken)]'
                    }`}
                  >
                    {isTuned && !isActive && (
                      <Check className="absolute right-1.5 top-1.5 size-3 text-emerald-500" aria-hidden />
                    )}
                    {/* Mini string line on top, drawn at the string's real relative gauge */}
                    <span
                      aria-hidden
                      className="mx-auto mb-2 block rounded-full"
                      style={{
                        width: '62%',
                        height: `${3 - i * 0.35}px`,
                        background: isActive
                          ? 'rgba(255,255,255,0.95)'
                          : isTuned
                            ? '#10b981'
                            : 'linear-gradient(90deg, transparent, var(--faint), transparent)',
                        boxShadow: isActive || isTuned ? '0 0 8px currentColor' : undefined,
                      }}
                    />
                    <span className="block text-base font-extrabold leading-none">
                      {frequencyToPitch(midiToFrequency(targets[i])).note}
                    </span>
                    <span
                      className={`mt-1 block text-[11px] font-medium ${
                        isActive ? 'text-white/85' : 'text-[var(--faint)]'
                      }`}
                    >
                      {s.no}弦
                    </span>
                    <span
                      className={`mt-0.5 block text-[11px] tabular-nums ${
                        isActive ? 'text-white/80' : 'text-[var(--faint)]'
                      }`}
                    >
                      {targetFreq(i).toFixed(1)} Hz
                    </span>
                  </button>
                )
              })}
            </div>

            {source === 'real' ? (
              <LiveWaveform ringRef={ringRef} ringPosRef={ringPosRef} />
            ) : (
              <InputWaveform samples={samples} gain={gain} />
            )}
          </section>

          {/* Right Column */}
          <div className="flex min-h-0 flex-col gap-3">
            <HeadstockGuide
              stringIdx={activeIdx}
              noteName={frequencyToPitch(midiToFrequency(targets[activeIdx])).note}
              tunedStrings={tunedStrings}
              dirKind={dir.kind}
              onSelectString={(idx) => {
                setMode('manual')
                setSelectedIdx(idx)
              }}
            />

            <section className="shrink-0 rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-3.5 shadow-sm">
              <h2 className="text-sm font-bold">新手防断弦调音技巧</h2>
              <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-[var(--muted)]">
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                    1
                  </span>
                  <span>每拨响一次再微调弦钮，拧的时候耳朵跟着听音高变化，不要闷头狂拧。</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                    2
                  </span>
                  <span>如果指针偏高，先稍微往回拧松到偏低，再慢慢拧紧到绿色区域（更不易跑音）。</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc)/0.16)] text-[10px] font-bold text-[rgb(var(--acc))]">
                    3
                  </span>
                  <span>6 弦到 1 弦全部变绿后，建议从 6 弦再快速复查一遍（琴颈张力变化会让先调的弦微降）。</span>
                </li>
              </ol>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}

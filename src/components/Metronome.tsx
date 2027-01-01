import { useEffect, useRef, useState } from 'react'
import { Minus, Pause, Play, Plus } from 'lucide-react'

const MIN_BPM = 40
const MAX_BPM = 208

const PRESET_BPM = [60, 80, 100, 120] as const

const stepClass =
  'flex h-8 min-w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--sunken)]/60 px-1 text-[11px] font-semibold tabular-nums text-[var(--muted)] transition-all hover:border-[var(--border2)] hover:bg-[var(--sunken)] hover:text-[var(--text)] active:scale-95'

export default function Metronome() {
  const [bpm, setBpm] = useState(92)
  const [running, setRunning] = useState(false)
  const [beat, setBeat] = useState(0)
  const ctxRef = useRef<AudioContext | null>(null)
  const timerRef = useRef<number | null>(null)
  const nextTimeRef = useRef(0)
  const beatRef = useRef(0)
  const bpmRef = useRef(bpm)

  useEffect(() => {
    bpmRef.current = bpm
  }, [bpm])

  const stop = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => stop, [])

  const scheduleClick = (time: number, accent: boolean) => {
    const ctx = ctxRef.current
    if (!ctx) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = accent ? 2000 : 1200
    gain.gain.setValueAtTime(accent ? 0.22 : 0.13, time)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.045)
    osc.connect(gain).connect(ctx.destination)
    osc.start(time)
    osc.stop(time + 0.05)
  }

  const toggle = () => {
    if (running) {
      stop()
      setRunning(false)
      return
    }
    ctxRef.current ??= new AudioContext()
    const ctx = ctxRef.current
    void ctx.resume()
    beatRef.current = 0
    nextTimeRef.current = ctx.currentTime + 0.06
    timerRef.current = window.setInterval(() => {
      while (nextTimeRef.current < ctx.currentTime + 0.12) {
        const b = beatRef.current % 4
        const at = nextTimeRef.current
        scheduleClick(at, b === 0)
        window.setTimeout(() => setBeat(b), Math.max(0, (at - ctx.currentTime) * 1000))
        nextTimeRef.current += 60 / bpmRef.current
        beatRef.current++
      }
    }, 25)
    setRunning(true)
  }

  const adjust = (delta: number) =>
    setBpm((v) => Math.min(MAX_BPM, Math.max(MIN_BPM, v + delta)))

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold tracking-tight text-[var(--text)]">
          节拍器 <span className="font-normal text-[var(--faint)]">· 4/4</span>
        </p>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--faint)]">
          <span
            className={`size-1.5 rounded-full ${
              running ? 'animate-pulse bg-emerald-500' : 'bg-[var(--track)]'
            }`}
            aria-hidden
          />
          {running ? '运行中' : '已暂停'}
        </span>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => adjust(-5)}
            aria-label="BPM 减五"
            className={stepClass}
          >
            -5
          </button>
          <button
            type="button"
            onClick={() => adjust(-1)}
            aria-label="BPM 减一"
            className={stepClass}
          >
            <Minus className="size-3.5" aria-hidden />
          </button>
        </div>
        <div className="flex items-baseline justify-center">
          <span className="text-3xl font-bold leading-none tabular-nums text-[var(--text)]">
            {bpm}
          </span>
          <span className="ml-1 text-[10px] font-semibold text-[var(--faint)]">BPM</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => adjust(1)}
            aria-label="BPM 加一"
            className={stepClass}
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => adjust(5)}
            aria-label="BPM 加五"
            className={stepClass}
          >
            +5
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-1.5" aria-label="常用速度">
        {PRESET_BPM.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setBpm(value)}
            aria-label={`常用速度 ${value} BPM`}
            aria-pressed={bpm === value}
            className={`rounded-lg border px-2 py-1.5 text-xs font-semibold tabular-nums transition-colors ${
              bpm === value
                ? 'border-[rgb(var(--acc)/0.55)] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))] ring-1 ring-[rgb(var(--acc)/0.25)]'
                : 'border-[var(--border)] bg-[var(--sunken)]/60 text-[var(--muted)] hover:border-[var(--border2)] hover:text-[var(--text)]'
            }`}
          >
            {value}
          </button>
        ))}
      </div>

      <div className="mt-3.5 grid grid-cols-4 gap-1.5" aria-hidden>
        {[0, 1, 2, 3].map((i) => {
          const active = running && beat === i
          return (
            <span
              key={i}
              className={`flex flex-col items-center gap-1 rounded-lg border py-1.5 transition-all duration-100 ${
                active
                  ? i === 0
                    ? 'border-orange-500/45 bg-orange-500/10 shadow-[0_0_12px_rgb(249_115_22/0.4)]'
                    : 'border-[rgb(var(--acc)/0.4)] bg-[rgb(var(--acc)/0.12)] shadow-[0_0_12px_rgb(var(--acc)/0.35)]'
                  : 'border-[var(--border)] bg-[var(--sunken)]/50'
              }`}
            >
              <span
                className={`size-2 rounded-full transition-colors ${
                  active
                    ? i === 0
                      ? 'bg-orange-500 shadow-[0_0_8px_rgb(249_115_22/0.8)]'
                      : 'bg-[rgb(var(--acc))] shadow-[0_0_8px_rgb(var(--acc)/0.7)]'
                    : 'bg-[var(--track)]'
                }`}
              />
              <span
                className={`text-[10px] font-semibold leading-none tabular-nums ${
                  active
                    ? i === 0
                      ? 'text-orange-500'
                      : 'text-[rgb(var(--acc))]'
                    : 'text-[var(--ghost)]'
                }`}
              >
                {i + 1}
              </span>
            </span>
          )
        })}
      </div>

      <button
        type="button"
        onClick={toggle}
        aria-pressed={running}
        aria-label={running ? '暂停节拍器' : '开启节拍器'}
        title={running ? '暂停节拍器' : '开启节拍器'}
        className="mt-3.5 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[rgb(var(--acc))] text-sm font-semibold text-white shadow-sm ring-1 ring-[rgb(var(--acc)/0.35)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--acc)/0.4)]"
      >
        {running ? (
          <Pause className="size-4" aria-hidden />
        ) : (
          <Play className="size-4 translate-x-px" aria-hidden />
        )}
        {running ? '暂停' : '开始'}
      </button>
    </div>
  )
}

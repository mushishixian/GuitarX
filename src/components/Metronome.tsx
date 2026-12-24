import { useEffect, useRef, useState } from 'react'
import { Minus, Pause, Play, Plus } from 'lucide-react'

const MIN_BPM = 40
const MAX_BPM = 208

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
    <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5  ">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-pressed={running}
          aria-label={running ? '暂停节拍器' : '开启节拍器'}
          title={running ? '暂停节拍器' : '开启节拍器'}
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--acc))] text-white transition-colors hover:bg-[rgb(var(--acc))]"
        >
          {running ? (
            <Pause className="size-4" aria-hidden />
          ) : (
            <Play className="size-4 translate-x-px" aria-hidden />
          )}
        </button>
        <p className="min-w-0 flex-1 whitespace-nowrap text-sm font-medium">节拍器</p>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => adjust(-1)}
            aria-label="BPM 减一"
            className="rounded-md border border-[var(--border)] p-1 text-[var(--faint)] transition-colors hover:bg-[var(--sunken)]   dark:hover:bg-[var(--sunken)]"
          >
            <Minus className="size-3.5" aria-hidden />
          </button>
          <span className="w-11 text-center text-sm font-medium tabular-nums">
            {bpm}
            <span className="ml-0.5 text-[10px] font-normal text-[var(--faint)]">BPM</span>
          </span>
          <button
            type="button"
            onClick={() => adjust(1)}
            aria-label="BPM 加一"
            className="rounded-md border border-[var(--border)] p-1 text-[var(--faint)] transition-colors hover:bg-[var(--sunken)]   dark:hover:bg-[var(--sunken)]"
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>
      <div className="mt-2 flex justify-between px-1" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={`size-1.5 rounded-full transition-colors ${
              running && beat === i
                ? i === 0
                  ? 'bg-orange-500'
                  : 'bg-[rgb(var(--acc))]'
                : 'bg-[var(--track)] '
            }`}
          />
        ))}
      </div>
    </div>
  )
}

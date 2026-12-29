import { useEffect, useRef, useState } from 'react'
import { Check, RotateCcw, X } from 'lucide-react'

import type { AudioFramePacket, GuitarInputHandle } from '@/audio/input'
import {
  analyzeOpenStringCapture,
  buildPickupCalibrationProfile,
  measureSilenceFloor,
  summarizeTuningWarnings,
  OPEN_STRING_CALIBRATION_SPECS,
  type PickupCalibrationProfile,
  type StringCalibrationSample,
} from '@/audio/pickupCalibration'
import { clearPickupProfile, savePickupProfile } from '@/db/pickupProfileDb'

export interface PickupCalibrationWizardProps {
  profile: PickupCalibrationProfile | null
  getHandle: () => GuitarInputHandle | null
  ensureHandle?: () => Promise<GuitarInputHandle | null>
  deviceLabel?: string
  onSaved: (profile: PickupCalibrationProfile) => void
  onCleared: () => void
  onClose?: () => void
  variant?: 'card' | 'modal'
}

type WizardPhase = 'idle' | 'silence' | 'string' | 'done'

const SILENCE_SEC = 2.0
const CAPTURE_SEC = 0.95
const PREROLL_SEC = 0.05
const RING_SIZE = 16384

function concatChunks(chunks: Float32Array[]): Float32Array {
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Float32Array(total)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

function rmsToDbText(rms: number): string {
  if (!(rms > 1e-6)) return '-∞'
  return `${Math.round(20 * Math.log10(rms))} dB`
}

function centsText(cents: number): string {
  return `${cents > 0 ? '+' : ''}${cents}c`
}

function ProfileDetails({ profile }: { profile: PickupCalibrationProfile }) {
  const warnings = summarizeTuningWarnings(profile)
  const sorted = [...profile.strings].sort((a, b) => a.stringIdx - b.stringIdx)
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
          <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
          已校准拾音器
        </span>
        <span className="text-[11px] text-[var(--faint)]">
          {new Date(profile.calibratedAt).toLocaleString()}
          {profile.deviceLabel ? ` · ${profile.deviceLabel}` : ''}
          {` · 底噪 ${rmsToDbText(profile.recommendedNoiseFloor)}FS`}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {sorted.map((s) => {
          const spec = OPEN_STRING_CALIBRATION_SPECS[s.stringIdx]
          const inTune = Math.abs(s.cents) <= 10
          return (
            <div
              key={s.stringIdx}
              className="rounded-lg border border-[var(--border)] bg-[var(--sunken)]/60 px-1.5 py-1 text-center"
            >
              <div className="text-[11px] font-semibold text-[var(--text)]">
                {spec ? spec.label : `${6 - s.stringIdx}弦`}
              </div>
              <div
                className={`text-[11px] font-bold tabular-nums ${
                  inTune
                    ? 'text-emerald-600 dark:text-emerald-300'
                    : 'text-amber-600 dark:text-amber-300'
                }`}
              >
                {centsText(s.cents)}
              </div>
              <div className="text-[10px] tabular-nums text-[var(--faint)]">
                HF {s.hfCeiling.toFixed(2)}
              </div>
            </div>
          )
        })}
      </div>
      {warnings.length > 0 && (
        <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
          {warnings.map((w) => w.text).join(' · ')} — 建议用调音器微调对应弦
        </p>
      )}
    </div>
  )
}

export default function PickupCalibrationWizard({
  profile,
  getHandle,
  ensureHandle,
  deviceLabel,
  onSaved,
  onCleared,
  onClose,
  variant = 'card',
}: PickupCalibrationWizardProps) {
  const [phase, setPhase] = useState<WizardPhase>('idle')
  const [stringIdx, setStringIdx] = useState(0)
  const [doneIdxs, setDoneIdxs] = useState<number[]>([])
  const [silenceProgress, setSilenceProgress] = useState(0)
  const [liveLevel, setLiveLevel] = useState(0)
  const [capturing, setCapturing] = useState(false)
  const [retryMsg, setRetryMsg] = useState<string | null>(null)
  const [flashMsg, setFlashMsg] = useState<string | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [doneProfile, setDoneProfile] = useState<PickupCalibrationProfile | null>(null)

  const genRef = useRef(0)
  const unsubRef = useRef<(() => void) | null>(null)
  const timeoutsRef = useRef<number[]>([])
  const phaseRef = useRef<WizardPhase>('idle')
  const stringIdxRef = useRef(0)
  const samplesByIdxRef = useRef<Map<number, StringCalibrationSample>>(new Map())
  const silenceChunksRef = useRef<Float32Array[]>([])
  const silenceCountRef = useRef(0)
  const silenceResultRef = useRef<{ silenceRms: number; silencePeakRms: number } | null>(null)
  const sampleRateRef = useRef(48000)
  const ringRef = useRef<Float32Array>(new Float32Array(RING_SIZE))
  const ringPosRef = useRef(0)
  const ringFilledRef = useRef(0)
  const captureRef = useRef<{ chunks: Float32Array[]; count: number } | null>(null)
  const waitRef = useRef<{ startedAt: number; sawBelow: boolean; slowRms: number } | null>(null)
  const lastLevelPushRef = useRef(0)

  const propsRef = useRef({ onSaved, onCleared, onClose, deviceLabel, getHandle, ensureHandle })
  useEffect(() => {
    propsRef.current = { onSaved, onCleared, onClose, deviceLabel, getHandle, ensureHandle }
  })

  const setPhaseBoth = (next: WizardPhase) => {
    phaseRef.current = next
    setPhase(next)
  }
  const setStringIdxBoth = (next: number) => {
    stringIdxRef.current = next
    setStringIdx(next)
  }

  const pushToRing = (samples: Float32Array) => {
    const ring = ringRef.current
    let pos = ringPosRef.current
    for (let i = 0; i < samples.length; i++) {
      ring[pos] = samples[i]
      pos++
      if (pos >= RING_SIZE) pos = 0
      if (ringFilledRef.current < RING_SIZE) ringFilledRef.current++
    }
    ringPosRef.current = pos
  }

  const tailRms = (len: number): number => {
    const n = Math.min(len, ringFilledRef.current)
    if (n <= 0) return 0
    const ring = ringRef.current
    let idx = (ringPosRef.current - n + RING_SIZE) % RING_SIZE
    let sumSq = 0
    for (let i = 0; i < n; i++) {
      const s = ring[idx]
      sumSq += s * s
      idx++
      if (idx >= RING_SIZE) idx = 0
    }
    return Math.sqrt(sumSq / n)
  }

  const tailSlice = (len: number): Float32Array => {
    const n = Math.min(len, ringFilledRef.current)
    const out = new Float32Array(n)
    const ring = ringRef.current
    let idx = (ringPosRef.current - n + RING_SIZE) % RING_SIZE
    for (let i = 0; i < n; i++) {
      out[i] = ring[idx]
      idx++
      if (idx >= RING_SIZE) idx = 0
    }
    return out
  }

  const triggerThreshold = (): number =>
    Math.max((silenceResultRef.current?.silencePeakRms ?? 0.002) * 3.5, 0.012)

  const resetWait = () => {
    const sr = sampleRateRef.current
    const blockLen = Math.max(64, Math.round(sr * 0.022))
    const rms = tailRms(blockLen)
    waitRef.current = {
      startedAt: performance.now(),
      sawBelow: rms < triggerThreshold(),
      slowRms: rms,
    }
  }

  const clearTimers = () => {
    for (const t of timeoutsRef.current) window.clearTimeout(t)
    timeoutsRef.current = []
  }

  const unsubscribe = () => {
    unsubRef.current?.()
    unsubRef.current = null
  }

  const cancelWizard = (closeAfter: boolean) => {
    genRef.current++
    clearTimers()
    unsubscribe()
    captureRef.current = null
    waitRef.current = null
    silenceChunksRef.current = []
    silenceCountRef.current = 0
    setCapturing(false)
    setRetryMsg(null)
    setFlashMsg(null)
    setSilenceProgress(0)
    setPhaseBoth('idle')
    if (closeAfter) propsRef.current.onClose?.()
  }

  useEffect(() => {
    const gen = genRef
    const timeouts = timeoutsRef
    const unsub = unsubRef
    return () => {
      gen.current++
      for (const t of timeouts.current) window.clearTimeout(t)
      unsub.current?.()
      unsub.current = null
    }
  }, [])

  const startWizard = async () => {
    setStartError(null)
    setRetryMsg(null)
    setFlashMsg(null)
    setDoneProfile(null)
    setDoneIdxs([])
    samplesByIdxRef.current.clear()
    silenceResultRef.current = null
    captureRef.current = null
    waitRef.current = null
    silenceChunksRef.current = []
    silenceCountRef.current = 0
    ringRef.current.fill(0)
    ringPosRef.current = 0
    ringFilledRef.current = 0
    setSilenceProgress(0)
    setLiveLevel(0)

    let handle = propsRef.current.getHandle()
    if (!handle && propsRef.current.ensureHandle) {
      setStarting(true)
      try {
        handle = await propsRef.current.ensureHandle()
      } catch {
        handle = null
      } finally {
        setStarting(false)
      }
    }
    if (!handle) {
      setStartError('未检测到声卡输入：请先开启声卡监听（或允许麦克风权限）后重试。')
      return
    }

    const gen = ++genRef.current
    sampleRateRef.current = handle.sampleRate
    setStringIdxBoth(0)
    setPhaseBoth('silence')
    unsubscribe()

    const finishCapture = (sr: number) => {
      const cap = captureRef.current
      if (!cap) return
      captureRef.current = null
      setCapturing(false)
      const merged = concatChunks(cap.chunks)
      const idx = stringIdxRef.current
      const spec = OPEN_STRING_CALIBRATION_SPECS[idx]
      const res = analyzeOpenStringCapture(merged, sr, idx, {
        silencePeakRms: silenceResultRef.current?.silencePeakRms,
      })
      if (!res.ok) {
        setRetryMsg(res.reason)
        setFlashMsg(null)
        resetWait()
        return
      }
      samplesByIdxRef.current.set(idx, res.sample)
      setDoneIdxs([...samplesByIdxRef.current.keys()])
      setRetryMsg(null)
      setFlashMsg(
        `✓ ${spec?.label ?? ''}已采（${centsText(res.sample.cents)} · 清晰度 ${Math.round(res.sample.medianClarity * 100)}%）`,
      )
      const timer = window.setTimeout(() => {
        if (gen !== genRef.current) return
        if (idx >= OPEN_STRING_CALIBRATION_SPECS.length - 1) {
          const silence = silenceResultRef.current
          const built = buildPickupCalibrationProfile({
            silenceRms: silence?.silenceRms ?? 0,
            silencePeakRms: silence?.silencePeakRms ?? 0.002,
            strings: [...samplesByIdxRef.current.values()],
            sampleRate: sr,
            deviceLabel:
              propsRef.current.deviceLabel ||
              handle.stream.getAudioTracks()[0]?.label ||
              '',
          })
          unsubscribe()
          setDoneProfile(built)
          setPhaseBoth('done')
          void savePickupProfile(built)
          propsRef.current.onSaved(built)
        } else {
          setFlashMsg(null)
          setStringIdxBoth(idx + 1)
          resetWait()
        }
      }, 450)
      timeoutsRef.current.push(timer)
    }

    const onFrame = (pkt: AudioFramePacket) => {
      if (gen !== genRef.current) return
      const sr = pkt.sampleRate
      sampleRateRef.current = sr
      pushToRing(pkt.samples)
      const blockLen = Math.max(64, Math.round(sr * 0.022))
      const rms = tailRms(blockLen)

      const now = performance.now()
      const due = now - lastLevelPushRef.current >= 90
      if (due) {
        lastLevelPushRef.current = now
        const db = rms > 1e-6 ? 20 * Math.log10(rms) : -60
        setLiveLevel(Math.max(0, Math.min(1, (db + 60) / 60)))
        if (phaseRef.current === 'silence') {
          setSilenceProgress(
            Math.min(1, silenceCountRef.current / Math.max(1, SILENCE_SEC * sr)),
          )
        }
      }

      if (phaseRef.current === 'silence') {
        silenceChunksRef.current.push(pkt.samples.slice())
        silenceCountRef.current += pkt.samples.length
        if (silenceCountRef.current >= SILENCE_SEC * sr) {
          const silencePcm = concatChunks(silenceChunksRef.current)
          const measured = measureSilenceFloor(silencePcm, sr)
          silenceResultRef.current = {
            silenceRms: measured.silenceRms,
            silencePeakRms: measured.silencePeakRms,
          }
          silenceChunksRef.current = []
          silenceCountRef.current = 0
          setSilenceProgress(1)
          setStringIdxBoth(0)
          setPhaseBoth('string')
          resetWait()
        }
        return
      }

      if (phaseRef.current !== 'string') return

      const cap = captureRef.current
      if (cap) {
        cap.chunks.push(pkt.samples.slice())
        cap.count += pkt.samples.length
        if (cap.count >= CAPTURE_SEC * sr) finishCapture(sr)
        return
      }

      const wait = waitRef.current
      if (!wait) return
      const thr = triggerThreshold()
      if (rms < thr) wait.sawBelow = true
      const elapsed = now - wait.startedAt
      const freshPluckOverTail =
        elapsed >= 250 && rms >= thr && rms > wait.slowRms * 1.75 && rms - wait.slowRms > thr * 0.5
      const cleanPluck = wait.sawBelow && elapsed >= 150 && rms >= thr
      wait.slowRms = wait.slowRms * 0.88 + rms * 0.12
      if (!cleanPluck && !freshPluckOverTail) return
      const preLen = Math.min(ringFilledRef.current, Math.round(sr * PREROLL_SEC))
      captureRef.current = {
        chunks: preLen > 0 ? [tailSlice(preLen)] : [],
        count: preLen,
      }
      setCapturing(true)
      setRetryMsg(null)
      setFlashMsg(null)
    }

    unsubRef.current = handle.subscribeFrames(onFrame)
  }

  const handleRetest = () => {
    captureRef.current = null
    setCapturing(false)
    setRetryMsg(null)
    setFlashMsg(null)
    const idx = stringIdxRef.current
    if (samplesByIdxRef.current.has(idx)) {
      samplesByIdxRef.current.delete(idx)
      setDoneIdxs([...samplesByIdxRef.current.keys()])
    }
    resetWait()
  }

  const handleRestoreDefault = () => {
    void (async () => {
      await clearPickupProfile()
      setDoneProfile(null)
      propsRef.current.onCleared()
    })()
  }

  const handleFinish = () => {
    genRef.current++
    clearTimers()
    unsubscribe()
    setPhaseBoth('idle')
    propsRef.current.onClose?.()
  }

  const currentSpec = OPEN_STRING_CALIBRATION_SPECS[stringIdx]
  const shellClass =
    variant === 'modal'
      ? 'w-full max-w-xl rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-4 shadow-2xl'
      : 'rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4'

  return (
    <section className={shellClass} aria-label="拾音器空弦校准">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-bold text-[var(--text)]">拾音器空弦校准</h3>
        <span className="text-[11px] text-[var(--faint)]">15 秒 · 左手不用按品</span>
        {onClose && variant === 'modal' && (
          <button
            type="button"
            onClick={() => cancelWizard(true)}
            aria-label="关闭校准"
            className="ml-auto rounded-lg border border-[var(--border)] bg-[var(--sunken)] p-1.5 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        )}
      </div>

      {phase === 'idle' && (
        <div className="mt-2">
          {profile ? (
            <>
              <ProfileDetails profile={profile} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => void startWizard()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[rgb(var(--acc))] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  重新校准
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefault}
                  className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
                >
                  恢复默认
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                左手不用按品，安静 2 秒 + 依次拨响 6→1 空弦，15 秒自动建立你这把琴的拾音器指纹。
              </p>
              <button
                type="button"
                disabled={starting}
                onClick={() => void startWizard()}
                className="mt-3 rounded-lg bg-[rgb(var(--acc))] px-3.5 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {starting ? '正在开启声卡…' : '开始 15 秒空弦校准'}
              </button>
            </>
          )}
          {startError && (
            <p className="mt-2 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-500">
              {startError}
            </p>
          )}
        </div>
      )}

      {phase === 'silence' && (
        <div className="mt-3">
          <p className="text-sm font-medium text-[var(--text)]">
            请松开琴弦，保持安静 2 秒测底噪…
          </p>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--track)]">
            <div
              className="h-full rounded-full bg-[rgb(var(--acc))] transition-[width] duration-100"
              style={{ width: `${Math.round(silenceProgress * 100)}%` }}
            />
          </div>
          <div className="mt-3">
            <button
              type="button"
              onClick={() => cancelWizard(true)}
              className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {phase === 'string' && currentSpec && (
        <div className="mt-3">
          <ol className="flex flex-wrap gap-1.5" aria-label="校准弦序进度">
            {OPEN_STRING_CALIBRATION_SPECS.map((spec) => {
              const done = doneIdxs.includes(spec.stringIdx)
              const current = spec.stringIdx === stringIdx
              return (
                <li
                  key={spec.stringIdx}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    done
                      ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                      : current
                        ? 'animate-pulse border-[rgb(var(--acc)/0.6)] bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                        : 'border-[var(--border)] bg-[var(--sunken)]/60 text-[var(--faint)]'
                  }`}
                >
                  {done && <Check className="size-3" aria-hidden />}
                  {spec.label}
                </li>
              )
            })}
          </ol>
          <p className="mt-3 text-base font-bold text-[var(--text)]">
            请轻拨 {currentSpec.label}（{currentSpec.hint}空弦），左手不要按品，自然响 1 秒
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--faint)]">
            {capturing ? '采集中…请让琴弦自然衰减' : '等待拨弦…电平条有反应后会自动采集'}
          </p>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--track)]">
            <div
              className={`h-full rounded-full transition-[width] duration-75 ${
                capturing ? 'bg-[rgb(var(--acc))]' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.round(liveLevel * 100)}%` }}
            />
          </div>
          {flashMsg && (
            <p className="mt-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
              {flashMsg}
            </p>
          )}
          {retryMsg && (
            <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
              {retryMsg}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRetest}
              className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
            >
              重测此弦
            </button>
            <button
              type="button"
              onClick={() => cancelWizard(true)}
              className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {phase === 'done' && doneProfile && (
        <div className="mt-2">
          <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-300">
            校准完成，已生效
          </p>
          <ProfileDetails profile={doneProfile} />
          <button
            type="button"
            onClick={handleFinish}
            className="mt-3 rounded-lg bg-[rgb(var(--acc))] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            完成
          </button>
        </div>
      )}
    </section>
  )
}

import { Mic, SlidersHorizontal, Timer, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import type { AudioInputDevice, InputChannelMode } from '@/audio/input'
import type { LivePitchSnapshot } from '@/audio/realtimeTracker'
import { midiToNoteName } from '@/beginner/lessons'

interface AudioControlBarProps {
  devices: AudioInputDevice[]
  deviceId: string
  channelCount: number
  channelMode: InputChannelMode
  gain: number
  noiseFloor: number
  latencyOffsetMs: number
  levelRms: number
  liveRunning: boolean
  listenStarting: boolean
  ctxSuspended: boolean
  liveError: string | null
  deviceLabel: string | null
  livePitch: LivePitchSnapshot | null
  expectedMidi: number | null
  calibrating: boolean
  latencyCalibHits: number | null // null = idle, 0..6 = hits collected
  onToggleListen: () => void
  onDeviceChange: (deviceId: string) => void
  onChannelModeChange: (mode: InputChannelMode) => void
  onGainChange: (gain: number) => void
  onNoiseFloorChange: (floor: number) => void
  onLatencyOffsetChange: (ms: number) => void
  onCalibrateNoise: () => void
  onStartLatencyCalib: () => void
}

const CHANNEL_OPTIONS: Array<{ id: InputChannelMode; label: string }> = [
  { id: 'left', label: 'Ch1 左' },
  { id: 'right', label: 'Ch2 右' },
  { id: 'mix', label: '混音' },
]

export default function AudioControlBar({
  devices,
  deviceId,
  channelCount,
  channelMode,
  gain,
  noiseFloor,
  latencyOffsetMs,
  levelRms,
  liveRunning,
  listenStarting,
  ctxSuspended,
  liveError,
  deviceLabel,
  livePitch,
  expectedMidi,
  calibrating,
  latencyCalibHits,
  onToggleListen,
  onDeviceChange,
  onChannelModeChange,
  onGainChange,
  onNoiseFloorChange,
  onLatencyOffsetChange,
  onCalibrateNoise,
  onStartLatencyCalib,
}: AudioControlBarProps) {
  const [showTune, setShowTune] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  const drawerOpen = showTune || Boolean(liveError) || latencyCalibHits !== null

  useEffect(() => {
    if (!showTune) return
    const onPointerDown = (e: PointerEvent) => {
      if (latencyCalibHits !== null) return
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setShowTune(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [showTune, latencyCalibHits])

  const dbfs = levelRms > 1e-6 ? 20 * Math.log10(levelRms) : -60
  const meterPct = Math.max(0, Math.min(100, ((dbfs + 56) / 56) * 100))
  const floorDb = 20 * Math.log10(Math.max(noiseFloor, 1e-6))
  const floorPct = Math.max(0, Math.min(100, ((floorDb + 56) / 56) * 100))
  const active = levelRms >= noiseFloor

  const pitchMatch =
    livePitch && expectedMidi !== null ? livePitch.midi === expectedMidi && Math.abs(livePitch.cents) <= 35 : false
  const liveCents =
    livePitch && expectedMidi !== null && livePitch.midi === expectedMidi
      ? Math.round(1200 * Math.log2(livePitch.frequency / (440 * Math.pow(2, (expectedMidi - 69) / 12))))
      : livePitch?.cents ?? 0

  return (
    <div ref={wrapRef} className="relative">
      {/* Compact inline pill */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/70 px-2 py-1">
        <button
          type="button"
          onClick={onToggleListen}
          aria-busy={listenStarting}
          title={deviceLabel || '切换声卡监听'}
          className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-colors ${
            liveError
              ? 'bg-red-500/15 text-red-500'
              : liveRunning
                ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300'
                : listenStarting
                  ? 'animate-pulse bg-[rgb(var(--acc)/0.12)] text-[rgb(var(--acc))]'
                  : 'text-[var(--muted)] hover:bg-[var(--panel)]'
          }`}
        >
          <Mic className="size-3.5 shrink-0" aria-hidden />
          <span className="max-w-28 truncate">
            {liveError
              ? '声卡异常'
              : liveRunning
                ? ctxSuspended
                  ? '点页面唤醒'
                  : '声卡就绪'
                : listenStarting
                  ? '授权中…'
                  : '开启声卡'}
          </span>
        </button>

        {/* Mini level meter */}
        <div
          className="relative h-2 w-14 overflow-hidden rounded-full bg-[var(--track)]"
          title={`电平 ${dbfs <= -58 ? '-∞' : dbfs.toFixed(1)} dBFS / 门限 ${floorDb.toFixed(1)} dBFS`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-75 ${
              levelRms > 0.96 ? 'bg-red-500' : active ? 'bg-emerald-500' : 'bg-[var(--ghost)]'
            }`}
            style={{ width: `${meterPct}%` }}
          />
          <span
            className="absolute top-0 h-full w-0.5 bg-amber-400"
            style={{ left: `${floorPct}%` }}
            aria-hidden
          />
        </div>

        {/* Live pitch badge */}
        <div
          className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] tabular-nums ${
            !livePitch
              ? 'border-[var(--border)] text-[var(--faint)]'
              : pitchMatch
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
          }`}
        >
          <span className="font-semibold">{livePitch ? livePitch.note : '--'}</span>
          {livePitch && (
            <span className="hidden sm:inline">
              {liveCents > 0 ? '+' : ''}
              {liveCents}c
            </span>
          )}
          {expectedMidi !== null && (
            <span className="hidden text-[var(--faint)] md:inline">→{midiToNoteName(expectedMidi)}</span>
          )}
        </div>

        {latencyOffsetMs !== 0 && (
          <span className="hidden items-center gap-0.5 rounded-md bg-[var(--panel)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--muted)] sm:inline-flex">
            {latencyOffsetMs > 0 ? `+${latencyOffsetMs}` : latencyOffsetMs}ms
          </span>
        )}

        <button
          type="button"
          onClick={() => setShowTune((v) => !v)}
          className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors ${
            drawerOpen
              ? 'bg-[rgb(var(--acc)/0.14)] font-medium text-[rgb(var(--acc))]'
              : 'text-[var(--muted)] hover:bg-[var(--panel)]'
          }`}
        >
          <SlidersHorizontal className="size-3.5" aria-hidden />
          <span>校准</span>
        </button>
      </div>

      {/* Floating calibration & device popover */}
      {drawerOpen && (
        <div className="absolute right-0 top-full z-40 mt-2 w-[min(92vw,520px)] rounded-2xl border border-[var(--border2)] bg-[var(--panel)] p-3.5 text-xs text-[var(--muted)] shadow-2xl">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="font-semibold text-[var(--text)]">
              声卡设置与校准 {deviceLabel ? `· ${deviceLabel}` : ''}
            </span>
            {latencyCalibHits === null && !liveError && (
              <button
                type="button"
                onClick={() => setShowTune(false)}
                aria-label="关闭校准面板"
                className="rounded p-1 text-[var(--faint)] hover:bg-[var(--sunken)]"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {liveError && (
            <p className="mb-2.5 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-500">
              {liveError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={deviceId}
              aria-label="音频输入设备"
              onChange={(e) => onDeviceChange(e.target.value)}
              className="min-w-40 flex-1 rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="">默认输入设备</option>
              {devices.map((d, i) => (
                <option key={`${d.deviceId}-${i}`} value={d.deviceId}>
                  {d.label || `音频输入 ${i + 1}`}
                </option>
              ))}
            </select>

            {channelCount >= 2 && (
              <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--sunken)] p-0.5 text-xs">
                {CHANNEL_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChannelModeChange(opt.id)}
                    className={`rounded-md px-2 py-1 transition-colors ${
                      channelMode === opt.id
                        ? 'bg-[var(--panel)] font-medium text-[var(--text)] shadow-sm'
                        : 'text-[var(--faint)] hover:text-[var(--text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <span>增益</span>
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.1}
                value={gain}
                onChange={(e) => onGainChange(Number(e.target.value))}
                className="w-20 accent-[rgb(var(--acc))]"
              />
              <span className="w-8 tabular-nums">{gain.toFixed(1)}×</span>
            </label>

            <label className="flex items-center gap-2">
              <span>门限</span>
              <input
                type="range"
                min={0.002}
                max={0.08}
                step={0.001}
                value={noiseFloor}
                onChange={(e) => onNoiseFloorChange(Number(e.target.value))}
                className="w-24 accent-[rgb(var(--acc))]"
              />
              <span className="w-11 tabular-nums">{floorDb.toFixed(0)} dB</span>
            </label>

            <button
              type="button"
              disabled={!liveRunning || calibrating}
              onClick={onCalibrateNoise}
              className="rounded-lg border border-[var(--border)] bg-[var(--sunken)] px-2.5 py-1 hover:bg-[var(--track)] disabled:opacity-50"
            >
              {calibrating ? '采样中…' : '一键测噪'}
            </button>
          </div>

          {/* 5-second Latency Calibration */}
          <div className="mt-3 flex flex-wrap items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--sunken)]/60 p-2.5">
            <button
              type="button"
              disabled={!liveRunning || latencyCalibHits !== null}
              onClick={onStartLatencyCalib}
              className="flex items-center gap-1.5 rounded-lg bg-[rgb(var(--acc))] px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              <Timer className="size-3.5" aria-hidden />
              {latencyCalibHits !== null ? '校准中：跟节拍拨空弦…' : '节拍延迟校准（5秒）'}
            </button>

            {latencyCalibHits !== null && (
              <span className="flex items-center gap-1.5">
                {Array.from({ length: 6 }, (_, i) => (
                  <span
                    key={i}
                    className={`size-2.5 rounded-full ${
                      i < latencyCalibHits ? 'bg-emerald-500' : 'bg-[var(--ghost)]/40'
                    }`}
                  />
                ))}
                <span className="tabular-nums text-[var(--faint)]">{latencyCalibHits}/6</span>
              </span>
            )}

            <label className="ml-auto flex items-center gap-2">
              <span>补偿</span>
              <input
                type="range"
                min={-100}
                max={250}
                step={2}
                value={latencyOffsetMs}
                onChange={(e) => onLatencyOffsetChange(Number(e.target.value))}
                className="w-20 accent-[rgb(var(--acc))]"
              />
              <span className="w-11 tabular-nums font-medium">
                {latencyOffsetMs > 0 ? `+${latencyOffsetMs}` : latencyOffsetMs}ms
              </span>
            </label>
          </div>
        </div>
      )}
    </div>
  )
}

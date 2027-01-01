import { audioLog } from '@/audio/debugLog'

export interface AudioInputDevice {
  deviceId: string
  label: string
  groupId: string
}

export interface AudioOutputDevice {
  deviceId: string
  label: string
  groupId: string
}

export type InputChannelMode = 'mix' | 'left' | 'right'
export type MonitorToneMode = 'warm' | 'raw'

export function formatMissingDefaultMicError(label: string): string {
  return `未找到默认麦克风「${label || '已设定的设备'}」，请检查是否已插好或被系统禁用，或手动切换其他设备。`
}

export interface AudioFramePacket {
  samples: Float32Array
  sampleRate: number
  /** AudioContext clock timestamp corresponding to the END of this chunk (seconds). */
  audioTimeSec: number
  /** Peak absolute amplitude of this chunk (pre-filter not needed; post-channel/gain). */
  peak: number
  /** True when delivered directly by AudioWorklet (zero dropped samples). */
  usingWorklet: boolean
}

export interface GuitarInputOptions {
  /** Which channel of a stereo interface to monitor (default: 'mix'). */
  channelMode?: InputChannelMode
  /** Optional software gain multiplier (default: 1). */
  gain?: number
  /** Optional high-pass filter cutoff in Hz to remove DC offset/rumble (default: 0 = bypass). */
  highPassHz?: number
  /** Analyser FFT size (default: 8192 for Tuner compatibility; pass 4096 for lower latency). */
  fftSize?: number
  /** Enable AudioWorklet low-latency chunk streaming (default: true). */
  enableWorklet?: boolean
  /** Route live input audio to speakers/headphones (default: false). */
  monitorEnabled?: boolean
  /** Live monitor output volume 0..1.5 (default: 0.85). */
  monitorVolume?: number
  /** Monitor EQ tone: 'warm' tames piezo/DI harshness at 4.5kHz; 'raw' passes 20kHz. */
  monitorTone?: MonitorToneMode
  /** Optional output device ID for AudioContext.setSinkId. */
  outputDeviceId?: string
}

/**
 * Enumerate audio input devices. Labels are empty until the browser has
 * granted microphone permission; call this again after starting capture.
 */
export async function listAudioInputs(): Promise<AudioInputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((d) => d.kind === 'audioinput')
    .map((d) => ({ deviceId: d.deviceId, label: d.label, groupId: d.groupId }))
}

export async function listAudioOutputs(): Promise<AudioOutputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((d) => d.kind === 'audiooutput')
    .map((d) => ({ deviceId: d.deviceId, label: d.label, groupId: d.groupId }))
}

type SinkCapableAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>
}

export function supportsOutputDeviceSelection(): boolean {
  return (
    'AudioContext' in globalThis &&
    typeof (AudioContext.prototype as unknown as { setSinkId?: unknown }).setSinkId === 'function'
  )
}

export interface GuitarInputHandle {
  stream: MediaStream
  context: AudioContext
  analyser: AnalyserNode
  sampleRate: number
  channelCount: number
  usingWorklet: boolean
  setChannelMode: (mode: InputChannelMode) => void
  setGain: (gain: number) => void
  setMonitorEnabled: (enabled: boolean) => void
  setMonitorVolume: (volume: number) => void
  setMonitorTone: (tone: MonitorToneMode) => void
  setOutputDevice: (sinkId: string) => Promise<void>
  playMonitorTestTone: () => Promise<void>
  /** Subscribe to contiguous mono PCM chunks on the audio clock. Returns unsubscribe fn. */
  subscribeFrames: (cb: (packet: AudioFramePacket) => void) => () => void
  stop: () => void
}

const WORKLET_CODE = `
class GuitarChunkProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunkSize = 256
    this.buf = new Float32Array(this.chunkSize)
    this.pos = 0
    this.peak = 0
  }
  process(inputs) {
    const input = inputs[0]
    if (!input || input.length === 0) return true
    const ch = input[0]
    if (!ch || ch.length === 0) return true
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i]
      const a = v < 0 ? -v : v
      if (a > this.peak) this.peak = a
      this.buf[this.pos++] = v
      if (this.pos >= this.chunkSize) {
        const out = this.buf
        const endSec = currentTime + (i + 1) / sampleRate
        this.port.postMessage({ samples: out, audioTimeSec: endSec, peak: this.peak }, [out.buffer])
        this.buf = new Float32Array(this.chunkSize)
        this.pos = 0
        this.peak = 0
      }
    }
    return true
  }
}
registerProcessor('guitarx-chunk-processor', GuitarChunkProcessor)
`

const workletReadyContexts = new WeakSet<AudioContext>()

async function ensureWorkletModule(context: AudioContext): Promise<boolean> {
  if (!('audioWorklet' in context) || !context.audioWorklet) return false
  if (workletReadyContexts.has(context)) return true
  try {
    const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' })
    const url = URL.createObjectURL(blob)
    try {
      await context.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    workletReadyContexts.add(context)
    return true
  } catch (e) {
    audioLog('input', 'AudioWorklet unavailable, falling back to rAF', {
      message: e instanceof Error ? e.message : String(e),
    })
    return false
  }
}

/**
 * Start capturing a (line-level / DI) guitar input with low latency.
 * Browser echo cancellation / noise suppression / AGC are disabled so the
 * DI signal is untouched. Supports selecting Ch1 (left), Ch2 (right), or mix
 * for multi-channel audio interfaces, plus optional high-pass filtering and
 * contiguous AudioWorklet chunk streaming.
 */
export async function startGuitarInput(
  deviceId?: string,
  options: GuitarInputOptions = {},
): Promise<GuitarInputHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前浏览器不支持 getUserMedia（需要 localhost 或 HTTPS 页面）。')
  }
  const context = new AudioContext({ latencyHint: 'interactive' })
  void context.resume().catch(() => undefined)

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 2 },
      },
    })
  } catch (e) {
    audioLog('input', 'getUserMedia error', {
      name: e instanceof DOMException ? e.name : 'Error',
      message: e instanceof Error ? e.message : String(e),
    })
    void context.close().catch(() => undefined)
    throw e
  }

  void context.resume().catch(() => undefined)
  const track = stream.getAudioTracks()[0]
  const settings = track?.getSettings()
  const channelCount = Math.max(1, settings?.channelCount ?? 1)

  audioLog('input', 'capture started', {
    deviceId: deviceId ?? '(default)',
    sampleRate: context.sampleRate,
    channelCount,
    ctxState: context.state,
    baseLatencyMs: Math.round((context.baseLatency || 0) * 1000),
    trackLabel: track?.label,
    settings,
  })

  const source = context.createMediaStreamSource(stream)
  const splitter = context.createChannelSplitter(2)
  const leftGain = context.createGain()
  const rightGain = context.createGain()
  const monoBus = context.createGain()
  const inputGain = context.createGain()
  inputGain.gain.value = options.gain ?? 1

  const analyser = context.createAnalyser()
  analyser.fftSize = options.fftSize ?? 8192
  analyser.smoothingTimeConstant = 0

  const keepAlive = context.createGain()
  keepAlive.gain.value = 0

  source.connect(splitter)
  splitter.connect(leftGain, 0)
  splitter.connect(rightGain, 1)
  leftGain.connect(monoBus)
  rightGain.connect(monoBus)
  monoBus.connect(inputGain)

  let lastNode: AudioNode = inputGain
  let highPassNode: BiquadFilterNode | null = null
  if (options.highPassHz && options.highPassHz > 0) {
    highPassNode = context.createBiquadFilter()
    highPassNode.type = 'highpass'
    highPassNode.frequency.value = options.highPassHz
    highPassNode.Q.value = 0.707
    lastNode.connect(highPassNode)
    lastNode = highPassNode
  }

  lastNode.connect(analyser)

  const setChannelMode = (mode: InputChannelMode) => {
    if (channelCount < 2) {
      // Mono device: always route channel 0 so switching never silences input.
      leftGain.gain.value = 1
      rightGain.gain.value = 0
      return
    }
    if (mode === 'left') {
      leftGain.gain.value = 1
      rightGain.gain.value = 0
    } else if (mode === 'right') {
      leftGain.gain.value = 0
      rightGain.gain.value = 1
    } else {
      leftGain.gain.value = 0.707
      rightGain.gain.value = 0.707
    }
  }
  setChannelMode(options.channelMode ?? 'mix')

  const setGain = (g: number) => {
    inputGain.gain.value = Math.max(0.1, Math.min(8, g))
  }

  // Native zero-latency monitor branch:
  // lastNode -> toneFilter -> 3.5x make-up boost -> smooth tanh soft-clipper -> monitorGain (2ch) -> destination
  let monitorOn = options.monitorEnabled ?? false
  let monitorVol = Math.max(0, Math.min(2.0, options.monitorVolume ?? 1.0))

  const monitorToneNode = context.createBiquadFilter()
  monitorToneNode.type = 'lowpass'
  monitorToneNode.Q.value = 0.7
  monitorToneNode.frequency.value = (options.monitorTone ?? 'warm') === 'raw' ? 20000 : 4800

  const monitorPreGain = context.createGain()
  monitorPreGain.gain.value = 3.5

  const clipCurve = new Float32Array(4096)
  for (let i = 0; i < clipCurve.length; i++) {
    const x = (i * 2) / (clipCurve.length - 1) - 1
    clipCurve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8)
  }
  const monitorSoftClip = context.createWaveShaper()
  monitorSoftClip.curve = clipCurve
  monitorSoftClip.oversample = '2x'

  const monitorGain = context.createGain()
  monitorGain.channelCount = 2
  monitorGain.channelCountMode = 'explicit'
  monitorGain.channelInterpretation = 'speakers'
  monitorGain.gain.value = monitorOn ? monitorVol : 0

  lastNode.connect(monitorToneNode)
  monitorToneNode.connect(monitorPreGain)
  monitorPreGain.connect(monitorSoftClip)
  monitorSoftClip.connect(monitorGain)
  monitorGain.connect(context.destination)

  const applyMonitorGain = () => {
    const target = monitorOn ? monitorVol : 0
    const now = context.currentTime
    monitorGain.gain.cancelScheduledValues(now)
    if (context.state === 'running') {
      monitorGain.gain.setValueAtTime(monitorGain.gain.value, now)
      monitorGain.gain.linearRampToValueAtTime(target, now + 0.015)
    } else {
      monitorGain.gain.value = target
    }
  }

  const onStateChange = () => {
    if (context.state === 'running') applyMonitorGain()
  }
  context.addEventListener('statechange', onStateChange)

  const setMonitorEnabled = (enabled: boolean) => {
    monitorOn = enabled
    applyMonitorGain()
    if (enabled && context.state !== 'running') {
      void context.resume().then(() => applyMonitorGain()).catch(() => undefined)
    }
  }

  const setMonitorVolume = (volume: number) => {
    monitorVol = Math.max(0, Math.min(2.0, volume))
    applyMonitorGain()
  }

  const setMonitorTone = (tone: MonitorToneMode) => {
    const freq = tone === 'raw' ? 20000 : 4800
    if (context.state === 'running') {
      monitorToneNode.frequency.setTargetAtTime(freq, context.currentTime, 0.015)
    } else {
      monitorToneNode.frequency.value = freq
    }
  }

  const setOutputDevice = async (sinkId: string) => {
    const sinkCtx = context as SinkCapableAudioContext
    if (typeof sinkCtx.setSinkId !== 'function') return
    try {
      await sinkCtx.setSinkId(sinkId)
    } catch {
      if (sinkId) {
        await sinkCtx.setSinkId('').catch(() => undefined)
      }
    }
  }

  if (options.outputDeviceId) {
    await setOutputDevice(options.outputDeviceId)
  }

  const playMonitorTestTone = async () => {
    if (context.state !== 'running') {
      await context.resume().catch(() => undefined)
    }
    const now = context.currentTime
    for (const [freq, off] of [
      [440, 0],
      [880, 0.12],
    ] as const) {
      const osc = context.createOscillator()
      const g = context.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      g.gain.setValueAtTime(0.0001, now + off)
      g.gain.linearRampToValueAtTime(0.18, now + off + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.22)
      osc.connect(g).connect(context.destination)
      osc.start(now + off)
      osc.stop(now + off + 0.24)
    }
  }

  const subscribers = new Set<(packet: AudioFramePacket) => void>()
  let workletNode: AudioWorkletNode | null = null
  let usingWorklet = false
  let fallbackRaf = 0
  let fallbackLastTime = 0
  const fallbackBuf = new Float32Array(analyser.fftSize)

  if (options.enableWorklet !== false) {
    const ok = await ensureWorkletModule(context)
    if (ok && context.state !== 'closed') {
      try {
        workletNode = new AudioWorkletNode(context, 'guitarx-chunk-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          channelCountMode: 'explicit',
        })
        lastNode.connect(workletNode)
        workletNode.connect(keepAlive)
        usingWorklet = true
        workletNode.port.onmessage = (ev: MessageEvent<{ samples: Float32Array; audioTimeSec: number; peak: number }>) => {
          if (subscribers.size === 0) return
          const packet: AudioFramePacket = {
            samples: ev.data.samples,
            sampleRate: context.sampleRate,
            audioTimeSec: ev.data.audioTimeSec,
            peak: ev.data.peak,
            usingWorklet: true,
          }
          subscribers.forEach((cb) => cb(packet))
        }
      } catch {
        workletNode = null
        usingWorklet = false
      }
    }
  }

  if (!workletNode) {
    analyser.connect(keepAlive)
  }
  keepAlive.connect(context.destination)

  const startFallbackLoop = () => {
    if (usingWorklet || fallbackRaf) return
    fallbackLastTime = context.currentTime
    const tick = () => {
      if (stopped || subscribers.size === 0) {
        fallbackRaf = 0
        return
      }
      fallbackRaf = requestAnimationFrame(tick)
      const now = context.currentTime
      const dt = Math.max(0, Math.min(0.1, now - fallbackLastTime))
      fallbackLastTime = now
      const n = Math.max(0, Math.min(fallbackBuf.length, Math.round(dt * context.sampleRate)))
      if (n === 0) return
      analyser.getFloatTimeDomainData(fallbackBuf)
      const slice = fallbackBuf.slice(fallbackBuf.length - n)
      let peak = 0
      for (let i = 0; i < slice.length; i++) {
        const a = Math.abs(slice[i])
        if (a > peak) peak = a
      }
      const packet: AudioFramePacket = {
        samples: slice,
        sampleRate: context.sampleRate,
        audioTimeSec: now,
        peak,
        usingWorklet: false,
      }
      subscribers.forEach((cb) => cb(packet))
    }
    fallbackRaf = requestAnimationFrame(tick)
  }

  const subscribeFrames = (cb: (packet: AudioFramePacket) => void) => {
    subscribers.add(cb)
    if (!usingWorklet) startFallbackLoop()
    return () => {
      subscribers.delete(cb)
    }
  }

  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    if (fallbackRaf) cancelAnimationFrame(fallbackRaf)
    subscribers.clear()
    audioLog('input', 'capture stopped', { sampleRate: context.sampleRate, usingWorklet })
    if (workletNode) {
      workletNode.port.onmessage = null
      workletNode.disconnect()
    }
    source.disconnect()
    splitter.disconnect()
    leftGain.disconnect()
    rightGain.disconnect()
    monoBus.disconnect()
    inputGain.disconnect()
    highPassNode?.disconnect()
    context.removeEventListener('statechange', onStateChange)
    monitorToneNode.disconnect()
    monitorPreGain.disconnect()
    monitorSoftClip.disconnect()
    monitorGain.disconnect()
    analyser.disconnect()
    keepAlive.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void context.close().catch(() => undefined)
  }

  return {
    stream,
    context,
    analyser,
    sampleRate: context.sampleRate,
    channelCount,
    usingWorklet,
    setChannelMode,
    setGain,
    setMonitorEnabled,
    setMonitorVolume,
    setMonitorTone,
    setOutputDevice,
    playMonitorTestTone,
    subscribeFrames,
    stop,
  }
}

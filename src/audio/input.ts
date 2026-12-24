import { audioLog } from '@/audio/debugLog'

export interface AudioInputDevice {
  deviceId: string
  label: string
  groupId: string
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

export interface GuitarInputHandle {
  stream: MediaStream
  context: AudioContext
  analyser: AnalyserNode
  sampleRate: number
  stop: () => void
}

/**
 * Start capturing a (line-level) guitar input into an AnalyserNode.
 * Browser echo cancellation / noise suppression / AGC are disabled so the
 * DI signal is not mangled. The analyser feeds a zero-gain node into the
 * destination: inaudible, but it keeps Chrome's render graph pulling real-time
 * frames (without it, an unconnected graph can be throttled / starved).
 */
export async function startGuitarInput(deviceId?: string): Promise<GuitarInputHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前浏览器不支持 getUserMedia（需要 localhost 或 HTTPS 页面）。')
  }
  // Create the context synchronously in the click gesture (when there is one)
  // so a context created before a permission prompt is allowed to run later.
  // Do NOT await resume(): on an auto-start (no user gesture yet) resume()
  // stays pending until the first interaction and would block getUserMedia
  // forever, so capture would never even begin. Fire it and move on;
  // the caller wakes a suspended context on pointer/key events.
  const context = new AudioContext()
  void context.resume().catch(() => undefined)

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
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
  if (context.state === 'suspended') {
    await context.resume().catch(() => undefined)
  }
  audioLog('input', 'capture started', {
    deviceId: deviceId ?? '(default)',
    sampleRate: context.sampleRate,
    ctxState: context.state,
    baseLatencyMs: Math.round(context.baseLatency * 1000),
    trackLabel: stream.getAudioTracks()[0]?.label,
    settings: stream.getAudioTracks()[0]?.getSettings(),
  })

  const source = context.createMediaStreamSource(stream)
  const analyser = context.createAnalyser()
  analyser.fftSize = 8192
  // Raw time-domain samples for pitch detection (no smoothing).
  analyser.smoothingTimeConstant = 0
  source.connect(analyser)
  const keepAlive = context.createGain()
  keepAlive.gain.value = 0
  analyser.connect(keepAlive)
  keepAlive.connect(context.destination)

  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    audioLog('input', 'capture stopped', { sampleRate: context.sampleRate })
    source.disconnect()
    analyser.disconnect()
    keepAlive.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void context.close().catch(() => undefined)
  }

  return { stream, context, analyser, sampleRate: context.sampleRate, stop }
}

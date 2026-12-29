/**
 * Pure TypeScript RIFF/WAVE codec for mono 16-bit PCM recordings.
 *
 * Zero DOM / localStorage / `@/` imports so it runs identically in the
 * browser and in Node (unit tests, offline analysis scripts).
 */

export interface DecodedWavPcm16 {
  samples: Float32Array
  sampleRate: number
  channels: number
  bitsPerSample: number
  durationSec: number
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i))
  }
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = ''
  for (let i = 0; i < length && offset + i < bytes.length; i++) {
    out += String.fromCharCode(bytes[offset + i])
  }
  return out
}

function clampSample(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.max(-1, Math.min(1, v))
}

/**
 * Encode mono samples as a standard 44-byte-header RIFF/WAVE file:
 * 16-bit little-endian PCM, samples clamped to [-1, 1].
 */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error(`Invalid WAV sample rate: ${sampleRate}`)
  }
  const sr = Math.round(sampleRate)
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)
  const out = new Uint8Array(buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sr, true)
  view.setUint32(28, sr * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataBytes, true)

  for (let i = 0; i < samples.length; i++) {
    const int16 = Math.round(clampSample(samples[i]) * 32767)
    view.setInt16(44 + i * 2, int16, true)
  }
  return out
}

/**
 * Decode a RIFF/WAVE 16-bit PCM file to mono float samples in [-1, 1].
 *
 * Walks the RIFF chunk list (skipping JUNK/LIST/unknown chunks, honouring
 * odd-size padding) to locate `fmt ` and `data`. Stereo (and wider) input
 * is mixed down to mono by averaging channels. Throws a clear error on
 * invalid headers or unsupported formats/bit depths.
 */
export function decodeWavPcm16(bytes: Uint8Array): DecodedWavPcm16 {
  if (bytes.length < 44) {
    throw new Error('Invalid WAV: file too small (expected at least a 44-byte header)')
  }
  if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    throw new Error('Invalid WAV: missing RIFF/WAVE magic header')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  let fmt: {
    audioFormat: number
    channels: number
    sampleRate: number
    bitsPerSample: number
  } | null = null
  let dataOffset = -1
  let dataSize = 0

  let offset = 12
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii(bytes, offset, 4)
    const chunkSize = view.getUint32(offset + 4, true)
    const payloadStart = offset + 8
    if (payloadStart + chunkSize > bytes.length) {
      throw new Error(
        `Invalid WAV: chunk "${chunkId}" at offset ${offset} declares ${chunkSize} bytes beyond end of file`,
      )
    }

    if (chunkId === 'fmt ') {
      if (chunkSize < 16) {
        throw new Error(`Invalid WAV: fmt chunk too small (${chunkSize} bytes, expected >= 16)`)
      }
      fmt = {
        audioFormat: view.getUint16(payloadStart, true),
        channels: view.getUint16(payloadStart + 2, true),
        sampleRate: view.getUint32(payloadStart + 4, true),
        bitsPerSample: view.getUint16(payloadStart + 14, true),
      }
    } else if (chunkId === 'data') {
      dataOffset = payloadStart
      dataSize = chunkSize
      // `data` is normally the last chunk; stop once both pieces are found.
      if (fmt) break
    }
    // Unknown chunks (JUNK, LIST, fact, ...) are skipped; RIFF chunks are
    // word-aligned, so odd sizes carry one padding byte.
    offset = payloadStart + chunkSize + (chunkSize % 2)
  }

  if (!fmt) {
    throw new Error('Invalid WAV: missing fmt chunk')
  }
  if (dataOffset < 0) {
    throw new Error('Invalid WAV: missing data chunk')
  }
  if (fmt.audioFormat !== 1) {
    throw new Error(`Unsupported WAV format: audioFormat ${fmt.audioFormat} (only PCM=1 is supported)`)
  }
  if (fmt.bitsPerSample !== 16) {
    throw new Error(
      `Unsupported WAV bit depth: ${fmt.bitsPerSample} bits per sample (only 16-bit PCM is supported)`,
    )
  }
  if (fmt.channels < 1) {
    throw new Error(`Invalid WAV: channel count ${fmt.channels}`)
  }
  if (fmt.sampleRate <= 0) {
    throw new Error(`Invalid WAV: sample rate ${fmt.sampleRate}`)
  }

  const frameBytes = fmt.channels * 2
  const frameCount = Math.floor(dataSize / frameBytes)
  const samples = new Float32Array(frameCount)
  for (let frame = 0; frame < frameCount; frame++) {
    let sum = 0
    const frameStart = dataOffset + frame * frameBytes
    for (let ch = 0; ch < fmt.channels; ch++) {
      sum += view.getInt16(frameStart + ch * 2, true)
    }
    samples[frame] = sum / fmt.channels / 32768
  }

  return {
    samples,
    sampleRate: fmt.sampleRate,
    channels: fmt.channels,
    bitsPerSample: fmt.bitsPerSample,
    durationSec: fmt.sampleRate > 0 ? frameCount / fmt.sampleRate : 0,
  }
}

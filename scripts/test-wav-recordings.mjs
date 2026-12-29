// WAV codec, recording store (max-3 pruning), onsetTimeSec propagation, and
// the offline analyze-recording.mjs smoke run.
//   node scripts/test-wav-recordings.mjs
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { decodeWavPcm16, encodeWavPcm16 } from '../src/audio/wav.ts'
import {
  MAX_RECORDINGS,
  SpiderRecordingStore,
  sanitizeRunId,
} from '../server/sqlitePlugin.ts'
import { evaluateExercise } from '../src/beginner/evaluation.ts'
import { buildSpiderNotes } from '../src/beginner/lessons.ts'
import { evaluateFreeSpiderCrawl } from '../src/spider/freeCrawl.ts'

let passed = 0
let failed = 0

function check(name, cond, extra = '') {
  if (cond) {
    passed++
    console.log(`  PASS ${name}`)
  } else {
    failed++
    console.log(`  FAIL ${name} ${extra}`)
  }
}

function approx(a, b, eps = 1e-3) {
  return Math.abs(a - b) <= eps
}

function ascii(bytes, offset, len) {
  let out = ''
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[offset + i])
  return out
}

/** Hand-build a WAV with arbitrary extra chunks (odd-size JUNK included) for decoder tests. */
function buildCustomWav({ sampleRate = 8000, channels = 1, bitsPerSample = 16, frames = [], extraBeforeFmt = [], extraBeforeData = [] }) {
  const u32 = (v) => {
    const b = new Uint8Array(4)
    new DataView(b.buffer).setUint32(0, v, true)
    return b
  }
  const chunk = (id, payload) => {
    const parts = [new TextEncoder().encode(id), u32(payload.length), payload]
    if (payload.length % 2 === 1) parts.push(new Uint8Array([0]))
    return parts
  }
  const fmtPayload = new Uint8Array(16)
  const fv = new DataView(fmtPayload.buffer)
  fv.setUint16(0, 1, true)
  fv.setUint16(2, channels, true)
  fv.setUint32(4, sampleRate, true)
  fv.setUint32(8, sampleRate * channels * (bitsPerSample / 8), true)
  fv.setUint16(12, channels * (bitsPerSample / 8), true)
  fv.setUint16(14, bitsPerSample, true)

  const dataPayload = new Uint8Array(frames.length * channels * 2)
  const dv = new DataView(dataPayload.buffer)
  frames.forEach((frame, i) => {
    const values = Array.isArray(frame) ? frame : [frame]
    values.forEach((v, ch) => dv.setInt16((i * channels + ch) * 2, Math.round(v * 32767), true))
  })

  const bodyParts = [new TextEncoder().encode('WAVE')]
  for (const c of extraBeforeFmt) bodyParts.push(...chunk(c.id, c.payload))
  bodyParts.push(...chunk('fmt ', fmtPayload))
  for (const c of extraBeforeData) bodyParts.push(...chunk(c.id, c.payload))
  bodyParts.push(...chunk('data', dataPayload))
  const bodyLen = bodyParts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(8 + bodyLen)
  out.set(new TextEncoder().encode('RIFF'), 0)
  out.set(u32(bodyLen), 4)
  let off = 8
  for (const part of bodyParts) {
    out.set(part, off)
    off += part.length
  }
  return out
}

console.log('== encodeWavPcm16 / decodeWavPcm16 round-trip ==')
{
  const SR = 8000
  const samples = new Float32Array(SR / 4)
  for (let i = 0; i < samples.length; i++) {
    samples[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / SR)
  }
  const bytes = encodeWavPcm16(samples, SR)
  check('header: RIFF/WAVE/fmt/data magic', ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE' && ascii(bytes, 12, 4) === 'fmt ' && ascii(bytes, 36, 4) === 'data')
  check('header: 44 + 2*N bytes, RIFF size field', bytes.length === 44 + samples.length * 2 && new DataView(bytes.buffer).getUint32(4, true) === 36 + samples.length * 2)

  const decoded = decodeWavPcm16(bytes)
  check('round-trip: sampleRate/channels/bits/duration', decoded.sampleRate === SR && decoded.channels === 1 && decoded.bitsPerSample === 16 && approx(decoded.durationSec, 0.25, 1e-9), JSON.stringify({ sr: decoded.sampleRate, ch: decoded.channels, bits: decoded.bitsPerSample, dur: decoded.durationSec }))
  let maxErr = 0
  for (let i = 0; i < samples.length; i++) maxErr = Math.max(maxErr, Math.abs(decoded.samples[i] - samples[i]))
  check('round-trip: sine samples within quantization error', maxErr < 2 / 32768, `maxErr=${maxErr}`)

  // Clipping clamp: out-of-range input saturates instead of wrapping.
  const clipped = decodeWavPcm16(encodeWavPcm16(new Float32Array([2, -2, 0.5, -0.5, 0]), 8000))
  check('clamp: [2,-2,0.5,-0.5,0] -> saturates to ~[1,-1,0.5,-0.5,0]', approx(clipped.samples[0], 1, 1e-3) && approx(clipped.samples[1], -1, 1e-3) && approx(clipped.samples[2], 0.5, 1e-3) && approx(clipped.samples[3], -0.5, 1e-3) && clipped.samples[4] === 0, JSON.stringify([...clipped.samples]))

  // Stereo -> mono by averaging (L=1,R=0 -> 0.5; L=0.5,R=-0.5 -> 0).
  const stereo = buildCustomWav({ channels: 2, frames: [[1, 0], [0.5, -0.5], [-1, -1]] })
  const stereoDecoded = decodeWavPcm16(stereo)
  check('stereo-to-mono: channels=2, averaged samples', stereoDecoded.channels === 2 && approx(stereoDecoded.samples[0], 0.5, 1e-3) && approx(stereoDecoded.samples[1], 0, 1e-3) && approx(stereoDecoded.samples[2], -1, 1e-3), JSON.stringify([...stereoDecoded.samples]))

  // Extra chunks (incl. odd-size JUNK before fmt, LIST before data) are skipped.
  const withJunk = buildCustomWav({
    frames: [0.25, -0.25, 0.75],
    extraBeforeFmt: [{ id: 'JUNK', payload: new Uint8Array([1, 2, 3]) }],
    extraBeforeData: [
      { id: 'LIST', payload: new TextEncoder().encode('INFOISFTtest') },
      { id: 'JUNK', payload: new Uint8Array([9]) },
    ],
  })
  const junkDecoded = decodeWavPcm16(withJunk)
  check('chunk walk: skips JUNK/LIST (odd-size padding), samples intact', junkDecoded.samples.length === 3 && approx(junkDecoded.samples[0], 0.25, 1e-3) && approx(junkDecoded.samples[1], -0.25, 1e-3) && approx(junkDecoded.samples[2], 0.75, 1e-3), JSON.stringify([...junkDecoded.samples]))

  // Invalid inputs throw clear errors.
  let invalidErr = ''
  try {
    decodeWavPcm16(new TextEncoder().encode('NOPE this is not a wav file at all........'))
  } catch (e) {
    invalidErr = e instanceof Error ? e.message : String(e)
  }
  check('invalid header rejected with clear error', /invalid wav/i.test(invalidErr), invalidErr)

  let emptyErr = ''
  try {
    decodeWavPcm16(new Uint8Array(0))
  } catch (e) {
    emptyErr = e instanceof Error ? e.message : String(e)
  }
  check('empty input rejected', /invalid wav/i.test(emptyErr), emptyErr)

  let bitsErr = ''
  try {
    decodeWavPcm16(buildCustomWav({ bitsPerSample: 8, frames: [0.5] }))
  } catch (e) {
    bitsErr = e instanceof Error ? e.message : String(e)
  }
  check('unsupported bit depth (8-bit) rejected', /unsupported.*bit depth/i.test(bitsErr), bitsErr)
}

console.log('== SpiderRecordingStore: latest sync + prune to max 3 runs ==')
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guitarx-rec-test-'))
  try {
    const recordingsDir = path.join(tmpDir, 'recordings')
    const store = new SpiderRecordingStore(recordingsDir)
    check('MAX_RECORDINGS is 3', MAX_RECORDINGS === 3)
    check('sanitizeRunId accepts [A-Za-z0-9_-]+', sanitizeRunId('sp_123-Ab_9') === 'sp_123-Ab_9')
    check('sanitizeRunId rejects empty/path/space/reserved-latest', sanitizeRunId('') === null && sanitizeRunId('../evil') === null && sanitizeRunId('a/b') === null && sanitizeRunId('a b') === null && sanitizeRunId('latest') === null && sanitizeRunId(42) === null)
    check('recordings dir created under given path', fs.existsSync(recordingsDir) && store.recordingsDir === recordingsDir)
    check('fromDbPath resolves <dbDir>/recordings (no mkdir side effects on probe)', SpiderRecordingStore.fromDbPath(path.join(tmpDir, 'guitarx.db')).recordingsDir === path.join(tmpDir, 'recordings'))

    const wavFor = (i) => encodeWavPcm16(new Float32Array([0.1 * i, -0.2 * i, 0.3]), 8000)
    for (let i = 1; i <= 4; i++) {
      const runId = `run_${i}`
      const savedWav = store.saveWav(runId, wavFor(i))
      check(`run_${i}: saveWav reports file+bytes`, savedWav.runId === runId && savedWav.wavFile === `run_${i}.wav` && savedWav.bytes === wavFor(i).length)
      const savedMeta = store.saveMeta(runId, { runId, savedAt: 1000 * i, mode: 'free', score: 80 + i })
      check(`run_${i}: saveMeta defaults/keeps savedAt`, savedMeta.metaFile === `run_${i}.json` && savedMeta.meta.savedAt === 1000 * i && savedMeta.meta.runId === runId)
    }

    const listed = store.list()
    check('prune: exactly 3 runs remain, newest-first', listed.length === 3 && listed.map((e) => e.runId).join(',') === 'run_4,run_3,run_2', JSON.stringify(listed.map((e) => e.runId)))
    check('prune: oldest run pair deleted from disk', !fs.existsSync(path.join(recordingsDir, 'run_1.wav')) && !fs.existsSync(path.join(recordingsDir, 'run_1.json')))
    check('latest.wav/latest.json survive prune and equal newest run', fs.existsSync(path.join(recordingsDir, 'latest.wav')) && fs.existsSync(path.join(recordingsDir, 'latest.json')))

    const latestWavBytes = fs.readFileSync(path.join(recordingsDir, 'latest.wav'))
    const run4Bytes = fs.readFileSync(path.join(recordingsDir, 'run_4.wav'))
    check('latest.wav bytes equal run_4.wav bytes', latestWavBytes.equals(run4Bytes))

    const latest = store.getLatest()
    check('getLatest: hasWav + wavPath + newest meta', latest.hasWav === true && typeof latest.wavPath === 'string' && latest.wavPath.endsWith('latest.wav') && latest.meta?.runId === 'run_4' && latest.meta?.score === 84, JSON.stringify(latest.meta))

    const readBack = store.readWav('run_3')
    check('readWav(run_3) returns stored bytes', readBack !== null && Buffer.from(readBack).equals(Buffer.from(wavFor(3))))
    check('readWav(missing) -> null', store.readWav('run_404') === null)
    check('list entry carries files/bytes/meta', listed[0].wavFile === 'run_4.wav' && listed[0].metaFile === 'run_4.json' && listed[0].bytes === wavFor(4).length && listed[0].meta?.score === 84, JSON.stringify(listed[0]))

    let badIdErr = ''
    try {
      store.saveWav('../evil', wavFor(1))
    } catch (e) {
      badIdErr = e instanceof Error ? e.message : String(e)
    }
    check('saveWav rejects unsanitized runId', /invalid recording runId/i.test(badIdErr), badIdErr)

    // Meta without savedAt gets Date.now() stamped by the store.
    const stamped = store.saveMeta('run_9', { mode: 'follow' })
    check('saveMeta stamps savedAt when absent', typeof stamped.meta.savedAt === 'number' && stamped.meta.savedAt > 1000000000000, String(stamped.meta.savedAt))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

console.log('== onsetTimeSec propagation (evaluateExercise / evaluateFreeSpiderCrawl) ==')
{
  const notes = buildSpiderNotes('1234-up', 1, 'quarter').slice(0, 8)
  const attempts = new Map()
  const onsetTimes = []
  notes.forEach((note, i) => {
    if (i >= 6) return
    const onset = 10 + i * 0.5
    onsetTimes.push(onset)
    attempts.set(i, {
      noteIdx: i,
      onsetTimeSec: onset,
      detectedMidi: note.midi,
      cents: 2,
      clarity: 0.95,
      peakDb: -12,
      sustainMs: 400,
      buzzRatio: 0.01,
      bleedRatio: 0.01,
      bleedMidi: null,
      minBodyClarity: 0.95,
      pitchOk: true,
      octaveFolded: false,
    })
  })
  const exerciseReport = evaluateExercise('spider', notes, attempts, { bpm: 120, mode: 'follow' })
  check(
    'evaluateExercise rows carry attempt onsetTimeSec; missed rows omit it',
    exerciseReport.rows.length === 8 &&
      onsetTimes.every((t, i) => exerciseReport.rows[i].onsetTimeSec === t) &&
      exerciseReport.rows[6].status === 'missed' &&
      exerciseReport.rows[6].onsetTimeSec === undefined,
    JSON.stringify(exerciseReport.rows.map((r) => r.onsetTimeSec)),
  )

  let seq = 0
  const makeEvent = (over = {}) => ({
    id: ++seq,
    onsetTimeSec: 0,
    midi: 41,
    frequency: null,
    cents: 3,
    clarity: 0.95,
    peakDb: -12,
    sustainMs: 600,
    buzzRatio: 0.02,
    bleedRatio: 0.02,
    bleedMidi: null,
    minBodyClarity: 0.95,
    octaveFolded: false,
    stringIdx: 0,
    fret: 1,
    ambiguous: false,
    flag: 'clean',
    ...over,
  })
  seq = 0
  const freeReport = evaluateFreeSpiderCrawl(
    [
      makeEvent({ midi: 41, fret: 1, onsetTimeSec: 3.25 }),
      makeEvent({ midi: 42, fret: 2, onsetTimeSec: 3.75 }),
      makeEvent({ midi: 43, fret: 3, onsetTimeSec: 4.25 }),
    ],
    { targetBpm: 120 },
  )
  check(
    'evaluateFreeSpiderCrawl rows carry event onsetTimeSec',
    freeReport.rows.length === 3 && freeReport.rows.map((r) => r.onsetTimeSec).join(',') === '3.25,3.75,4.25',
    JSON.stringify(freeReport.rows.map((r) => r.onsetTimeSec)),
  )
}

console.log('== analyze-recording.mjs smoke run on synthetic wav ==')
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guitarx-analyze-test-'))
  try {
    const SR = 48000
    const freqOf = (m) => 440 * Math.pow(2, (m - 69) / 12)
    const buf = new Float32Array(Math.round(2.8 * SR))
    const NORMAL = [[1, 1], [2, 0.55], [3, 0.28], [4, 0.12]]
    const pluckTimes = [0.3, 0.85, 1.4, 1.95]
    const pluckMidis = [64, 65, 66, 67]
    pluckMidis.forEach((midi, n) => {
      const f = freqOf(midi)
      const start = Math.round(pluckTimes[n] * SR)
      for (let i = 0; i < Math.round(0.45 * SR) && start + i < buf.length; i++) {
        const t = i / SR
        const attack = Math.min(1, t / 0.003)
        let s = 0
        for (const [h, g] of NORMAL) s += g * Math.exp(-t * 2.2) * Math.sin(2 * Math.PI * f * h * t)
        buf[start + i] += 0.25 * attack * s * 0.7
      }
    })
    const wavPath = path.join(tmpDir, 'sample.wav')
    fs.writeFileSync(wavPath, encodeWavPcm16(buf, SR))
    fs.writeFileSync(
      path.join(tmpDir, 'sample.json'),
      JSON.stringify({
        runId: 'synthetic-run',
        mode: 'free',
        bpm: 72,
        score: 88,
        grade: 'A',
        noiseFloor: 0.008,
        deviceLabel: 'Synthetic Test Device',
      }),
    )

    const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'analyze-recording.mjs')
    let output = ''
    let exitErr = ''
    try {
      output = execFileSync(process.execPath, [scriptPath, wavPath], { encoding: 'utf8', timeout: 60000 })
    } catch (e) {
      exitErr = e instanceof Error ? e.message : String(e)
      output = typeof e?.stdout === 'string' ? e.stdout : ''
    }
    check('analyze script exits 0 on synthetic wav', exitErr === '', exitErr)
    check('output has file/signal stats section', output.includes('sampleRate=48000') && output.includes('peakDbFs=') && output.includes('quiet-10%') && output.includes('hum50'), output.slice(0, 600))
    check('output loads sibling metadata', output.includes('runId=synthetic-run') && output.includes('mode=free'), output.slice(0, 600))
    check('output has replay + detected E4 note row', output.includes('replay:') && output.includes('events=4') && output.includes('E4'), output.slice(0, 1200))
    check('output has aligned table header (hf/ceil)', output.includes('hf/ceil') && output.includes('liveFlag'), output.slice(0, 1200))
    check('output has summary counts line', /Summary: clean=\d+ buzz=\d+ bleed=\d+ muted=\d+ wrong=\d+ score=/.test(output), output.slice(-600))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

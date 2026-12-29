// Offline WAV replay & spectral analysis for calibrating pickup detection.
//
//   node scripts/analyze-recording.mjs [wavPath] [--noise-floor=N] [--min-clarity=N]
//
// Default target: data/recordings/latest.wav (+ sibling latest.json metadata).
// Replays the raw PCM through the same RealtimeGuitarTracker used live, then
// prints per-note body-window spectral metrics (HF ratio vs the tracker's
// clean ceiling, harmonic ratios) aligned with the spider evaluator verdicts,
// so detection thresholds can be tuned against real takes without a guitar.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { decodeWavPcm16 } from '../src/audio/wav.ts'
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import {
  classifyFreeNoiseFlag,
  evaluateFreeSpiderCrawl,
  inferFretPosition,
} from '../src/spider/freeCrawl.ts'
import { goertzelMagnitude } from '../src/audio/polyDetector.ts'

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

function midiToName(midi) {
  return `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function dbOf(linear) {
  return linear > 1e-7 ? 20 * Math.log10(linear) : -120
}

function fmt(v, digits = 2) {
  return v === null || v === undefined || !Number.isFinite(v) ? '--' : Number(v).toFixed(digits)
}

// Mirrors cleanHfCeiling() in src/audio/realtimeTracker.ts (not exported there).
function cleanHfCeiling(freqHz, sampleRate) {
  const base = (2 * Math.PI * Math.max(70, Math.min(1200, freqHz))) / Math.max(8000, sampleRate)
  return Math.min(0.55, 0.15 + 4.8 * base)
}

function parseArgs(argv) {
  let wavPathArg = null
  let noiseFloor = null
  let minClarity = null
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg.startsWith('--noise-floor=')) {
      noiseFloor = Number.parseFloat(arg.slice('--noise-floor='.length))
    } else if (arg === '--noise-floor' && i + 1 < argv.length) {
      noiseFloor = Number.parseFloat(argv[++i])
    } else if (arg.startsWith('--min-clarity=')) {
      minClarity = Number.parseFloat(arg.slice('--min-clarity='.length))
    } else if (arg === '--min-clarity' && i + 1 < argv.length) {
      minClarity = Number.parseFloat(argv[++i])
    } else if (!arg.startsWith('--') && wavPathArg === null) {
      wavPathArg = arg
    }
  }
  return { wavPathArg, noiseFloor, minClarity }
}

function loadSiblingMeta(wavPath) {
  const metaPath = wavPath.replace(/\.wav$/i, '.json')
  if (!fs.existsSync(metaPath)) return { meta: null, metaPath }
  try {
    const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
    if (raw && typeof raw === 'object' && raw.meta && typeof raw.meta === 'object' && !Array.isArray(raw.meta)) {
      return { meta: { ...raw.meta, runId: raw.runId ?? raw.meta.runId }, metaPath }
    }
    return { meta: raw && typeof raw === 'object' ? raw : null, metaPath }
  } catch {
    return { meta: null, metaPath }
  }
}

/** Direct body-window spectrum for one note: HF ratio vs clean ceiling + harmonic ratios. */
function noteSpectrum(samples, sampleRate, onsetSec, sustainMs, freqHz) {
  const sustainSec = (sustainMs ?? 0) / 1000
  let startSec = onsetSec + 0.085
  let endSec = onsetSec + Math.min(0.45, sustainSec)
  if (!(sustainSec > 0.12) || endSec - startSec < 0.03) {
    startSec = onsetSec + 0.03
    endSec = onsetSec + 0.25
  }
  const startIdx = Math.max(0, Math.round(startSec * sampleRate))
  const endIdx = Math.min(samples.length, Math.round(endSec * sampleRate))
  if (endIdx - startIdx < 256 || !(freqHz > 0)) return null
  const win = samples.subarray(startIdx, endIdx)

  let sumSq = 0
  let hfSumSq = 0
  let prev = startIdx > 0 ? samples[startIdx - 1] : win[0]
  for (let i = 0; i < win.length; i++) {
    const s = win[i]
    sumSq += s * s
    const d = s - prev
    hfSumSq += d * d
    prev = s
  }
  const rms = Math.sqrt(sumSq / win.length)
  if (!(rms > 1e-9)) return null
  const hf = Math.sqrt(hfSumSq / win.length)
  const diffHf = hf / rms
  const ceiling = cleanHfCeiling(freqHz, sampleRate)

  const f0Mag = goertzelMagnitude(win, sampleRate, freqHz)
  const h2Mag = goertzelMagnitude(win, sampleRate, freqHz * 2)
  const h3Mag = goertzelMagnitude(win, sampleRate, freqHz * 3)
  return {
    diffHf,
    ceiling,
    hfCeilRatio: ceiling > 0 ? diffHf / ceiling : null,
    h2Ratio: f0Mag > 1e-6 ? h2Mag / f0Mag : null,
    h3Ratio: f0Mag > 1e-6 ? h3Mag / f0Mag : null,
  }
}

function main() {
  const { wavPathArg, noiseFloor: noiseFloorArg, minClarity: minClarityArg } = parseArgs(process.argv.slice(2))
  const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
  const wavPath = wavPathArg
    ? path.resolve(wavPathArg)
    : path.join(repoRoot, 'data', 'recordings', 'latest.wav')

  if (!fs.existsSync(wavPath)) {
    console.error(`Recording not found: ${wavPath}`)
    console.error('Expected data/recordings/latest.wav from a Spider Walk run (or pass a wav path).')
    process.exit(1)
  }

  const decoded = decodeWavPcm16(new Uint8Array(fs.readFileSync(wavPath)))
  const { samples, sampleRate, channels, bitsPerSample, durationSec } = decoded
  const { meta, metaPath } = loadSiblingMeta(wavPath)

  // ---- 1. File info & signal stats ----
  let peak = 0
  let sumSq = 0
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i])
    if (a > peak) peak = a
    sumSq += samples[i] * samples[i]
  }
  const rms = samples.length ? Math.sqrt(sumSq / samples.length) : 0

  // Quiet-10% noise-floor estimate: median RMS of the quietest 10% of
  // ~42ms blocks, so ringing tails/plucks do not inflate the floor.
  const blockLen = 2048
  const blockRms = []
  for (let start = 0; start < samples.length; start += blockLen) {
    const end = Math.min(samples.length, start + blockLen)
    let bSum = 0
    for (let i = start; i < end; i++) bSum += samples[i] * samples[i]
    blockRms.push(Math.sqrt(bSum / Math.max(1, end - start)))
  }
  blockRms.sort((a, b) => a - b)
  const quietCount = Math.max(1, Math.floor(blockRms.length * 0.1))
  const quietRmsSorted = blockRms.slice(0, quietCount)
  const noiseFloorEst = quietRmsSorted.length
    ? quietRmsSorted[Math.floor(quietRmsSorted.length / 2)]
    : 0

  const hum50Mag = samples.length >= 256 ? goertzelMagnitude(samples, sampleRate, 50) : 0
  const hum100Mag = samples.length >= 256 ? goertzelMagnitude(samples, sampleRate, 100) : 0
  const humRel = (mag) => (rms > 1e-9 && mag > 1e-9 ? 20 * Math.log10(mag / rms) : null)

  console.log('== GuitarX recording analysis ==')
  console.log(`File: ${wavPath}`)
  console.log(
    `sampleRate=${sampleRate} durationSec=${durationSec.toFixed(3)} channels=${channels} bitsPerSample=${bitsPerSample} samples=${samples.length}`,
  )
  console.log(`peakDbFs=${fmt(dbOf(peak), 1)} rmsDbFs=${fmt(dbOf(rms), 1)}`)
  console.log(
    `noiseFloorEstimate=${noiseFloorEst.toFixed(6)} (${fmt(dbOf(noiseFloorEst), 1)} dBFS, quiet-10% median block RMS)`,
  )
  console.log(`hum50DbRelRms=${fmt(humRel(hum50Mag), 1)} hum100DbRelRms=${fmt(humRel(hum100Mag), 1)}`)
  if (meta) {
    const liveNoiseFloor = meta.liveNoiseFloor ?? meta.noiseFloor ?? null
    const liveScore = meta.liveScore ?? meta.score ?? null
    console.log(
      `metadata (${path.basename(metaPath)}): runId=${meta.runId ?? '--'} mode=${meta.mode ?? '--'} bpm=${meta.bpm ?? '--'} deviceLabel=${meta.deviceLabel ?? '--'} liveNoiseFloor=${liveNoiseFloor ?? '--'} liveScore=${liveScore ?? '--'}`,
    )
  } else {
    console.log(`metadata: none (${path.basename(metaPath)} not found)`)
  }

  // ---- 2. Replay through the live tracker in 256-sample blocks ----
  const noiseFloor =
    Number.isFinite(noiseFloorArg) && noiseFloorArg > 0
      ? noiseFloorArg
      : Number.isFinite(meta?.noiseFloor) && meta.noiseFloor > 0
        ? meta.noiseFloor
        : 0.008
  const minClarity =
    Number.isFinite(minClarityArg) && minClarityArg > 0 ? minClarityArg : 0.78

  const onsets = new Map()
  const finalizes = new Map()
  const tracker = new RealtimeGuitarTracker({
    noiseFloor,
    minClarity,
    onOnset: (ev) => onsets.set(ev.id, ev),
    onFinalize: (ev) => finalizes.set(ev.id, ev),
  })
  tracker.setExpectedMidi(null)
  for (let pos = 0; pos < samples.length; pos += 256) {
    const end = Math.min(samples.length, pos + 256)
    tracker.processBlock(samples.subarray(pos, end), sampleRate, end / sampleRate)
  }
  tracker.flush(durationSec)

  const sortedOnsets = [...onsets.values()].sort((a, b) => a.onsetTimeSec - b.onsetTimeSec)
  let prevPos = null
  const events = sortedOnsets.map((onset) => {
    const fin = finalizes.get(onset.id)
    const inferred = inferFretPosition(onset.midi, prevPos)
    if (inferred) prevPos = { stringIdx: inferred.stringIdx, fret: inferred.fret }
    const ev = {
      id: onset.id,
      onsetTimeSec: onset.onsetTimeSec,
      midi: onset.midi,
      frequency: onset.frequency,
      cents: fin?.steadyCents ?? onset.cents,
      clarity: onset.clarity,
      peakDb: fin?.peakDb ?? onset.peakDb,
      sustainMs: fin?.sustainMs ?? 0,
      buzzRatio: fin?.buzzRatio ?? 0,
      bleedRatio: fin?.bleedRatio ?? 0,
      bleedMidi: fin?.bleedMidi ?? null,
      minBodyClarity: fin?.minBodyClarity ?? 1,
      octaveFolded: onset.octaveFolded,
      stringIdx: inferred?.stringIdx ?? null,
      fret: inferred?.fret ?? null,
      ambiguous: inferred?.ambiguous ?? false,
      flag: 'clean',
      harmonicRatio: fin?.harmonicRatio ?? onset.harmonicRatio ?? null,
      positionInferred: inferred ? true : undefined,
    }
    ev.flag = classifyFreeNoiseFlag(ev)
    return ev
  })

  console.log(
    `replay: noiseFloor=${noiseFloor} minClarity=${minClarity} onsets=${onsets.size} finalizeEvents=${finalizes.size} events=${events.length}`,
  )

  const runFreeEval = !meta || meta.mode === 'free' || meta.mode === undefined
  const report = runFreeEval
    ? evaluateFreeSpiderCrawl(events, { targetBpm: Number(meta?.bpm) || 72 })
    : null
  const rowByOnset = new Map()
  if (report) {
    for (const row of report.rows) {
      if (row.onsetTimeSec != null) rowByOnset.set(row.onsetTimeSec, row)
    }
  }

  // ---- 3+4. Per-note spectral metrics & aligned table ----
  console.log('# | t(s) | note | cents | pos | peakDb | susMs | clar | minCl | hf/ceil | buzz | bleed | flag | liveFlag')
  const spectra = []
  events.forEach((ev, idx) => {
    const row = rowByOnset.get(ev.onsetTimeSec) ?? null
    const freqHz = ev.frequency ?? (ev.midi !== null ? midiToFreq(ev.midi) : null)
    const spec = freqHz ? noteSpectrum(samples, sampleRate, ev.onsetTimeSec, ev.sustainMs, freqHz) : null
    if (spec) spectra.push({ idx: idx + 1, t: ev.onsetTimeSec, ...spec })

    const pos =
      row && row.stringIdx !== undefined && row.fret !== undefined
        ? `${6 - row.stringIdx}弦${row.fret}品`
        : ev.stringIdx !== null && ev.fret !== null
          ? `${6 - ev.stringIdx}弦${ev.fret}品`
          : '--'
    const noteLabel = ev.midi !== null ? midiToName(ev.midi) : '--'
    const flag = row?.noiseFlag ?? classifyFreeNoiseFlag(ev)
    const liveFlag = classifyFreeNoiseFlag(ev)
    console.log(
      [
        String(idx + 1),
        fmt(ev.onsetTimeSec, 2),
        noteLabel,
        fmt(ev.cents, 0),
        pos,
        fmt(ev.peakDb, 1),
        String(Math.round(ev.sustainMs)),
        fmt(ev.clarity, 2),
        fmt(ev.minBodyClarity, 2),
        fmt(spec?.hfCeilRatio, 2),
        fmt(ev.buzzRatio, 2),
        fmt(ev.bleedRatio, 2),
        flag,
        liveFlag,
      ].join(' | '),
    )
  })
  if (events.length === 0) {
    console.log('(no notes detected)')
  }

  if (spectra.length > 0) {
    console.log('Spectral details (h2/f0, h3/f0 from direct body window):')
    for (const s of spectra) {
      console.log(
        `  #${s.idx} t=${fmt(s.t, 2)} diffHf=${fmt(s.diffHf, 3)} ceiling=${fmt(s.ceiling, 3)} hf/ceil=${fmt(s.hfCeilRatio, 2)} h2/f0=${fmt(s.h2Ratio, 2)} h3/f0=${fmt(s.h3Ratio, 2)}`,
      )
    }
  }

  // ---- 5. Summary counts ----
  let clean = 0
  let buzz = 0
  let bleed = 0
  let muted = 0
  let wrong = 0
  let score = '--'
  let grade = '--'
  let estimatedBpm = '--'
  if (report) {
    for (const row of report.rows) {
      if (row.noiseFlag === 'clean') clean++
      else if (row.noiseFlag === 'buzz') buzz++
      else if (row.noiseFlag === 'bleed') bleed++
      else if (row.noiseFlag === 'muted') muted++
      else if (row.noiseFlag === 'wrong') wrong++
    }
    wrong = report.wrongPitchNotes
    score = String(report.overallScore)
    grade = report.grade
    estimatedBpm = report.actualBpm != null ? String(report.actualBpm) : '--'
  } else {
    for (const ev of events) {
      if (ev.flag === 'clean') clean++
      else if (ev.flag === 'buzz') buzz++
      else if (ev.flag === 'bleed') bleed++
      else if (ev.flag === 'muted') muted++
    }
    score = meta?.score != null ? String(meta.score) : '--'
    grade = meta?.grade ?? '--'
    const iois = []
    for (let i = 1; i < events.length; i++) {
      const ms = Math.round((events[i].onsetTimeSec - events[i - 1].onsetTimeSec) * 1000)
      if (ms > 40 && ms < 10000) iois.push(ms)
    }
    if (iois.length) {
      iois.sort((a, b) => a - b)
      const medianMs = iois[Math.floor(iois.length / 2)]
      estimatedBpm = medianMs > 0 ? String(Math.round(60000 / medianMs)) : '--'
    }
  }
  console.log(
    `Summary: clean=${clean} buzz=${buzz} bleed=${bleed} muted=${muted} wrong=${wrong} score=${score} grade=${grade} estimatedBpm=${estimatedBpm} total=${events.length}`,
  )
}

try {
  main()
} catch (err) {
  console.error(`analyze-recording failed: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}

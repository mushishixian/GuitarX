// Open-string pickup self-calibration tests (Method 2):
//   npm run test
// Covers measureSilenceFloor, analyzeOpenStringCapture (clean / wrong-string /
// quiet / muted rejections), buildPickupCalibrationProfile,
// summarizeTuningWarnings, resolveCalibratedHfCeiling,
// RealtimeGuitarTracker honoring calibrationProfile, and SqliteAiStore prefs.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  OPEN_STRING_CALIBRATION_SPECS,
  analyzeOpenStringCapture,
  buildPickupCalibrationProfile,
  defaultCleanHfCeiling,
  isValidPickupCalibrationProfile,
  measureSilenceFloor,
  resolveCalibratedHfCeiling,
  summarizeTuningWarnings,
} from '../src/audio/pickupCalibration.ts'
import { RealtimeGuitarTracker } from '../src/audio/realtimeTracker.ts'
import { SqliteAiStore } from '../server/sqlitePlugin.ts'

const SR = 48000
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

const freqOf = (midi) => 440 * Math.pow(2, (midi - 69) / 12)

/** Deterministic LCG white noise at a target RMS (dBFS). */
function noiseBuffer(targetDb, seconds, seed = 123456789) {
  const targetRms = Math.pow(10, targetDb / 20)
  const amp = targetRms * Math.sqrt(3)
  let s = seed
  const n = Math.round(seconds * SR)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) % 2147483648
    out[i] = (s / 2147483648 - 0.5) * 2 * amp
  }
  return out
}

/** Plucked tone with pre-roll silence, optional cents offset + harmonic stack. */
function pluckCapture({
  midi,
  cents = 0,
  level = 0.15,
  seconds = 1.0,
  prerollSec = 0.08,
  decay = 2.8,
  harmonics = [
    [1, 1],
    [2, 0.55],
    [3, 0.28],
    [4, 0.12],
    [5, 0.05],
  ],
} = {}) {
  const f = freqOf(midi) * Math.pow(2, cents / 1200)
  const pre = Math.round(prerollSec * SR)
  const n = Math.round(seconds * SR)
  const out = new Float32Array(pre + n)
  for (let i = 0; i < n; i++) {
    const t = i / SR
    const attack = Math.min(1, t / 0.005)
    const env = attack * Math.exp(-t * decay)
    let s = 0
    for (const [h, g] of harmonics) s += g * Math.sin(2 * Math.PI * f * h * t)
    out[pre + i] = level * env * s * 0.7
  }
  return out
}

const BRIGHT = [
  [1, 1],
  [2, 0.85],
  [3, 0.55],
  [4, 0.35],
  [5, 0.2],
  [6, 0.12],
]

console.log('== measureSilenceFloor: quiet vs noisy ==')
{
  const quiet = measureSilenceFloor(noiseBuffer(-71, 2), SR)
  check(`quiet -71 dBFS measured near -71 (got ${quiet.silenceDb})`,
    Math.abs(quiet.silenceDb + 71) <= 5 && quiet.silenceRms > 0)
  const noisy = measureSilenceFloor(noiseBuffer(-42, 2, 987654321), SR)
  check(`noisy -42 dBFS measured near -42 (got ${noisy.silenceDb})`,
    Math.abs(noisy.silenceDb + 42) <= 5)
  check(`noisy floor >> quiet floor (p95 ${noisy.silencePeakRms.toFixed(5)} vs ${quiet.silencePeakRms.toFixed(5)})`,
    noisy.silencePeakRms > quiet.silencePeakRms * 10)
}

console.log('== analyzeOpenStringCapture: all 6 clean bright open strings (±cents) ==')
const cleanSamples = []
{
  const offsets = [-18, 12, -25, 8, -10, 20]
  for (const spec of OPEN_STRING_CALIBRATION_SPECS) {
    const buf = pluckCapture({
      midi: spec.midi,
      cents: offsets[spec.stringIdx],
      level: 0.16,
      harmonics: BRIGHT,
    })
    const res = analyzeOpenStringCapture(buf, SR, spec.stringIdx, { silencePeakRms: 0.0004 })
    check(`${spec.label} accepted (cents ${res.ok ? res.sample.cents : res.reason})`,
      res.ok === true)
    if (res.ok) {
      cleanSamples.push(res.sample)
      check(`  ${spec.label} cents within ±35 of nominal (got ${res.sample.cents}, offset ${offsets[spec.stringIdx]})`,
        Math.abs(res.sample.cents) <= 35)
      check(`  ${spec.label} clarity >= 0.78 (got ${res.sample.medianClarity})`,
        res.sample.medianClarity >= 0.78)
      check(`  ${spec.label} hfCeiling in [0.14, 0.68] (got ${res.sample.hfCeiling})`,
        res.sample.hfCeiling >= 0.14 && res.sample.hfCeiling <= 0.68)
      check(`  ${spec.label} sustainMs > 300 (got ${res.sample.sustainMs})`,
        res.sample.sustainMs > 300)
    }
  }
  check('all 6 clean samples collected', cleanSamples.length === 6)
}

console.log('== wound-string 2nd-harmonic fold (6弦/5弦) ==')
{
  const wound = [
    [1, 0.4],
    [2, 1.0],
    [3, 0.25],
    [4, 0.12],
  ]
  for (const spec of OPEN_STRING_CALIBRATION_SPECS.slice(0, 2)) {
    const buf = pluckCapture({ midi: spec.midi, cents: 10, level: 0.15, harmonics: wound })
    const res = analyzeOpenStringCapture(buf, SR, spec.stringIdx, { silencePeakRms: 0.0004 })
    check(`${spec.label} 2nd-harmonic-dominant capture accepted as fundamental`,
      res.ok === true && Math.abs(res.sample.cents) <= 35,
      res.ok ? `(cents ${res.sample.cents})` : res.reason)
  }
}

console.log('== analyzeOpenStringCapture: rejections ==')
{
  // Wrong string: A2 played while expecting E2.
  const wrong = analyzeOpenStringCapture(
    pluckCapture({ midi: 45, level: 0.15, harmonics: BRIGHT }),
    SR,
    0,
    { silencePeakRms: 0.0004 },
  )
  check('A2 while expecting E2 rejected with helpful message',
    wrong.ok === false && wrong.reason.includes('5弦 A2') && wrong.detectedMidi === 45,
    wrong.ok ? 'accepted?!' : `(reason: ${wrong.reason}, detectedMidi: ${wrong.detectedMidi})`)

  // Pure silence.
  const silent = analyzeOpenStringCapture(new Float32Array(Math.round(0.95 * SR)), SR, 2)
  check('pure silence rejected as too weak',
    silent.ok === false && silent.reason.includes('太弱'))

  // Too-quiet pluck (peak below -36 dBFS).
  const quietBuf = pluckCapture({ midi: 50, level: 0.012, harmonics: BRIGHT })
  const quiet = analyzeOpenStringCapture(quietBuf, SR, 2, { silencePeakRms: 0.0004 })
  check(`too-quiet capture rejected (got ${quiet.ok ? 'accepted' : quiet.reason})`,
    quiet.ok === false && quiet.reason.includes('太弱'))

  // Muted thud + noise throughout: no stable clear pitch in the body.
  const muted = (() => {
    const buf = noiseBuffer(-28, 1.05, 555777)
    const f = freqOf(45)
    for (let i = 0; i < Math.round(0.12 * SR); i++) {
      const t = i / SR
      buf[Math.round(0.05 * SR) + i] += 0.35 * Math.exp(-t * 25) * Math.sin(2 * Math.PI * f * t)
    }
    return buf
  })()
  const mutedRes = analyzeOpenStringCapture(muted, SR, 1, { silencePeakRms: 0.0004 })
  check(`muted/noisy capture rejected (got ${mutedRes.ok ? 'accepted?!' : mutedRes.reason})`,
    mutedRes.ok === false)
}

console.log('== buildPickupCalibrationProfile + summarizeTuningWarnings + validity ==')
let profile
{
  const reversed = [...cleanSamples].reverse()
  profile = buildPickupCalibrationProfile({
    silenceRms: 0.00028,
    silencePeakRms: 0.0004,
    strings: reversed,
    sampleRate: SR,
    deviceLabel: 'unit-test interface',
    calibratedAt: 1700000000000,
  })
  check('profile strings sorted 0..5',
    profile.strings.map((s) => s.stringIdx).join(',') === '0,1,2,3,4,5')
  check('profile version/device/sampleRate kept',
    profile.version === 1 && profile.deviceLabel === 'unit-test interface' && profile.sampleRate === SR)
  const quietest = Math.min(...cleanSamples.map((s) => Math.pow(10, s.peakDb / 20)))
  const expectedGate = Math.max(0.0004 * 3.5, quietest * 0.035, 0.007)
  check(`recommendedNoiseFloor matches formula (got ${profile.recommendedNoiseFloor}, expect ~${expectedGate.toFixed(4)})`,
    Math.abs(profile.recommendedNoiseFloor - expectedGate) <= 0.0002)
  check('quiet-studio gate lands in 0.007..0.012',
    profile.recommendedNoiseFloor >= 0.007 && profile.recommendedNoiseFloor <= 0.012)

  const noisyProfile = buildPickupCalibrationProfile({
    silenceRms: 0.008,
    silencePeakRms: 0.01,
    strings: cleanSamples,
    sampleRate: SR,
  })
  check(`noisy setup raises gate to ~0.035 (got ${noisyProfile.recommendedNoiseFloor})`,
    noisyProfile.recommendedNoiseFloor >= 0.03)

  check('built profile passes validator', isValidPickupCalibrationProfile(profile) === true)
  check('validator rejects null / garbage / wrong version',
    isValidPickupCalibrationProfile(null) === false &&
      isValidPickupCalibrationProfile({}) === false &&
      isValidPickupCalibrationProfile({ ...profile, version: 2 }) === false)
  check('validator rejects 5-string profile',
    isValidPickupCalibrationProfile({ ...profile, strings: profile.strings.slice(0, 5) }) === false)
  check('validator survives JSON round-trip',
    isValidPickupCalibrationProfile(JSON.parse(JSON.stringify(profile))) === true)
}
{
  const tweaked = {
    ...profile,
    strings: profile.strings.map((s) => {
      if (s.stringIdx === 1) return { ...s, cents: 28 }
      if (s.stringIdx === 2) return { ...s, cents: -16 }
      if (s.stringIdx === 4) return { ...s, cents: -30 }
      if (s.stringIdx === 3) return { ...s, cents: 5 }
      return { ...s, cents: 0 }
    }),
  }
  const warnings = summarizeTuningWarnings(tweaked)
  const texts = warnings.map((w) => w.text).join(' | ')
  check(`tuning warnings flag |cents|>=12 (${texts})`,
    warnings.length === 3 &&
      texts.includes('5弦偏高 +28c') &&
      texts.includes('4弦偏低 -16c') &&
      texts.includes('2弦偏低 -30c'))
  check('warnings respect custom threshold',
    summarizeTuningWarnings(tweaked, 40).length === 0)
}

console.log('== resolveCalibratedHfCeiling interpolation / extrapolation / fallback ==')
{
  const ceilings = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45]
  const fakeProfile = buildPickupCalibrationProfile({
    silenceRms: 0.0003,
    silencePeakRms: 0.0004,
    strings: OPEN_STRING_CALIBRATION_SPECS.map((spec) => ({
      stringIdx: spec.stringIdx,
      midi: spec.midi,
      medianHfRatio: 0.1,
      p90HfRatio: 0.12,
      hfCeiling: ceilings[spec.stringIdx],
      medianClarity: 0.9,
      peakDb: -14,
      cents: 0,
      sustainMs: 800,
    })),
    sampleRate: SR,
  })
  check('null profile falls back to default formula',
    resolveCalibratedHfCeiling(329.63, SR, null) === defaultCleanHfCeiling(329.63, SR))
  check('short profile (<6 strings) falls back to default',
    resolveCalibratedHfCeiling(220, SR, { ...fakeProfile, strings: fakeProfile.strings.slice(0, 3) }) ===
      defaultCleanHfCeiling(220, SR))
  check(`at E2 returns strings[0] ceiling (got ${resolveCalibratedHfCeiling(freqOf(40), SR, fakeProfile)})`,
    resolveCalibratedHfCeiling(freqOf(40), SR, fakeProfile) === 0.2)
  check('below E2 clamps to strings[0] ceiling',
    resolveCalibratedHfCeiling(70, SR, fakeProfile) === 0.2)
  check('at E4 returns strings[5] ceiling',
    resolveCalibratedHfCeiling(freqOf(64), SR, fakeProfile) === 0.45)
  const midFreq = Math.sqrt(freqOf(40) * freqOf(45))
  const mid = resolveCalibratedHfCeiling(midFreq, SR, fakeProfile)
  check(`log-midpoint between E2/A2 ≈ geometric mean 0.2236 (got ${mid.toFixed(4)})`,
    Math.abs(mid - Math.sqrt(0.2 * 0.25)) <= 0.01)
  const above = resolveCalibratedHfCeiling(freqOf(76), SR, fakeProfile)
  check(`above E4 scales up, clamped <= 0.68 (got ${above.toFixed(4)})`,
    above > 0.45 && above <= 0.68)
  const mono = [0, 1, 2, 3, 4, 5].every((i) => {
    const a = resolveCalibratedHfCeiling(freqOf(OPEN_STRING_CALIBRATION_SPECS[i].midi), SR, fakeProfile)
    return Math.abs(a - ceilings[i]) <= 1e-9
  })
  check('every open-string frequency resolves to its own ceiling', mono)
}

console.log('== RealtimeGuitarTracker honors calibrationProfile ==')
{
  // Bright, saw-like E4 (flat harmonics to k=24): diff-RMS ratio ≈ 0.6, above
  // the default ceiling*1.45 (≈0.52) but below a bright calibrated ceiling.
  const brightTone = (() => {
    const f = freqOf(64)
    const pre = Math.round(0.1 * SR)
    const n = Math.round(1.3 * SR)
    const tail = Math.round(0.3 * SR)
    const out = new Float32Array(pre + n + tail)
    for (let i = 0; i < n; i++) {
      const t = i / SR
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 2.2)
      let s = Math.sin(2 * Math.PI * f * t)
      for (let k = 2; k <= 24; k++) {
        s += 0.75 * Math.sin(2 * Math.PI * f * k * t + ((k * 1.7) % (Math.PI * 2)))
      }
      out[pre + i] = env * s
    }
    let peak = 0
    for (const v of out) peak = Math.max(peak, Math.abs(v))
    if (peak > 0) for (let i = 0; i < out.length; i++) out[i] = (out[i] / peak) * 0.55
    return out
  })()

  const runTracker = (calibrationProfile) => {
    const onsets = []
    const finalizes = []
    const tracker = new RealtimeGuitarTracker({
      noiseFloor: 0.008,
      minClarity: 0.78,
      calibrationProfile: calibrationProfile ?? null,
      onOnset: (e) => onsets.push(e),
      onFinalize: (e) => finalizes.push(e),
    })
    const chunk = 512
    for (let off = 0; off < brightTone.length; off += chunk) {
      const slice = brightTone.subarray(off, Math.min(brightTone.length, off + chunk))
      tracker.processBlock(slice, SR, (off + slice.length) / SR)
    }
    tracker.flush(brightTone.length / SR)
    return { onsets, finalizes }
  }

  const mkProfile = (ceiling) =>
    buildPickupCalibrationProfile({
      silenceRms: 0.0003,
      silencePeakRms: 0.0004,
      strings: OPEN_STRING_CALIBRATION_SPECS.map((spec) => ({
        stringIdx: spec.stringIdx,
        midi: spec.midi,
        medianHfRatio: 0.1,
        p90HfRatio: 0.12,
        hfCeiling: ceiling,
        medianClarity: 0.9,
        peakDb: -14,
        cents: 0,
        sustainMs: 800,
      })),
      sampleRate: SR,
    })

  const def = runTracker(null)
  const bright = runTracker(mkProfile(0.65))
  const low = runTracker(mkProfile(0.14))
  const buzzOf = (r) => (r.finalizes.length ? r.finalizes[r.finalizes.length - 1].buzzRatio : -1)
  check(`default tracker commits the bright E4 (midi ${def.onsets[0]?.midi ?? 'none'})`,
    def.onsets.some((e) => e.midi === 64))
  check(`default ceiling flags the bright pluck as buzz (buzzRatio ${buzzOf(def).toFixed(2)})`,
    buzzOf(def) > 0.3)
  check(`bright calibrated profile avoids false buzz (buzzRatio ${buzzOf(bright).toFixed(2)})`,
    buzzOf(bright) >= 0 && buzzOf(bright) < 0.25)
  check(`low-ceiling profile catches buzz (buzzRatio ${buzzOf(low).toFixed(2)})`,
    buzzOf(low) > 0.4 && buzzOf(low) > buzzOf(bright) + 0.3)
}

console.log('== SqliteAiStore getPref/setPref/deletePref round-trip ==')
{
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guitarx-pref-test-'))
  const dbFile = path.join(tmpDir, 'test.db')
  try {
    const store = new SqliteAiStore(dbFile)
    check('missing pref reads null', store.getPref('pickup_calibration_v1') === null)
    store.setPref('pickup_calibration_v1', '{"version":1}')
    check('setPref/getPref round-trip', store.getPref('pickup_calibration_v1') === '{"version":1}')
    store.setPref('pickup_calibration_v1', '{"version":1,"x":2}')
    check('setPref overwrites', store.getPref('pickup_calibration_v1') === '{"version":1,"x":2}')
    check('prefGet alias agrees', store.prefGet('pickup_calibration_v1') === '{"version":1,"x":2}')
    check('deletePref true once', store.deletePref('pickup_calibration_v1') === true)
    check('deletePref false when gone', store.deletePref('pickup_calibration_v1') === false)
    check('deleted pref reads null', store.getPref('pickup_calibration_v1') === null)
    store.close()

    const reopened = new SqliteAiStore(dbFile)
    reopened.setPref('k_after_reopen', 'v')
    check('pref persists across reopen', reopened.getPref('k_after_reopen') === 'v')
    reopened.close()
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
  check('temp DB cleaned up', !fs.existsSync(tmpDir))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)

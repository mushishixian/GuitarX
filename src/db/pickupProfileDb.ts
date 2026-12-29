import {
  isValidPickupCalibrationProfile,
  type PickupCalibrationProfile,
} from '@/audio/pickupCalibration'
import { saveAudioPref } from '@/beginner/storage'
import { isTauriRuntime, tauriInvoke } from './runtime'

export const PICKUP_CALIBRATION_PREF_KEY = 'pickup_calibration_v1'
export const PICKUP_CALIBRATION_LS_KEY = 'guitarx.pickupCalibration.v1'

export type PickupProfileBackend = 'rust-sqlite' | 'sqlite' | 'localstorage'

function parseProfile(raw: string | null): PickupCalibrationProfile | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isValidPickupCalibrationProfile(parsed) ? parsed : null
  } catch {
    return null
  }
}

function writeLocalStorage(profile: PickupCalibrationProfile): void {
  try {
    localStorage.setItem(PICKUP_CALIBRATION_LS_KEY, JSON.stringify(profile))
  } catch {
    // ignore storage quota / unavailable errors; SQLite stays authoritative.
  }
}

/** Synchronous localStorage read (validated); null when absent or invalid. */
export function loadCachedPickupProfile(): PickupCalibrationProfile | null {
  if (typeof localStorage === 'undefined') return null
  try {
    return parseProfile(localStorage.getItem(PICKUP_CALIBRATION_LS_KEY))
  } catch {
    return null
  }
}

/**
 * Load the persisted profile from Rust SQLite (`pref_get`) or the Vite
 * SQLite server (`GET /api/db/prefs`), falling back to the validated
 * localStorage cache. Successful database reads are synced to localStorage.
 */
export async function loadPickupProfile(): Promise<PickupCalibrationProfile | null> {
  if (isTauriRuntime()) {
    try {
      const raw = await tauriInvoke<string | null>('pref_get', {
        key: PICKUP_CALIBRATION_PREF_KEY,
      })
      const profile = parseProfile(raw)
      if (profile) {
        writeLocalStorage(profile)
        return profile
      }
    } catch {
      // fall through to Vite SQLite / localStorage
    }
  }

  try {
    const resp = await fetch(
      `/api/db/prefs?key=${encodeURIComponent(PICKUP_CALIBRATION_PREF_KEY)}`,
    )
    if (resp.ok) {
      const data = (await resp.json()) as { value?: string | null }
      const profile = parseProfile(data.value ?? null)
      if (profile) {
        writeLocalStorage(profile)
        return profile
      }
    }
  } catch {
    // fall through
  }

  return loadCachedPickupProfile()
}

/**
 * Persist the profile to localStorage, apply its recommended noise gate via
 * `saveAudioPref('gate', …)`, and write to Rust SQLite (`pref_set`) or the
 * Vite SQLite server (`PUT /api/db/prefs`). localStorage always succeeds
 * first, so the profile is usable even on static hosting.
 */
export async function savePickupProfile(
  profile: PickupCalibrationProfile,
): Promise<{ backend: PickupProfileBackend; ok: boolean }> {
  const serialized = JSON.stringify(profile)
  writeLocalStorage(profile)
  saveAudioPref('gate', profile.recommendedNoiseFloor)

  if (isTauriRuntime()) {
    try {
      await tauriInvoke<boolean>('pref_set', {
        key: PICKUP_CALIBRATION_PREF_KEY,
        value: serialized,
      })
      return { backend: 'rust-sqlite', ok: true }
    } catch {
      // fall through to Vite SQLite / localStorage
    }
  }

  try {
    const resp = await fetch('/api/db/prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: PICKUP_CALIBRATION_PREF_KEY, value: serialized }),
    })
    if (resp.ok) {
      return { backend: 'sqlite', ok: true }
    }
  } catch {
    // fall through
  }

  return { backend: 'localstorage', ok: true }
}

/** Clear the profile from localStorage and the database (Rust or Vite). */
export async function clearPickupProfile(): Promise<void> {
  try {
    localStorage.removeItem(PICKUP_CALIBRATION_LS_KEY)
  } catch {
    // ignore
  }

  if (isTauriRuntime()) {
    try {
      await tauriInvoke<boolean>('pref_delete', { key: PICKUP_CALIBRATION_PREF_KEY })
      return
    } catch {
      // fall through to Vite SQLite
    }
  }

  try {
    await fetch(
      `/api/db/prefs?key=${encodeURIComponent(PICKUP_CALIBRATION_PREF_KEY)}`,
      { method: 'DELETE' },
    )
  } catch {
    // localStorage already cleared; nothing else can be done without a backend.
  }
}

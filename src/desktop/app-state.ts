import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * App state that outlives a run but is not conversation: which session the pet
 * is on, and where its window sits. Kept beside config.json in the user data
 * directory, separate from config so the settings card never rewrites it.
 */
export interface AppState {
  sessionId?: string
  /** The window's bottom-left corner, which is the corner scaling keeps fixed. */
  pet?: { x: number; bottomY: number }
}

const FILE = 'state.json'

/** Same rule as JsonlSessionStore, so a stored id can always be loaded again. */
function isSessionId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512 && !value.includes('\0')
}

function isPet(value: unknown): value is { x: number; bottomY: number } {
  if (typeof value !== 'object' || value === null) return false
  const pet = value as Record<string, unknown>
  return Number.isFinite(pet.x) && Number.isFinite(pet.bottomY)
}

/**
 * Never throws: a missing file, broken JSON or a field of the wrong type is
 * simply state that is not there. A pet that cannot read its state still starts.
 */
export function readAppState(dir: string): AppState {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(join(dir, FILE), 'utf8'))
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}

  const raw = parsed as Record<string, unknown>
  const state: AppState = {}
  if (isSessionId(raw.sessionId)) state.sessionId = raw.sessionId
  if (isPet(raw.pet)) state.pet = { x: raw.pet.x, bottomY: raw.pet.bottomY }
  return state
}

/**
 * Merges a patch into the stored state. Never throws: when the write fails the
 * merged state is still returned, so the caller can log and carry on.
 */
export function writeAppState(
  dir: string,
  patch: Partial<AppState>,
  onError?: (error: unknown) => void,
): AppState {
  const merged: AppState = { ...readAppState(dir), ...patch }
  try {
    writeFileSync(join(dir, FILE), `${JSON.stringify(merged, null, 2)}\n`, 'utf8')
  } catch (error) {
    // A read-only profile must not stop the pet from moving, but the caller has
    // to hear about it: otherwise a lost position looks like a bug in the pet.
    onError?.(error)
  }
  return merged
}

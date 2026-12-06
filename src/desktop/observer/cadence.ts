import type { Temperament } from "./config.js"

export interface Cadence {
  /** How often the watcher wakes up. Zero means it never does. */
  tickMs: number
  /** Minimum model confidence before the pet speaks up. */
  speakThreshold: number
  /** False for the aloof temperament: the watcher does not run at all. */
  active: boolean
}

const CADENCES: Readonly<Record<Temperament, Cadence>> = {
  clingy: { tickMs: 30_000, speakThreshold: 0.3, active: true },
  normal: { tickMs: 180_000, speakThreshold: 0.5, active: true },
  reserved: { tickMs: 600_000, speakThreshold: 0.75, active: true },
  aloof: { tickMs: 0, speakThreshold: 1, active: false },
}

export function cadenceFor(temperament: Temperament, intervalMsOverride?: number): Cadence {
  const base = CADENCES[temperament]
  if (intervalMsOverride === undefined || !Number.isFinite(intervalMsOverride) || intervalMsOverride <= 0) {
    return { ...base }
  }
  return { ...base, tickMs: intervalMsOverride }
}

export interface ObserveInput {
  /** Process name and window title, joined into one comparable key. */
  currentWindowKey: string
  lastWindowKey: string | null
  /** When the previous observation happened, or null when there was none. */
  lastCaptureAt: number | null
  now: number
  cadence: Cadence
  minCaptureGapMs: number
}

/**
 * Decides whether this tick is worth an observation. Every input is local and
 * free, so this runs on every tick without cost; only a true result reaches UIA.
 */
export function shouldObserve(input: ObserveInput): boolean {
  if (!input.cadence.active) return false
  if (input.lastWindowKey !== null && input.currentWindowKey === input.lastWindowKey) return false
  if (input.lastCaptureAt !== null && input.now - input.lastCaptureAt < input.minCaptureGapMs) return false
  return true
}

/** Builds the comparable key for a window. */
export function windowKey(processName: string, title: string): string {
  return `${processName}\u0000${title}`
}

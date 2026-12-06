/**
 * The `memory` block of config.json. Everything here has a default, so a
 * missing or half-written block still gives a usable configuration.
 */
export interface MemoryOptions {
  enabled: boolean
  /** How many messages the window keeps, counted back from the newest. */
  window: number
  /** How many messages pile up outside the window before they are summarised. Infinity never summarises. */
  compactBatch: number
  longTerm: boolean
  /** How many turns the observer session keeps on disk. */
  observerTurns: number
}

/** The session the screen observer chats under, so it never mixes into the user's own. */
export const OBSERVER_SESSION = 'observer'

export const DEFAULT_MEMORY_OPTIONS: MemoryOptions = {
  enabled: true,
  window: 40,
  compactBatch: 20,
  longTerm: true,
  observerTurns: 3,
}

export function resolveMemoryOptions(raw: unknown): MemoryOptions {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_MEMORY_OPTIONS }
  }
  const block = raw as Record<string, unknown>
  return {
    enabled: flag(block.enabled, DEFAULT_MEMORY_OPTIONS.enabled),
    window: count(block.window, DEFAULT_MEMORY_OPTIONS.window),
    compactBatch: count(block.compactBatch, DEFAULT_MEMORY_OPTIONS.compactBatch),
    longTerm: flag(block.longTerm, DEFAULT_MEMORY_OPTIONS.longTerm),
    observerTurns: count(block.observerTurns, DEFAULT_MEMORY_OPTIONS.observerTurns),
  }
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** A count must be a whole positive number; anything else is a typo, not a setting. */
function count(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback
}

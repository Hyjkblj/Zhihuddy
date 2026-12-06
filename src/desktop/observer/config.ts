export type Temperament = "clingy" | "normal" | "reserved" | "aloof"

export const TEMPERAMENTS: readonly Temperament[] = ["clingy", "normal", "reserved", "aloof"]

/** How often the observer wakes up, per temperament. Zero means it never does. */
export const TEMPERAMENT_INTERVAL_MS: Readonly<Record<Temperament, number>> = {
  clingy: 30_000,
  normal: 180_000,
  reserved: 600_000,
  aloof: 0,
}

/**
 * Processes whose windows must never be observed: password managers and
 * credential stores. Matching is a case-insensitive substring on the process
 * name, so "1Password" also covers "1Password-Browser-Helper".
 */
export const DEFAULT_EXCLUDED_PROCESSES: readonly string[] = [
  "1password",
  "bitwarden",
  "dashlane",
  "keepass",
  "keeper",
  "lastpass",
  "protonpass",
]

/** Never observe the same window twice inside this window. */
const MIN_CAPTURE_GAP_MS = 60_000

export interface ObserverSettings {
  temperament: Temperament
  intervalMs: number
  minCaptureGapMs: number
  excludedProcesses: readonly string[]
}

/**
 * Reads the `observer` block. Returns null unless it is explicitly enabled, so a
 * missing or partial block never starts the watcher.
 */
export function parseObserverConfig(raw: unknown): ObserverSettings | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (record.enabled !== true) return null

  const temperament = isTemperament(record.temperament) ? record.temperament : "normal"
  const intervalMs = positiveNumber(record.intervalMs) ?? TEMPERAMENT_INTERVAL_MS[temperament]
  const excludedProcesses = stringList(record.excludedProcesses) ?? DEFAULT_EXCLUDED_PROCESSES

  return { temperament, intervalMs, minCaptureGapMs: MIN_CAPTURE_GAP_MS, excludedProcesses }
}

export function isTemperament(value: unknown): value is Temperament {
  return typeof value === "string" && (TEMPERAMENTS as readonly string[]).includes(value)
}

/** True when the process name is on the exclusion list, ignoring case. */
export function isExcluded(processName: string, excluded: readonly string[]): boolean {
  const name = processName.toLowerCase()
  return excluded.some(entry => name.includes(entry.toLowerCase()))
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const list = value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
  return list.length > 0 ? list : undefined
}

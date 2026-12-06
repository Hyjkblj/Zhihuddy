import { cadenceFor, shouldObserve, windowKey, type Cadence } from "./cadence.js"
import { isExcluded, type ObserverSettings } from "./config.js"
import type { ForegroundInfo } from "./model.js"

export interface WatcherDeps {
  getForeground(): ForegroundInfo | null
  settings: ObserverSettings
  /** Called once per window the watcher decides is worth looking at. */
  onActivity(info: ForegroundInfo): void
  now?(): number
  setInterval?(callback: () => void, ms: number): unknown
  clearInterval?(handle: unknown): void
}

/**
 * Polls the foreground window on the temperament schedule. The poll itself is
 * free (a few microseconds), so it runs on every tick; only a window that
 * changed after the debounce gap reaches the caller.
 */
export class ObserverWatcher {
  private readonly cadence: Cadence
  private timer: unknown = null
  private lastWindowKey: string | null = null
  private lastCaptureAt: number | null = null
  private started = false

  constructor(private readonly deps: WatcherDeps) {
    this.cadence = cadenceFor(deps.settings.temperament, deps.settings.intervalMs)
  }

  get running(): boolean {
    return this.started
  }

  start(): void {
    if (this.started || !this.cadence.active) return
    this.started = true
    const schedule = this.deps.setInterval ?? setInterval
    this.timer = schedule(() => { this.tick() }, this.cadence.tickMs)
  }

  stop(): void {
    if (!this.started) return
    this.started = false
    if (this.timer !== null) {
      const cancel = this.deps.clearInterval ?? clearInterval
      cancel(this.timer)
    }
    this.timer = null
  }

  /** One observation tick. Exposed so tests can drive it without real timers. */
  tick(): ForegroundInfo | null {
    const info = this.deps.getForeground()
    if (info === null) return null
    if (isExcluded(info.process, this.deps.settings.excludedProcesses)) return null

    const now = (this.deps.now ?? Date.now)()
    const key = windowKey(info.process, info.title)
    const verdict = shouldObserve({
      currentWindowKey: key,
      lastWindowKey: this.lastWindowKey,
      lastCaptureAt: this.lastCaptureAt,
      now,
      cadence: this.cadence,
      minCaptureGapMs: this.deps.settings.minCaptureGapMs,
    })
    if (!verdict) return null

    this.lastWindowKey = key
    this.lastCaptureAt = now
    this.deps.onActivity(info)
    return info
  }
}

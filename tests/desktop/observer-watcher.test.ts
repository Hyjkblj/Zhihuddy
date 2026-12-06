import { describe, expect, it, vi } from "vitest"
import { ObserverWatcher } from "../../src/desktop/observer/watcher.js"
import type { ObserverSettings } from "../../src/desktop/observer/config.js"
import type { ForegroundInfo } from "../../src/desktop/observer/model.js"

const settings: ObserverSettings = {
  temperament: "normal",
  intervalMs: 180_000,
  minCaptureGapMs: 60_000,
  excludedProcesses: ["keepass"],
}

function info(processName: string, title: string): ForegroundInfo {
  return { hwnd: "1", title, pid: 42, process: processName }
}

function build(overrides: Partial<{
  getForeground: () => ForegroundInfo | null
  settings: ObserverSettings
  now: () => number
}> = {}) {
  const onActivity = vi.fn()
  let clock = 0
  const watcher = new ObserverWatcher({
    getForeground: overrides.getForeground ?? (() => info("Code.exe", "main.ts")),
    settings: overrides.settings ?? settings,
    onActivity,
    now: overrides.now ?? (() => clock),
  })
  return { watcher, onActivity, advance: (ms: number) => { clock += ms }, setClock: (v: number) => { clock = v } }
}

describe("ObserverWatcher.tick", () => {
  it("returns null when there is no foreground window", () => {
    const { watcher, onActivity } = build({ getForeground: () => null })
    expect(watcher.tick()).toBeNull()
    expect(onActivity).not.toHaveBeenCalled()
  })

  it("skips an excluded process", () => {
    const { watcher, onActivity } = build({ getForeground: () => info("KeePass.exe", "vault") })
    expect(watcher.tick()).toBeNull()
    expect(onActivity).not.toHaveBeenCalled()
  })

  it("emits the first window it sees", () => {
    const { watcher, onActivity } = build()
    expect(watcher.tick()).not.toBeNull()
    expect(onActivity).toHaveBeenCalledTimes(1)
  })

  it("does not emit the same window twice", () => {
    const { watcher, onActivity } = build()
    watcher.tick()
    expect(watcher.tick()).toBeNull()
    expect(onActivity).toHaveBeenCalledTimes(1)
  })

  it("does not emit a new window inside the debounce gap", () => {
    let current = info("Code.exe", "a.ts")
    const { watcher, onActivity, advance } = build({ getForeground: () => current })
    watcher.tick()
    current = info("Code.exe", "b.ts")
    advance(30_000)
    expect(watcher.tick()).toBeNull()
    expect(onActivity).toHaveBeenCalledTimes(1)
  })

  it("emits a new window once the gap has passed", () => {
    let current = info("Code.exe", "a.ts")
    const { watcher, onActivity, advance } = build({ getForeground: () => current })
    watcher.tick()
    current = info("Code.exe", "b.ts")
    advance(60_000)
    expect(watcher.tick()).not.toBeNull()
    expect(onActivity).toHaveBeenCalledTimes(2)
  })
})

describe("ObserverWatcher lifecycle", () => {
  it("stays stopped for the aloof temperament", () => {
    const { watcher } = build({ settings: { ...settings, temperament: "aloof" } })
    watcher.start()
    expect(watcher.running).toBe(false)
  })

  it("reports running after start and stopped after stop", () => {
    const { watcher } = build()
    watcher.start()
    expect(watcher.running).toBe(true)
    watcher.stop()
    expect(watcher.running).toBe(false)
  })

  it("does not start twice", () => {
    const { watcher } = build()
    watcher.start()
    watcher.start()
    expect(watcher.running).toBe(true)
    watcher.stop()
    expect(watcher.running).toBe(false)
  })
})

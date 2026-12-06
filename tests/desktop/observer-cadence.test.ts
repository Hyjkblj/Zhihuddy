import { describe, expect, it } from "vitest"
import { cadenceFor, shouldObserve } from "../../src/desktop/observer/cadence.js"

describe("cadenceFor", () => {
  it("maps every temperament to its tick and threshold", () => {
    expect(cadenceFor("clingy")).toEqual({ tickMs: 30_000, speakThreshold: 0.3, active: true })
    expect(cadenceFor("normal")).toEqual({ tickMs: 180_000, speakThreshold: 0.5, active: true })
    expect(cadenceFor("reserved")).toEqual({ tickMs: 600_000, speakThreshold: 0.75, active: true })
    expect(cadenceFor("aloof")).toEqual({ tickMs: 0, speakThreshold: 1, active: false })
  })

  it("lets an explicit interval override the tick only", () => {
    expect(cadenceFor("normal", 45_000)).toEqual({ tickMs: 45_000, speakThreshold: 0.5, active: true })
  })

  it("ignores a non-positive override", () => {
    expect(cadenceFor("normal", 0).tickMs).toBe(180_000)
    expect(cadenceFor("normal", -1).tickMs).toBe(180_000)
  })
})

const base = {
  currentWindowKey: "Code|main.ts",
  lastWindowKey: "Code|other.ts",
  lastCaptureAt: 0,
  now: 120_000,
  cadence: cadenceFor("normal"),
  minCaptureGapMs: 60_000,
}

describe("shouldObserve", () => {
  it("observes when the window changed and the gap has passed", () => {
    expect(shouldObserve(base)).toBe(true)
  })

  it("never observes on the aloof temperament", () => {
    expect(shouldObserve({ ...base, cadence: cadenceFor("aloof") })).toBe(false)
  })

  it("skips when the window did not change", () => {
    expect(shouldObserve({ ...base, lastWindowKey: "Code|main.ts" })).toBe(false)
  })

  it("observes the first window when nothing was seen yet", () => {
    expect(shouldObserve({ ...base, lastWindowKey: null })).toBe(true)
  })

  it("skips inside the debounce gap", () => {
    expect(shouldObserve({ ...base, lastCaptureAt: 90_000, now: 120_000 })).toBe(false)
  })

  it("observes exactly at the debounce boundary", () => {
    expect(shouldObserve({ ...base, lastCaptureAt: 60_000, now: 120_000 })).toBe(true)
  })
})

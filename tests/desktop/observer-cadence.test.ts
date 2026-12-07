import { describe, expect, it } from "vitest"
import { cadenceFor, shouldObserve } from "../../src/desktop/observer/cadence.js"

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

  it("observes the first window when nothing was seen yet", () => {
    expect(shouldObserve({ ...base, lastWindowKey: null })).toBe(true)
  })

  it("skips inside the debounce gap", () => {
    expect(shouldObserve({ ...base, lastCaptureAt: 90_000, now: 120_000 })).toBe(false)
  })

  it("observes exactly at the debounce boundary", () => {
    expect(shouldObserve({ ...base, lastCaptureAt: 60_000, now: 120_000 })).toBe(true)
  })

  it("speaks again in an unchanged window once a full tick has passed", () => {
    expect(shouldObserve({
      ...base,
      lastWindowKey: "Code|main.ts",
      lastCaptureAt: 0,
      now: 180_000,
    })).toBe(true)
  })

  it("stays quiet in an unchanged window before a full tick", () => {
    expect(shouldObserve({
      ...base,
      lastWindowKey: "Code|main.ts",
      lastCaptureAt: 0,
      now: 120_000,
    })).toBe(false)
  })

  it("a shorter interval makes an unchanged window speak sooner", () => {
    const quick = { ...base, lastWindowKey: "Code|main.ts", lastCaptureAt: 0, now: 90_000 }
    expect(shouldObserve({ ...quick, cadence: cadenceFor("clingy") })).toBe(true)
    expect(shouldObserve({ ...quick, cadence: cadenceFor("normal") })).toBe(false)
  })
})

import { describe, expect, it } from "vitest"
import { GUIDE_STEPS, clampStep, isLastStep, stepProgress } from "../../src/desktop/renderer/guide.js"

describe("GUIDE_STEPS", () => {
  it("covers the essentials of a first run", () => {
    expect(GUIDE_STEPS.length).toBeGreaterThanOrEqual(5)
  })

  it("never leaves a step blank", () => {
    for (const step of GUIDE_STEPS) {
      expect(step.title.trim()).not.toBe("")
      expect(step.body.trim()).not.toBe("")
      expect(step.tip.trim()).not.toBe("")
    }
  })

  it("keeps every body short enough for one panel", () => {
    for (const step of GUIDE_STEPS) {
      expect(step.body.length).toBeLessThan(90)
    }
  })

  it("uses distinct titles so the walkthrough never repeats itself", () => {
    expect(new Set(GUIDE_STEPS.map(step => step.title)).size).toBe(GUIDE_STEPS.length)
  })
})

describe("clampStep", () => {
  it("keeps an in-range index", () => {
    expect(clampStep(2, 6)).toBe(2)
  })

  it("clamps both ends", () => {
    expect(clampStep(-1, 6)).toBe(0)
    expect(clampStep(99, 6)).toBe(5)
  })

  it("falls back to the first step for junk", () => {
    expect(clampStep(Number.NaN, 6)).toBe(0)
    expect(clampStep(Number.POSITIVE_INFINITY, 6)).toBe(0)
  })

  it("survives an empty list", () => {
    expect(clampStep(3, 0)).toBe(0)
  })
})

describe("isLastStep", () => {
  it("is true only at the end", () => {
    expect(isLastStep(5, 6)).toBe(true)
    expect(isLastStep(4, 6)).toBe(false)
  })

  it("treats an empty list as finished", () => {
    expect(isLastStep(0, 0)).toBe(true)
  })
})

describe("stepProgress", () => {
  it("counts from one", () => {
    expect(stepProgress(0, 6)).toBe("1 / 6")
    expect(stepProgress(5, 6)).toBe("6 / 6")
  })

  it("never shows an out-of-range number", () => {
    expect(stepProgress(99, 6)).toBe("6 / 6")
  })
})

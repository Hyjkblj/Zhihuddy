import { describe, expect, it } from "vitest"
import { CLICK_MAX_MS, CLICK_SLOP_PX, WALK_SLOP_PX, directionFor, isClick } from "../../src/desktop/renderer/pointer.js"

const sample = (over: Partial<Parameters<typeof isClick>[0]> = {}) => ({
  startX: 100, startY: 100, x: 100, y: 100, startedAt: 0, now: 100, ...over,
})

describe("isClick", () => {
  it("treats a still, short press as a click", () => {
    expect(isClick(sample())).toBe(true)
  })

  it("accepts movement inside the slop", () => {
    expect(isClick(sample({ x: 100 + CLICK_SLOP_PX, y: 100 - CLICK_SLOP_PX }))).toBe(true)
  })

  it("rejects a real drag", () => {
    expect(isClick(sample({ x: 100 + CLICK_SLOP_PX + 1 }))).toBe(false)
    expect(isClick(sample({ y: 100 - CLICK_SLOP_PX - 1 }))).toBe(false)
  })

  it("rejects a long press even when still", () => {
    expect(isClick(sample({ now: CLICK_MAX_MS + 1 }))).toBe(false)
  })
})

describe("directionFor", () => {
  it("returns right for positive movement", () => {
    expect(directionFor(WALK_SLOP_PX + 1)).toBe("walk-right")
  })

  it("returns left for negative movement", () => {
    expect(directionFor(-WALK_SLOP_PX - 1)).toBe("walk-left")
  })

  it("returns null inside the slop", () => {
    expect(directionFor(0)).toBeNull()
    expect(directionFor(WALK_SLOP_PX)).toBeNull()
  })
})
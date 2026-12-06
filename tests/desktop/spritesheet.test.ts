import { describe, expect, it } from "vitest"
import {
  ATLAS, ROWS, backgroundPosition, frameOffset, loopDuration, rowFor, stateForMode,
} from "../../src/desktop/renderer/spritesheet.js"

describe("atlas geometry", () => {
  it("matches the declared dimensions", () => {
    expect(ATLAS.columns * ATLAS.cellWidth).toBe(ATLAS.width)
    expect(ATLAS.rows * ATLAS.cellHeight).toBe(ATLAS.height)
  })

  it("declares one row per state, in row order", () => {
    expect(ROWS).toHaveLength(ATLAS.rows)
    expect(ROWS.map(entry => entry.row)).toEqual(ROWS.map((_, i) => i))
    expect(new Set(ROWS.map(entry => entry.state)).size).toBe(ROWS.length)
  })

  it("gives every row one duration per frame", () => {
    for (const row of ROWS) expect(row.durations).toHaveLength(row.frames)
  })

  it("keeps every row inside the column count", () => {
    for (const row of ROWS) expect(row.frames).toBeLessThanOrEqual(ATLAS.columns)
  })

  it("offers more actions than the codex contract", () => {
    expect(ROWS.length).toBeGreaterThan(9)
  })
})

describe("frameOffset", () => {
  it("places the first cell at the origin", () => {
    expect(frameOffset(0, 0)).toEqual({ x: 0, y: 0 })
  })

  it("steps by one cell", () => {
    expect(frameOffset(2, 3)).toEqual({ x: 576, y: 384 })
  })

  it("renders a negative background position", () => {
    expect(backgroundPosition(1, 2)).toBe("-384px -192px")
  })
})

describe("stateForMode", () => {
  it("maps each mode to its row", () => {
    expect(stateForMode("idle")).toBe("idle")
    expect(stateForMode("thinking")).toBe("thinking")
    expect(stateForMode("tool")).toBe("working")
    expect(stateForMode("speaking")).toBe("talking")
    expect(stateForMode("error")).toBe("failed")
  })
})

describe("loopDuration", () => {
  it("sums the row durations", () => {
    expect(loopDuration("dragged")).toBe(680)
    expect(loopDuration("idle")).toBe(2160)
  })
})

describe("rowFor", () => {
  it("rejects an unknown state", () => {
    expect(() => rowFor("nope" as never)).toThrow()
  })
})

import { describe, expect, it } from "vitest"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MAX_SCALE, MIN_SCALE, clampScale, readSettings, writeSettings } from "../../src/desktop/settings.js"

function dir(): string {
  return mkdtempSync(join(tmpdir(), "zh-scale-"))
}

describe("clampScale", () => {
  it("keeps a value inside the range", () => {
    expect(clampScale(1.25)).toBe(1.25)
  })

  it("clamps past the limits", () => {
    expect(clampScale(9)).toBe(MAX_SCALE)
    expect(clampScale(0.1)).toBe(MIN_SCALE)
  })

  it("falls back to 1 for junk", () => {
    expect(clampScale(undefined)).toBe(1)
    expect(clampScale("big")).toBe(1)
    expect(clampScale(Number.NaN)).toBe(1)
    expect(clampScale(Number.POSITIVE_INFINITY)).toBe(1)
  })
})

describe("uiScale persistence", () => {
  it("defaults to 1 when nothing is stored", () => {
    expect(readSettings(dir()).uiScale).toBe(1)
  })

  it("round-trips a saved scale", () => {
    const d = dir()
    writeSettings(d, { uiScale: 1.4 })
    expect(readSettings(d).uiScale).toBe(1.4)
  })

  it("clamps a stored value that is out of range", () => {
    const d = dir()
    writeSettings(d, { uiScale: 5 })
    expect(readSettings(d).uiScale).toBe(MAX_SCALE)
  })
})

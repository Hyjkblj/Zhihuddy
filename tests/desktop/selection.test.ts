import { describe, expect, it } from "vitest"
import { readSelection, MAX_SELECTION_LENGTH } from "../../src/desktop/selection.js"

describe("readSelection", () => {
  it("trims surrounding whitespace", () => {
    expect(readSelection(() => "  hello  ")).toBe("hello")
  })

  it("returns null for blank input", () => {
    expect(readSelection(() => "   ")).toBeNull()
    expect(readSelection(() => "")).toBeNull()
  })

  it("truncates very long text", () => {
    const long = "a".repeat(MAX_SELECTION_LENGTH + 500)
    const result = readSelection(() => long)
    expect(result?.length).toBe(MAX_SELECTION_LENGTH)
  })

  it("returns null when reading throws", () => {
    expect(readSelection(() => { throw new Error("clipboard busy") })).toBeNull()
  })

  it("keeps text exactly at the limit", () => {
    const exact = "b".repeat(MAX_SELECTION_LENGTH)
    expect(readSelection(() => exact)?.length).toBe(MAX_SELECTION_LENGTH)
  })
})

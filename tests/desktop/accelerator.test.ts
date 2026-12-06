import { describe, expect, it } from "vitest"
import { isModifierKey, toAccelerator } from "../../src/desktop/renderer/accelerator.js"

const base = { key: "q", ctrl: false, alt: false, shift: false, meta: false }

describe("toAccelerator", () => {
  it("builds the combination in Electron order", () => {
    expect(toAccelerator({ ...base, ctrl: true, alt: true })).toBe("Ctrl+Alt+Q")
  })

  it("orders modifiers regardless of the order pressed", () => {
    expect(toAccelerator({ ...base, shift: true, ctrl: true })).toBe("Ctrl+Shift+Q")
  })

  it("maps named keys", () => {
    expect(toAccelerator({ ...base, key: " ", ctrl: true })).toBe("Ctrl+Space")
    expect(toAccelerator({ ...base, key: "ArrowUp", ctrl: true })).toBe("Ctrl+Up")
    expect(toAccelerator({ ...base, key: "Enter", ctrl: true })).toBe("Ctrl+Return")
  })

  it("accepts function keys and digits", () => {
    expect(toAccelerator({ ...base, key: "F5", ctrl: true })).toBe("Ctrl+F5")
    expect(toAccelerator({ ...base, key: "1", alt: true })).toBe("Alt+1")
  })

  it("rejects a bare key with no modifier", () => {
    expect(toAccelerator(base)).toBeNull()
  })

  it("rejects a modifier on its own", () => {
    expect(toAccelerator({ ...base, key: "Control", ctrl: true })).toBeNull()
    expect(toAccelerator({ ...base, key: "Shift", shift: true })).toBeNull()
  })

  it("rejects keys Electron cannot name", () => {
    expect(toAccelerator({ ...base, key: "AudioVolumeUp", ctrl: true })).toBeNull()
  })

  it("keeps Super for the windows key", () => {
    expect(toAccelerator({ ...base, meta: true })).toBe("Super+Q")
  })
})

describe("isModifierKey", () => {
  it("recognises the four modifiers", () => {
    for (const key of ["Control", "Shift", "Alt", "Meta"]) expect(isModifierKey(key)).toBe(true)
  })

  it("rejects a normal key", () => {
    expect(isModifierKey("q")).toBe(false)
  })
})

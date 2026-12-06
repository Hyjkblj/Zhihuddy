import { describe, expect, it, vi } from "vitest"
import { DEFAULT_HOTKEYS, registerHotkeys, resolveHotkeys } from "../../src/desktop/hotkeys.js"
import type { HotkeyAction } from "../../src/desktop/hotkeys.js"

function handlers() {
  return {
    "search-selection": vi.fn(),
    "hot-selection": vi.fn(),
    "observe-now": vi.fn(),
    "toggle-pet": vi.fn(),
    "preview": vi.fn(),
  } satisfies Record<HotkeyAction, () => void>
}

const TOTAL = DEFAULT_HOTKEYS.length

describe("DEFAULT_HOTKEYS", () => {
  it("binds every action to a distinct accelerator", () => {
    expect(TOTAL).toBe(5)
    expect(new Set(DEFAULT_HOTKEYS.map(spec => spec.accelerator)).size).toBe(TOTAL)
  })

  it("keeps the two Zhihu features on separate keys", () => {
    const search = DEFAULT_HOTKEYS.find(spec => spec.action === "search-selection")
    const hot = DEFAULT_HOTKEYS.find(spec => spec.action === "hot-selection")
    expect(search?.accelerator).toBe("Ctrl+Alt+Q")
    expect(hot?.accelerator).toBe("Ctrl+Alt+D")
  })
})

describe("resolveHotkeys", () => {
  it("overrides a single action and leaves the rest", () => {
    const specs = resolveHotkeys({ "hot-selection": "Ctrl+Shift+H" })
    expect(specs.find(s => s.action === "hot-selection")?.accelerator).toBe("Ctrl+Shift+H")
    expect(specs.find(s => s.action === "search-selection")?.accelerator).toBe("Ctrl+Alt+Q")
  })

  it("falls back to the default for a blank override", () => {
    const specs = resolveHotkeys({ "hot-selection": "   " })
    expect(specs.find(s => s.action === "hot-selection")?.accelerator).toBe("Ctrl+Alt+D")
  })
})

describe("registerHotkeys", () => {
  it("registers everything when the platform accepts it", () => {
    const report = registerHotkeys(() => true, handlers())
    expect(report.failed).toEqual([])
    expect(report.registered).toHaveLength(TOTAL)
  })

  it("falls back to the next accelerator when the first is taken", () => {
    const report = registerHotkeys(accelerator => accelerator !== "Ctrl+Alt+E", handlers())
    expect(report.registered).toHaveLength(TOTAL)
    expect(report.failed).toEqual([])
    expect(report.bound["observe-now"]).toBe("Ctrl+Shift+E")
  })

  it("reports a failure only when every candidate is taken", () => {
    const report = registerHotkeys(
      accelerator => !accelerator.startsWith("Ctrl+Alt+E") && accelerator !== "Ctrl+Shift+E",
      handlers(),
    )
    expect(report.failed).toEqual([{ accelerator: "Ctrl+Alt+E", action: "observe-now" }])
    expect(report.bound["observe-now"]).toBeUndefined()
  })

  it("pairs each accelerator with its own handler", () => {
    const spies = handlers()
    const calls: Array<[string, () => void]> = []
    registerHotkeys((accelerator, handler) => { calls.push([accelerator, handler]); return true }, spies)
    expect(calls).toHaveLength(TOTAL)
    expect(calls[0]?.[0]).toBe("Ctrl+Alt+Q")
    expect(calls[0]?.[1]).toBe(spies["search-selection"])
    expect(calls[1]?.[0]).toBe("Ctrl+Alt+D")
    expect(calls[1]?.[1]).toBe(spies["hot-selection"])
    expect(calls[2]?.[1]).toBe(spies["observe-now"])
  })

  it("tries every candidate and registers nothing when all are rejected", () => {
    const calls: string[] = []
    const report = registerHotkeys((accelerator) => { calls.push(accelerator); return false }, handlers())
    const candidates = DEFAULT_HOTKEYS.reduce((sum, spec) => sum + 1 + (spec.fallbacks?.length ?? 0), 0)
    expect(calls).toHaveLength(candidates)
    expect(report.registered).toEqual([])
    expect(report.failed).toHaveLength(TOTAL)
  })

  it("accepts an explicit spec list so settings can change the keys", () => {
    const calls: string[] = []
    registerHotkeys(
      (accelerator) => { calls.push(accelerator); return true },
      handlers(),
      resolveHotkeys({ "search-selection": "Ctrl+Shift+Q" }),
    )
    expect(calls).toContain("Ctrl+Shift+Q")
    expect(calls).not.toContain("Ctrl+Alt+Q")
  })
})

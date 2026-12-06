import { describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readSettings, writeSettings } from "../../src/desktop/settings.js"
import { DEFAULT_HOTKEYS } from "../../src/desktop/hotkeys.js"

function dir(): string {
  return mkdtempSync(join(tmpdir(), "zh-keys-"))
}

describe("settings hotkeys", () => {
  it("reports the defaults when nothing is stored", () => {
    const view = readSettings(dir())
    for (const spec of DEFAULT_HOTKEYS) {
      expect(view.hotkeys[spec.action]).toBe(spec.accelerator)
    }
  })

  it("applies a stored override over the default", () => {
    const d = dir()
    writeSettings(d, { hotkeys: { "observe-now": "Ctrl+Shift+E" } })
    const view = readSettings(d)
    expect(view.hotkeys["observe-now"]).toBe("Ctrl+Shift+E")
    expect(view.hotkeys["search-selection"]).toBe("Ctrl+Alt+Q")
  })

  it("writes only the deviations, keeping the file short", () => {
    const d = dir()
    writeSettings(d, { hotkeys: { "observe-now": "Ctrl+Shift+E" } })
    const raw = JSON.parse(readFileSync(join(d, "config.json"), "utf8"))
    expect(raw.hotkeys).toEqual({ "observe-now": "Ctrl+Shift+E" })
  })

  it("resets an action to its default when the value is blank", () => {
    const d = dir()
    writeSettings(d, { hotkeys: { "observe-now": "Ctrl+Shift+E" } })
    writeSettings(d, { hotkeys: { "observe-now": "" } })
    expect(readSettings(d).hotkeys["observe-now"]).toBe("Ctrl+Alt+E")
    const raw = JSON.parse(readFileSync(join(d, "config.json"), "utf8"))
    expect(raw.hotkeys).toBeUndefined()
  })

  it("drops the map entirely when every value matches the default", () => {
    const d = dir()
    writeSettings(d, { hotkeys: { "observe-now": "Ctrl+Alt+E" } })
    const raw = JSON.parse(readFileSync(join(d, "config.json"), "utf8"))
    expect(raw.hotkeys).toBeUndefined()
  })
})

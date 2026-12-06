import { describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { maskKey, readSettings, writeSettings } from "../../src/desktop/settings.js"

function dir(): string {
  return mkdtempSync(join(tmpdir(), "zh-settings-"))
}

describe("maskKey", () => {
  it("keeps only the ends", () => {
    expect(maskKey("sk-abcdefghijklmn")).toBe("sk-…klmn")
  })
  it("hides short keys completely", () => {
    expect(maskKey("short")).toBe("…")
  })
  it("returns empty for an empty key", () => {
    expect(maskKey("")).toBe("")
  })
})

describe("readSettings", () => {
  it("reports an empty config", () => {
    const view = readSettings(dir())
    expect(view.hasApiKey).toBe(false)
    expect(view.temperament).toBe("normal")
    expect(view.observerEnabled).toBe(false)
  })

  it("reads an existing config", () => {
    const d = dir()
    writeFileSync(join(d, "config.json"), JSON.stringify({
      apiKey: "sk-1234567890", zhihuCliHome: "D:/cli",
      observer: { enabled: true, temperament: "aloof" },
    }))
    const view = readSettings(d)
    expect(view.hasApiKey).toBe(true)
    expect(view.apiKeyHint).toBe("sk-…7890")
    expect(view.zhihuCliHome).toBe("D:/cli")
    expect(view.observerEnabled).toBe(true)
    expect(view.temperament).toBe("aloof")
  })
})

describe("writeSettings", () => {
  it("creates the file with the patch", () => {
    const d = dir()
    const view = writeSettings(d, { apiKey: "sk-new-key-here" })
    expect(view.hasApiKey).toBe(true)
    const raw = JSON.parse(readFileSync(join(d, "config.json"), "utf8"))
    expect(raw.apiKey).toBe("sk-new-key-here")
  })

  it("preserves keys it does not manage", () => {
    const d = dir()
    writeFileSync(join(d, "config.json"), JSON.stringify({ image2: "keep-me", apiKey: "old" }))
    writeSettings(d, { model: "deepseek-chat" })
    const raw = JSON.parse(readFileSync(join(d, "config.json"), "utf8"))
    expect(raw.image2).toBe("keep-me")
    expect(raw.apiKey).toBe("old")
    expect(raw.model).toBe("deepseek-chat")
  })

  it("clears a field when the patch is blank", () => {
    const d = dir()
    writeFileSync(join(d, "config.json"), JSON.stringify({ model: "old" }))
    writeSettings(d, { model: "   " })
    const raw = JSON.parse(readFileSync(join(d, "config.json"), "utf8"))
    expect(raw.model).toBeUndefined()
  })

  it("ignores an unknown temperament", () => {
    const d = dir()
    writeSettings(d, { temperament: "chaotic" })
    expect(readSettings(d).temperament).toBe("normal")
  })
})

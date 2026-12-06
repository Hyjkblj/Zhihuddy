import { describe, expect, it } from "vitest"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveBridgePath } from "../../src/desktop/observer/uia/tree.js"

function layout(withUnpacked: boolean): string {
  const root = mkdtempSync(join(tmpdir(), "zh-bridge-"))
  const packed = join(root, "app.asar", "dist-cjs", "desktop", "observer", "uia")
  mkdirSync(packed, { recursive: true })
  writeFileSync(join(packed, "bridge.ps1"), "# packed copy")
  if (withUnpacked) {
    const loose = join(root, "app.asar.unpacked", "dist-cjs", "desktop", "observer", "uia")
    mkdirSync(loose, { recursive: true })
    writeFileSync(join(loose, "bridge.ps1"), "# unpacked copy")
  }
  return packed
}

describe("resolveBridgePath", () => {
  it("prefers the unpacked copy inside a packaged app", () => {
    const packed = layout(true)
    expect(resolveBridgePath(packed)).toBe(
      join(packed.replace(`${join("", "app.asar")}`, "app.asar.unpacked"), "bridge.ps1").replace("app.asar.unpacked", "app.asar.unpacked"),
    )
  })

  it("falls back to the packed path when no unpacked copy exists", () => {
    const packed = layout(false)
    expect(resolveBridgePath(packed)).toBe(join(packed, "bridge.ps1"))
  })

  it("leaves a development path untouched", () => {
    const root = mkdtempSync(join(tmpdir(), "zh-dev-"))
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, "bridge.ps1"), "# dev")
    expect(resolveBridgePath(root)).toBe(join(root, "bridge.ps1"))
  })
})

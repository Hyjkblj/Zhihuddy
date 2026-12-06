import { describe, expect, it } from "vitest"
import { join } from "node:path"
import { locateZhihuCli } from "../../src/desktop/zhihu-locate.js"

const APP = "D:/app"
const USER = "C:/user"

function fakeFs(present: string[]) {
  const set = new Set(present.map(p => p.replace(/\\/g, "/")))
  return (path: string): boolean => set.has(path.replace(/\\/g, "/"))
}

describe("locateZhihuCli", () => {
  it("finds the copy bundled as an extra resource", () => {
    const exists = fakeFs([join(APP, "resources", ".zhihu-cli", "current", "zhihu-cli.exe")])
    expect(locateZhihuCli({ appPath: APP, userData: USER, exists }))
      .toBe(join(APP, "resources", ".zhihu-cli"))
  })

  it("returns undefined when nothing is installed", () => {
    expect(locateZhihuCli({ appPath: APP, userData: USER, exists: fakeFs([]) })).toBeUndefined()
  })

  it("prefers an explicit setting", () => {
    const exists = fakeFs([join("D:/custom", "current", "zhihu-cli.exe")])
    expect(locateZhihuCli({ configured: "D:/custom", appPath: APP, userData: USER, exists }))
      .toBe("D:/custom")
  })

  it("rejects an explicit setting with no binary", () => {
    const exists = fakeFs([join(APP, ".zhihu-cli", "current", "zhihu-cli.exe")])
    expect(locateZhihuCli({ configured: "D:/gone", appPath: APP, userData: USER, exists }))
      .toBeUndefined()
  })

  it("finds a portable copy beside the executable", () => {
    const home = join(APP, ".zhihu-cli")
    const exists = fakeFs([join(home, "current", "zhihu-cli.exe")])
    expect(locateZhihuCli({ appPath: APP, userData: USER, exists })).toBe(home)
  })

  it("accepts a flat unpacked binary", () => {
    const home = join(APP, ".zhihu-cli")
    const exists = fakeFs([join(home, "zhihu-cli.exe")])
    expect(locateZhihuCli({ appPath: APP, userData: USER, exists })).toBe(home)
  })

  it("falls back to the parent directory", () => {
    const home = join(APP, "..", ".zhihu-cli")
    const exists = fakeFs([join(home, "current", "zhihu-cli.exe")])
    expect(locateZhihuCli({ appPath: APP, userData: USER, exists })).toBe(home)
  })

  it("falls back to the user data directory", () => {
    const home = join(USER, ".zhihu-cli")
    const exists = fakeFs([join(home, "current", "zhihu-cli.exe")])
    expect(locateZhihuCli({ appPath: APP, userData: USER, exists })).toBe(home)
  })
})

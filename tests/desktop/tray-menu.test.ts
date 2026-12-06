import { describe, expect, it } from "vitest"
import { buildTrayMenu } from "../../src/desktop/tray-menu.js"

const base = {
  petVisible: true,
  observerEnabled: false,
  launchAtLogin: false,
  hotkeyFailures: [] as string[],
  quotaSummary: "知乎额度：8 项可用",
}

describe("buildTrayMenu", () => {
  it("starts with the toggle and the hotkey actions", () => {
    const menu = buildTrayMenu(base)
    expect(menu[0]?.id).toBe("toggle-pet")
    expect(menu[1]?.id).toBe("search-selection")
    expect(menu[2]?.id).toBe("hot-selection")
    expect(menu[3]?.id).toBe("observe-now")
  })

  it("labels the toggle from visibility", () => {
    expect(buildTrayMenu({ ...base, petVisible: true })[0]?.label).toBe("隐藏宠物")
    expect(buildTrayMenu({ ...base, petVisible: false })[0]?.label).toBe("显示宠物")
  })

  it("checks the observer box from its state", () => {
    const off = buildTrayMenu(base).find(item => item.id === "toggle-observer")
    expect(off?.type).toBe("checkbox")
    expect(off?.checked).toBe(false)
    const on = buildTrayMenu({ ...base, observerEnabled: true }).find(item => item.id === "toggle-observer")
    expect(on?.checked).toBe(true)
  })

  it("shows the quota summary as a label", () => {
    const quota = buildTrayMenu(base).find(item => item.id === "quota")
    expect(quota?.label).toBe("知乎额度：8 项可用")
  })

  it("always ends with quit", () => {
    const menu = buildTrayMenu(base)
    expect(menu[menu.length - 1]?.id).toBe("quit")
  })

  it("surfaces hotkey failures without dropping the rest", () => {
    const menu = buildTrayMenu({ ...base, hotkeyFailures: ["Ctrl+Alt+Z"] })
    expect(menu.some(item => item.label.includes("Ctrl+Alt+Z"))).toBe(true)
    expect(menu[menu.length - 1]?.id).toBe("quit")
  })

  it("contains two separators in the default layout", () => {
    const separators = buildTrayMenu(base).filter(item => item.type === "separator")
    expect(separators).toHaveLength(2)
  })

  it("offers the three memory actions", () => {
    const menu = buildTrayMenu(base)
    expect(menu.find(item => item.id === "new-chat")?.label).toBe("新对话")
    expect(menu.find(item => item.id === "show-memory")?.label).toBe("查看记忆")
    expect(menu.find(item => item.id === "clear-memory")?.label).toBe("清空记忆")
  })

  it("puts the memory actions after settings and before the second separator", () => {
    const ids: string[] = buildTrayMenu(base).map(item => item.id)
    const settings = ids.indexOf("settings")
    const secondSeparator = ids.indexOf("separator-2")
    for (const id of ["new-chat", "show-memory", "clear-memory"]) {
      expect(ids.indexOf(id)).toBeGreaterThan(settings)
      expect(ids.indexOf(id)).toBeLessThan(secondSeparator)
    }
  })

  it("keeps exactly two separators with the memory actions present", () => {
    const separators = buildTrayMenu(base).filter(item => item.type === "separator")
    expect(separators).toHaveLength(2)
    expect(buildTrayMenu(base).at(-1)?.id).toBe("quit")
  })
})

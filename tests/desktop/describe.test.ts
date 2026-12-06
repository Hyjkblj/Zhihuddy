import { describe, expect, it } from "vitest"
import { appLabel, controlLabel, describeActivity } from "../../src/desktop/observer/describe.js"

const fg = (process: string, title = "") => ({ hwnd: "1", pid: 1, process, title })

describe("appLabel", () => {
  it("maps a known process to its display name", () => {
    expect(appLabel("chrome.exe")).toBe("Chrome")
    expect(appLabel("Code.exe")).toBe("VS Code")
  })

  it("only strips the extension for an unknown process", () => {
    expect(appLabel("myapp.exe")).toBe("myapp")
  })

  it("never returns an empty label", () => {
    expect(appLabel("  ")).toBe("某个程序")
  })
})

describe("controlLabel", () => {
  it("translates the common control types", () => {
    expect(controlLabel("Edit")).toBe("输入框")
    expect(controlLabel("Document")).toBe("文档")
  })

  it("passes an unknown type through", () => {
    expect(controlLabel("Foo")).toBe("Foo")
  })
})

describe("describeActivity", () => {
  it("says it cannot see anything when there is no foreground window", () => {
    expect(describeActivity(null, null)).toContain("看不到")
  })

  it("recognises itself", () => {
    expect(describeActivity(fg("ZhiHuddy.exe", "ZhiHuddy"), null)).toContain("照镜子")
  })

  it("names the app and the window title", () => {
    expect(describeActivity(fg("chrome.exe", "知乎 - 发现"), null))
      .toBe("你在用 Chrome，窗口是「知乎 - 发现」。")
  })

  it("adds the focused control with its name", () => {
    expect(describeActivity(fg("Code.exe", "pet.ts"), { controlType: "Edit", name: "搜索" }))
      .toBe("你在用 VS Code，窗口是「pet.ts」。光标停在输入框「搜索」。")
  })

  it("omits the title when it duplicates the app name", () => {
    expect(describeActivity(fg("notepad.exe", "记事本"), null)).toBe("你在用 记事本。")
  })

  it("never leaks the executable suffix", () => {
    expect(describeActivity(fg("myapp.exe", "标题"), null)).not.toContain(".exe")
  })

  it("clips an over-long control name", () => {
    const long = "x".repeat(40)
    const text = describeActivity(fg("chrome.exe"), { controlType: "Edit", name: long })
    expect(text).toContain("…")
    expect(text.length).toBeLessThan(80)
  })
})

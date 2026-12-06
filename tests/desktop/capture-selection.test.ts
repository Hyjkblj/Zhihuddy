import { describe, expect, it, vi } from "vitest"
import { captureSelection } from "../../src/desktop/selection.js"

const noWait = async () => {}

describe("captureSelection", () => {
  it("returns the text the copy put on the clipboard", async () => {
    let clipboard = ""
    const text = await captureSelection({
      read: () => clipboard,
      copy: () => { clipboard = "  选中的一段文字  "; return true },
      wait: noWait,
    })
    expect(text).toBe("选中的一段文字")
  })

  it("falls back to what was already copied when the copy is unavailable", async () => {
    const text = await captureSelection({
      read: () => "旧内容",
      copy: () => false,
      wait: noWait,
    })
    expect(text).toBe("旧内容")
  })

  it("returns null when nothing was selected or copied", async () => {
    const text = await captureSelection({ read: () => "", copy: () => true, wait: noWait })
    expect(text).toBeNull()
  })

  it("waits for the target app before reading", async () => {
    const order: string[] = []
    await captureSelection({
      read: () => { order.push("read"); return "x" },
      copy: () => { order.push("copy"); return true },
      wait: async ms => { order.push(`wait:${ms}`) },
    })
    expect(order).toEqual(["read", "copy", "wait:90", "read"])
  })

  it("accepts a reader that resolves asynchronously", async () => {
    const text = await captureSelection({
      read: async () => "异步剪贴板",
      copy: () => true,
      wait: noWait,
    })
    expect(text).toBe("异步剪贴板")
  })

  it("survives a throwing clipboard reader", async () => {
    const text = await captureSelection({
      read: () => { throw new Error("clipboard busy") },
      copy: () => true,
      wait: noWait,
    })
    expect(text).toBeNull()
  })
})

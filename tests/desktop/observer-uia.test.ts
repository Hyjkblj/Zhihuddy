import { describe, expect, it } from "vitest"
import { parseBridgeOutput } from "../../src/desktop/observer/uia/tree.js"

describe("parseBridgeOutput", () => {
  it("parses a focused element", () => {
    const stdout = JSON.stringify({
      ok: true, controlType: "Edit", name: "Search", automationId: "input", value: "hello",
    })
    expect(parseBridgeOutput(stdout)).toEqual({
      controlType: "Edit", name: "Search", automationId: "input", value: "hello",
    })
  })

  it("drops empty optional fields", () => {
    const stdout = JSON.stringify({ ok: true, controlType: "Pane", name: "", value: "", automationId: "" })
    expect(parseBridgeOutput(stdout)).toEqual({ controlType: "Pane" })
  })

  it("returns null when the bridge reports a failure", () => {
    expect(parseBridgeOutput(JSON.stringify({ ok: false, error: "no focus" }))).toBeNull()
  })

  it("returns null for output that is not JSON", () => {
    expect(parseBridgeOutput("not json at all")).toBeNull()
    expect(parseBridgeOutput("")).toBeNull()
  })

  it("returns null when the control type is missing", () => {
    expect(parseBridgeOutput(JSON.stringify({ ok: true, name: "x" }))).toBeNull()
  })

  it("uses the last non-empty line, ignoring stray warnings", () => {
    const stdout = "WARNING: something\n" + JSON.stringify({ ok: true, controlType: "Document" })
    expect(parseBridgeOutput(stdout)).toEqual({ controlType: "Document" })
  })
})

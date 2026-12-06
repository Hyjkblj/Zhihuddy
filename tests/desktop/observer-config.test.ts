import { describe, expect, it } from "vitest"
import { DEFAULT_EXCLUDED_PROCESSES, parseObserverConfig } from "../../src/desktop/observer/config.js"

describe("parseObserverConfig", () => {
  it("returns null when disabled", () => {
    expect(parseObserverConfig({ enabled: false })).toBeNull()
  })

  it("returns null when enabled is absent", () => {
    expect(parseObserverConfig({})).toBeNull()
  })

  it("returns null for non-object input", () => {
    expect(parseObserverConfig(null)).toBeNull()
    expect(parseObserverConfig(undefined)).toBeNull()
    expect(parseObserverConfig("yes")).toBeNull()
    expect(parseObserverConfig(42)).toBeNull()
  })

  it("defaults to the normal temperament", () => {
    const settings = parseObserverConfig({ enabled: true })
    expect(settings).not.toBeNull()
    expect(settings?.temperament).toBe("normal")
    expect(settings?.intervalMs).toBe(180_000)
  })

  it("falls back to normal for an unknown temperament", () => {
    expect(parseObserverConfig({ enabled: true, temperament: "bogus" })?.temperament).toBe("normal")
  })

  it("uses the temperament interval", () => {
    expect(parseObserverConfig({ enabled: true, temperament: "clingy" })?.intervalMs).toBe(30_000)
    expect(parseObserverConfig({ enabled: true, temperament: "reserved" })?.intervalMs).toBe(600_000)
    expect(parseObserverConfig({ enabled: true, temperament: "aloof" })?.intervalMs).toBe(0)
  })

  it("lets an explicit interval override the temperament", () => {
    expect(parseObserverConfig({ enabled: true, temperament: "normal", intervalMs: 45_000 })?.intervalMs).toBe(45_000)
  })

  it("ignores a non-positive interval override", () => {
    expect(parseObserverConfig({ enabled: true, intervalMs: 0 })?.intervalMs).toBe(180_000)
    expect(parseObserverConfig({ enabled: true, intervalMs: -5 })?.intervalMs).toBe(180_000)
  })

  it("uses the built-in exclusion list by default", () => {
    const settings = parseObserverConfig({ enabled: true })
    expect(settings?.excludedProcesses).toEqual(DEFAULT_EXCLUDED_PROCESSES)
    expect(DEFAULT_EXCLUDED_PROCESSES.length).toBeGreaterThan(0)
  })

  it("accepts a custom exclusion list", () => {
    expect(parseObserverConfig({ enabled: true, excludedProcesses: ["Foo"] })?.excludedProcesses).toEqual(["Foo"])
  })

  it("drops non-string entries from a custom exclusion list", () => {
    expect(parseObserverConfig({ enabled: true, excludedProcesses: ["Foo", 3, null] })?.excludedProcesses).toEqual(["Foo"])
  })

  it("always reports a 60 second capture gap", () => {
    expect(parseObserverConfig({ enabled: true })?.minCaptureGapMs).toBe(60_000)
  })
})

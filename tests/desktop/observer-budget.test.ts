import { describe, expect, it } from "vitest"
import { canVisit } from "../../src/desktop/observer/budget.js"

const opts = { maxNodes: 100, deadlineMs: 500, maxDepth: 8 }

describe("canVisit", () => {
  it("allows a visit well inside every limit", () => {
    expect(canVisit({ nodes: 10, startedAt: 0 }, 2, opts, 100)).toEqual({ ok: true })
  })

  it("rejects at the node limit", () => {
    expect(canVisit({ nodes: 100, startedAt: 0 }, 0, opts, 100)).toEqual({ ok: false, reason: "nodes" })
  })

  it("rejects past the node limit", () => {
    expect(canVisit({ nodes: 250, startedAt: 0 }, 0, opts, 100)).toEqual({ ok: false, reason: "nodes" })
  })

  it("rejects at the deadline", () => {
    expect(canVisit({ nodes: 10, startedAt: 0 }, 0, opts, 500)).toEqual({ ok: false, reason: "deadline" })
  })

  it("rejects past the deadline", () => {
    expect(canVisit({ nodes: 10, startedAt: 0 }, 0, opts, 900)).toEqual({ ok: false, reason: "deadline" })
  })

  it("rejects at the depth limit", () => {
    expect(canVisit({ nodes: 10, startedAt: 0 }, 8, opts, 100)).toEqual({ ok: false, reason: "depth" })
  })

  it("reports the node limit first when several are exceeded", () => {
    expect(canVisit({ nodes: 100, startedAt: 0 }, 8, opts, 900)).toEqual({ ok: false, reason: "nodes" })
  })

  it("reports the deadline before depth", () => {
    expect(canVisit({ nodes: 10, startedAt: 0 }, 8, opts, 900)).toEqual({ ok: false, reason: "deadline" })
  })
})

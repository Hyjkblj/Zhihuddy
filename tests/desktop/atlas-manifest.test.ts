import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { ATLAS, ROWS } from "../../src/desktop/renderer/spritesheet.js"

interface Manifest {
  cell: number
  columns: number
  actions: Array<{ state: string; row: number; durations: number[]; poses: string[] }>
}

const manifest = JSON.parse(
  readFileSync(join(process.cwd(), "scripts", "pet-poses.json"), "utf8"),
) as Manifest

describe("pose manifest", () => {
  it("agrees with the atlas geometry", () => {
    expect(manifest.cell).toBe(ATLAS.cellWidth)
    expect(manifest.cell).toBe(ATLAS.cellHeight)
    expect(manifest.columns).toBe(ATLAS.columns)
    expect(manifest.actions).toHaveLength(ATLAS.rows)
  })

  it("agrees with every row of the runtime table", () => {
    for (const action of manifest.actions) {
      const row = ROWS[action.row]
      expect(row, action.state).toBeDefined()
      if (row === undefined) continue
      expect(row.state).toBe(action.state)
      expect(row.frames).toBe(Math.min(action.poses.length, ATLAS.columns))
      expect(row.durations).toEqual(action.durations)
    }
  })

  it("never asks for more frames than the atlas can hold", () => {
    for (const action of manifest.actions) {
      expect(action.poses.length).toBeLessThanOrEqual(ATLAS.columns)
      expect(action.durations).toHaveLength(action.poses.length)
    }
  })
})

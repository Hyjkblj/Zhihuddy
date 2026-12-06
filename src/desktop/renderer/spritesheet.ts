/**
 * Extended pet atlas. This deliberately drops the 8x9 Codex geometry: it trades
 * a fixed external contract for more actions and more frames per action.
 */

export const ATLAS = {
  width: 2304,
  height: 2688,
  columns: 12,
  rows: 14,
  cellWidth: 192,
  cellHeight: 192,
} as const

export type SpriteState =
  | "idle"
  | "walk-right"
  | "walk-left"
  | "wave"
  | "headpat"
  | "failed"
  | "waiting"
  | "working"
  | "thinking"
  | "sleeping"
  | "drinking"
  | "sparkle"
  | "dragged"
  | "talking"

export interface RowSpec {
  row: number
  state: SpriteState
  frames: number
  durations: readonly number[]
}

const repeat = (value: number, count: number): number[] => Array.from({ length: count }, () => value)

/** Row order is the atlas order; index equals the atlas row. */
export const ROWS: readonly RowSpec[] = [
  { row: 0, state: "idle", frames: 12, durations: [220, 140, 140, 140, 160, 220, 140, 140, 140, 140, 420, 160] },
  { row: 1, state: "walk-right", frames: 8, durations: [...repeat(110, 7), 180] },
  { row: 2, state: "walk-left", frames: 8, durations: [...repeat(110, 7), 180] },
  { row: 3, state: "wave", frames: 8, durations: [140, 120, 110, 110, 110, 140, 200, 180] },
  { row: 4, state: "headpat", frames: 8, durations: [130, 110, 100, 110, 140, 180, 240, 200] },
  { row: 5, state: "failed", frames: 8, durations: [160, 140, 140, 160, 200, 260, 300, 220] },
  { row: 6, state: "waiting", frames: 8, durations: [200, 180, 180, 200, 220, 260, 300, 220] },
  { row: 7, state: "working", frames: 8, durations: [120, 100, 100, 120, 100, 100, 120, 160] },
  { row: 8, state: "thinking", frames: 8, durations: [220, 200, 220, 260, 300, 260, 220, 200] },
  { row: 9, state: "sleeping", frames: 8, durations: [400, 400, 400, 400, 500, 500, 500, 600] },
  { row: 10, state: "drinking", frames: 8, durations: [180, 160, 160, 180, 200, 220, 240, 200] },
  { row: 11, state: "sparkle", frames: 8, durations: [120, 100, 100, 120, 120, 140, 180, 160] },
  { row: 12, state: "dragged", frames: 4, durations: [160, 160, 160, 200] },
  { row: 13, state: "talking", frames: 8, durations: [140, 120, 120, 140, 140, 160, 200, 180] },
]

export function rowFor(state: SpriteState): RowSpec {
  const spec = ROWS.find(entry => entry.state === state)
  if (spec === undefined) throw new Error(`unknown sprite state: ${state}`)
  return spec
}

export function frameOffset(row: number, column: number): { x: number; y: number } {
  return { x: column * ATLAS.cellWidth, y: row * ATLAS.cellHeight }
}

export function backgroundPosition(row: number, column: number): string {
  const { x, y } = frameOffset(row, column)
  return `-${x}px -${y}px`
}

export type UiMode = "idle" | "thinking" | "tool" | "speaking" | "error"

/** Maps a UI mode onto its atlas row. */
export function stateForMode(mode: UiMode): SpriteState {
  switch (mode) {
    case "idle": return "idle"
    case "thinking": return "thinking"
    case "tool": return "working"
    case "speaking": return "talking"
    case "error": return "failed"
  }
}

export function loopDuration(state: SpriteState): number {
  return rowFor(state).durations.reduce((sum, ms) => sum + ms, 0)
}

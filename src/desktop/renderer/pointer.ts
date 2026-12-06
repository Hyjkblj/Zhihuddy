export interface PointerSample {
  startX: number
  startY: number
  x: number
  y: number
  startedAt: number
  now: number
}

/** Movement under this many pixels still counts as a click, not a drag. */
export const CLICK_SLOP_PX = 5
/** Travel needed before the walk cycle engages; smaller than the click slop so a
 * deliberate drag always animates, while hand tremor does not flip the row. */
export const WALK_SLOP_PX = 2
/** A press held longer than this is a drag even if it barely moved. */
export const CLICK_MAX_MS = 400

export function isClick(sample: PointerSample): boolean {
  const dx = Math.abs(sample.x - sample.startX)
  const dy = Math.abs(sample.y - sample.startY)
  return dx <= CLICK_SLOP_PX && dy <= CLICK_SLOP_PX && sample.now - sample.startedAt <= CLICK_MAX_MS
}

/** Which walk cycle a horizontal drag should play, or null for no movement. */
export function directionFor(dx: number): "walk-left" | "walk-right" | null {
  if (dx > WALK_SLOP_PX) return "walk-right"
  if (dx < -WALK_SLOP_PX) return "walk-left"
  return null
}

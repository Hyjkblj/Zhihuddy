/**
 * Where the pet sits on screen, in words a model can use.
 *
 * Pure geometry only: no electron, no window state. The caller measures the
 * window and the foreground window and hands the rectangles in, so every case
 * here is a unit test.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface PlacementDisplay {
  bounds: Rect
  workArea: Rect
  isPrimary: boolean
  hasTaskbarBelow: boolean
}

/**
 * Only the rectangle is used. The window title is deliberately not read: a title
 * is attacker-controllable text, and feeding it into the system prompt on every
 * message would both leak what the user has open and open a prompt-injection path.
 */
export interface PlacementForeground {
  rect: Rect | null
}

export interface PlacementInput {
  sprite: Rect
  display: PlacementDisplay
  foreground: PlacementForeground | null
}

/** Mirrors `#pet` in pet.css: 192x192, left:50%, bottom:84px in a 320x420 page. */
const SPRITE_SIZE = 192
const SPRITE_BOTTOM = 84
/** The page width the renderer is designed against, matching window.ts. */
const BASE_WIDTH = 320

/** Closer than this to a work-area edge, the pet is against it. */
const TOUCHING_PX = 40
/** Up to here it is still near the edge; further away is not worth a word. */
const NEAR_PX = 160
const COLUMNS = ['左', '中', '右'] as const
const ROWS = ['上', '中', '下'] as const

/** The sprite's rectangle in screen coordinates for a window scaled by `scale`. */
export function spriteRect(windowBounds: Rect, scale: number): Rect {
  const size = SPRITE_SIZE * scale
  return {
    x: windowBounds.x + (windowBounds.width - size) / 2,
    y: windowBounds.y + windowBounds.height - (SPRITE_BOTTOM + SPRITE_SIZE) * scale,
    width: size,
    height: size,
  }
}

/**
 * One or two sentences about the pet's position. Returns '' when the geometry
 * is unusable, so a failed screen read costs the pet nothing.
 */
export function describePlacement(input: PlacementInput): string {
  const { sprite, display, foreground } = input
  if (!isRect(sprite) || !isRect(display.bounds) || !isRect(display.workArea)) return ''

  const parts = [`你在${display.isPrimary ? '主' : '副'}显示器上，位于${position(sprite, display.workArea)}`]
  const edges = edgeWords(sprite, display.workArea)
  if (edges.length > 0) parts.push(edges.join('、'))
  if (display.hasTaskbarBelow) parts.push('下方是任务栏')

  let text = `${parts.join('，')}。`
  if (foreground !== null && isRect(foreground.rect)) {
    text += `当前活动窗口${relation(sprite, foreground.rect)}。`
  }
  return text
}

/** "左上角" .. "右下角", or "正中" when the pet sits in the middle of both axes. */
function position(sprite: Rect, area: Rect): string {
  const column = third(center(sprite).x, area.x, area.width)
  const row = third(center(sprite).y, area.y, area.height)
  if (column === 1 && row === 1) return '正中'
  return `${COLUMNS[column]}${ROWS[row]}角`
}

/** 0, 1 or 2 for the first, middle or last third of an axis. */
function third(offset: number, start: number, size: number): 0 | 1 | 2 {
  if (size <= 0) return 1
  const ratio = (offset - start) / size
  if (ratio < 1 / 3) return 0
  if (ratio < 2 / 3) return 1
  return 2
}

/** Only the edges the pet is touching or close to are worth mentioning. */
function edgeWords(sprite: Rect, area: Rect): string[] {
  const distances: [string, number][] = [
    ['左', sprite.x - area.x],
    ['右', area.x + area.width - (sprite.x + sprite.width)],
    ['上', sprite.y - area.y],
    ['下', area.y + area.height - (sprite.y + sprite.height)],
  ]
  const words: string[] = []
  for (const [name, distance] of distances) {
    if (distance < TOUCHING_PX) words.push(`贴${name}边缘`)
    else if (distance <= NEAR_PX) words.push(`靠近${name}边缘`)
  }
  return words
}

/** Where the other window sits relative to the pet. The pet is always on top, so nothing is ever "covered". */
function relation(sprite: Rect, other: Rect): string {
  if (overlaps(sprite, other)) return '和它有重叠'
  const dx = center(sprite).x - center(other).x
  const dy = center(sprite).y - center(other).y
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? '在你左侧' : '在你右侧'
  return dy > 0 ? '在你上方' : '在你下方'
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width
    && a.y < b.y + b.height && b.y < a.y + a.height
}

function center(rect: Rect): { x: number; y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
}

function isRect(rect: Rect | null): rect is Rect {
  return rect !== null && typeof rect === 'object'
    && Number.isFinite(rect.x) && Number.isFinite(rect.y)
    && Number.isFinite(rect.width) && Number.isFinite(rect.height)
}

/**
 * Where to put the window so the pet is back where it was left, or null when the
 * saved corner no longer puts the sprite on any screen.
 *
 * The saved corner can be on a display while the sprite is not: the sprite sits
 * up and to the right of the corner, so a corner near a right or top edge leaves
 * the pet off-screen with nothing to grab. Validating the sprite is what keeps a
 * restart from losing the pet.
 */
export function resolveRestore(input: {
  saved: { x: number; bottomY: number } | undefined
  displays: readonly Rect[]
  windowHeight: number
  scale: number
}): { x: number; y: number } | null {
  const { saved, displays, windowHeight, scale } = input
  if (saved === undefined) return null

  const sprite = spriteRect(
    { x: saved.x, y: saved.bottomY - windowHeight, width: BASE_WIDTH * scale, height: windowHeight },
    scale,
  )
  const middle = center(sprite)
  const onScreen = displays.some(display =>
    middle.x >= display.x && middle.x < display.x + display.width
    && middle.y >= display.y && middle.y < display.y + display.height)
  return onScreen ? { x: saved.x, y: saved.bottomY - windowHeight } : null
}

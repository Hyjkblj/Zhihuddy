import { ATLAS, backgroundPosition, rowFor, type SpriteState } from "./spritesheet.js"

/** Drives one cell at a time from the atlas, following the per-row durations. */
export class SpritePlayer {
  private timer: number | null = null
  private state: SpriteState = "idle"
  private frame = 0

  constructor(private readonly element: HTMLElement) {
    element.style.backgroundImage = "url(assets/spritesheet.webp)"
    element.style.backgroundSize = `${ATLAS.width}px ${ATLAS.height}px`
    element.style.width = `${ATLAS.cellWidth}px`
    element.style.height = `${ATLAS.cellHeight}px`
    this.play("idle")
  }

  /** Switches rows. Repeating the current state is a no-op. */
  play(state: SpriteState): void {
    if (state === this.state && this.timer !== null) return
    this.stop()
    this.state = state
    this.frame = 0
    this.draw()
    this.schedule(rowFor(state).durations[0] ?? 150)
  }

  destroy(): void {
    this.stop()
  }

  private schedule(ms: number): void {
    this.timer = window.setTimeout(() => {
      const spec = rowFor(this.state)
      this.frame = (this.frame + 1) % spec.frames
      this.draw()
      this.schedule(spec.durations[this.frame] ?? 150)
    }, ms)
  }

  private draw(): void {
    const spec = rowFor(this.state)
    this.element.style.backgroundPosition = backgroundPosition(spec.row, this.frame)
  }

  private stop(): void {
    if (this.timer !== null) window.clearTimeout(this.timer)
    this.timer = null
  }
}

/**
 * Resolves true when the atlas actually loads. The pet falls back to its emoji
 * face until real art is dropped in, so the app is never blocked on assets.
 */
export function probeSpritesheet(): Promise<boolean> {
  return new Promise(resolve => {
    const image = new Image()
    image.onload = () => { resolve(image.naturalWidth > 0) }
    image.onerror = () => { resolve(false) }
    image.src = "assets/spritesheet.webp"
  })
}

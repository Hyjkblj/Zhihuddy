import { BrowserWindow, screen } from 'electron'

/** The layout the renderer is designed against, in CSS pixels. */
export const BASE_WIDTH = 320
export const BASE_HEIGHT = 420

/**
 * Where the pet first appears: a fixed distance in from the left edge of the
 * work area, and a little above the bottom so its feet clear the taskbar.
 */
export const START_INSET_X = 120
export const START_INSET_Y = 90

/**
 * Scales the pet without reflowing it: the page is zoomed and the window is
 * resized by the same factor, so every element keeps its proportion. The
 * bottom-left corner stays put, and the result is kept inside the work area.
 */
export function applyScale(window: BrowserWindow, scale: number): void {
  if (window.isDestroyed()) return
  const width = Math.round(BASE_WIDTH * scale)
  const height = Math.round(BASE_HEIGHT * scale)
  const position = window.getPosition()
  const size = window.getSize()
  const oldHeight = size[1] ?? BASE_HEIGHT

  // The left edge is preserved so the pet stays where it was placed; only the
  // bottom-left anchor is honoured vertically, because the window grows upward.
  let x = position[0] ?? 0
  let y = (position[1] ?? 0) + (oldHeight - height)
  const area = screen.getDisplayMatching({ x, y, width, height }).workArea
  x = Math.min(Math.max(x, area.x), area.x + area.width - width)
  y = Math.min(Math.max(y, area.y), area.y + area.height - height)

  window.webContents.setZoomFactor(scale)
  window.setBounds({ x, y, width, height })
}

/**
 * The pet window: transparent, frameless, always on top, absent from the
 * taskbar. It starts on the left side of the work area rather than wherever the
 * system would drop it.
 */
export function createPetWindow(options: PetWindowOptions): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea
  const window = new BrowserWindow({
    width: BASE_WIDTH,
    height: BASE_HEIGHT,
    x: area.x + START_INSET_X,
    y: area.y + area.height - BASE_HEIGHT - START_INSET_Y,
    transparent: true,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    // A transparent frameless window has no white flash to hide, so it is shown
    // immediately. Waiting for ready-to-show leaves it invisible on some setups.
    show: true,
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })
  window.show()
  void window.loadFile(options.rendererPath)
  return window
}

export interface PetWindowOptions {
  preloadPath: string
  rendererPath: string
}

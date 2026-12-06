import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'

/** The walkthrough gets its own window so the pet window never has to change size. */
export interface GuideWindowOptions {
  preloadPath: string
  rendererPath: string
}

export const GUIDE_WIDTH = 760
export const GUIDE_HEIGHT = 470

/**
 * A plain opaque window centred on the work area. It carries no pet, so it is
 * free to be large, and the pet window keeps its compact size underneath.
 */
export function createGuideWindow(options: GuideWindowOptions): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea
  const window = new BrowserWindow({
    width: GUIDE_WIDTH,
    height: GUIDE_HEIGHT,
    x: Math.round(area.x + (area.width - GUIDE_WIDTH) / 2),
    y: Math.round(area.y + (area.height - GUIDE_HEIGHT) / 2),
    frame: false,
    transparent: true,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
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

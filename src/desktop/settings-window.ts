import { BrowserWindow, screen } from 'electron'

/**
 * Settings live in their own window so the card can be dragged anywhere without
 * moving the pet, and the pet window keeps its compact size.
 */
export interface SettingsWindowOptions {
  preloadPath: string
  rendererPath: string
}

export const SETTINGS_WIDTH = 560
export const SETTINGS_HEIGHT = 470

/** Opens beside the pet rather than on top of it, and is free to be dragged. */
export function createSettingsWindow(options: SettingsWindowOptions): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea
  const window = new BrowserWindow({
    width: SETTINGS_WIDTH,
    height: SETTINGS_HEIGHT,
    x: Math.round(area.x + (area.width - SETTINGS_WIDTH) / 2),
    y: Math.round(area.y + (area.height - SETTINGS_HEIGHT) / 2),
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

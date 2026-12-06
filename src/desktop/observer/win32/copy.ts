import { loadWin32 } from './ffi.js'

/**
 * Copies the current selection by sending Ctrl+C to the focused window.
 * Returns false off Windows, where there is no selection to copy this way.
 */
export function copySelectionKeystroke(): boolean {
  const api = loadWin32()
  if (api === null) return false
  try {
    api.sendCopyKeystroke()
    return true
  } catch {
    return false
  }
}

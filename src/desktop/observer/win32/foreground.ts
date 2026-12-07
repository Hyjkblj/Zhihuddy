import { loadWin32 } from "./ffi.js"
import type { ForegroundInfo } from "../model.js"

/**
 * How many windows to walk past before giving up. The pet, its settings and
 * guide windows can all sit above the app the user actually cares about.
 */
const MAX_SKIP = 12

/** The pet's own windows: observing them would only ever describe the pet. */
function isOwnProcess(processName: string): boolean {
  return /^zhihuddy(\.exe)?$/i.test(processName.trim())
}

function describe(api: NonNullable<ReturnType<typeof loadWin32>>, hwnd: unknown): ForegroundInfo | null {
  try {
    const title = api.getWindowText(hwnd)
    const pid = api.getWindowThreadProcessId(hwnd)
    const processName = api.getProcessName(pid)
    const info: ForegroundInfo = {
      hwnd: String(hwnd),
      title,
      pid,
      process: processName === "" ? "unknown" : processName,
    }
    // Read in the same call: the stored hwnd is a string and cannot be fed back to koffi.
    const rect = api.getWindowRect(hwnd)
    if (rect !== null) {
      info.rect = { x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }
    }
    return info
  } catch {
    return null
  }
}

/**
 * Reads the window the user is actually working in. Never throws: a failed
 * read is simply no data.
 *
 * Clicking the pet makes the pet the foreground window, so the stack is walked
 * downwards past the pet's own windows. Without this, pressing "observe" would
 * always report that the pet is looking at itself.
 */
export function getForeground(): ForegroundInfo | null {
  const api = loadWin32()
  if (api === null) return null
  try {
    let hwnd: unknown = api.getForegroundWindow()
    if (!hwnd) return null

    for (let step = 0; step < MAX_SKIP; step += 1) {
      const info = describe(api, hwnd)
      if (info === null) return null
      const usable = info.title.trim() !== "" && api.isWindowVisible(hwnd)
      if (usable && !isOwnProcess(info.process)) return info

      const below: unknown = api.getWindowBelow(hwnd)
      if (!below) return usable ? info : null
      hwnd = below
    }
    return null
  } catch {
    return null
  }
}

import { loadWin32 } from "./ffi.js"
import type { ForegroundInfo } from "../model.js"

/** Reads the foreground window. Never throws: a failed read is simply no data. */
export function getForeground(): ForegroundInfo | null {
  const api = loadWin32()
  if (api === null) return null
  try {
    const hwnd = api.getForegroundWindow()
    if (!hwnd) return null
    const title = api.getWindowText(hwnd)
    const pid = api.getWindowThreadProcessId(hwnd)
    const processName = api.getProcessName(pid)
    const info: ForegroundInfo = { hwnd: String(hwnd), title, pid, process: processName === "" ? "unknown" : processName }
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

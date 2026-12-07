import koffi from "koffi"

type NativeFn = (...args: any[]) => any
interface NativeLibrary { func(signature: string): NativeFn }

/** PROCESS_QUERY_LIMITED_INFORMATION — enough to read an image name, nothing more. */
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

/** VK_CONTROL and VK_C from winuser.h. */
const VK_CONTROL = 0x11
const VK_C = 0x43
const KEYEVENTF_KEYUP = 0x0002

export interface Win32Api {
  /** Presses and releases Ctrl+C in whatever window has focus. */
  sendCopyKeystroke(): void
  getForegroundWindow(): unknown
  getWindowText(hwnd: unknown): string
  getWindowThreadProcessId(hwnd: unknown): number
  /** Executable base name for a pid, or an empty string when it cannot be read. */
  getProcessName(pid: number): string
  /** Outer rectangle of a window in physical pixels, or null when it cannot be read. */
  getWindowRect(hwnd: unknown): { left: number; top: number; right: number; bottom: number } | null
  /** The window below the given one in z-order, or null at the bottom of the stack. */
  getWindowBelow(hwnd: unknown): unknown
  /** False for a window that is minimised or hidden. */
  isWindowVisible(hwnd: unknown): boolean
}

let api: Win32Api | null = null
let loaded = false

/**
 * Loads user32 and kernel32 once. Returns null off Windows so callers can stay
 * platform-agnostic without a guard at every call site.
 */
export function loadWin32(): Win32Api | null {
  if (process.platform !== "win32") return null
  if (loaded) return api
  loaded = true

  const user32 = koffi.load("user32.dll") as NativeLibrary
  const kernel32 = koffi.load("kernel32.dll") as NativeLibrary

  const GetForegroundWindow = user32.func("void *GetForegroundWindow()")
  const GetWindowTextW = user32.func("int GetWindowTextW(void *hWnd, void *lpString, int nMaxCount)")
  const GetWindowThreadProcessId = user32.func("uint32 GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)")
  const OpenProcess = kernel32.func("void *OpenProcess(uint32 dwDesiredAccess, int bInheritHandle, uint32 dwProcessId)")
  const QueryFullProcessImageNameW = kernel32.func("int QueryFullProcessImageNameW(void *hProcess, uint32 dwFlags, void *lpExeName, _Inout_ uint32_t *lpdwSize)")
  const CloseHandle = kernel32.func("int CloseHandle(void *hObject)")
  const keybd_event = user32.func("void keybd_event(uint8 bVk, uint8 bScan, uint32 dwFlags, void *dwExtraInfo)")
  const RECT = koffi.struct("RECT", { left: "long", top: "long", right: "long", bottom: "long" })
  const GetWindowRect = user32.func("int GetWindowRect(void *hWnd, _Out_ RECT *lpRect)")
  const GetWindow = user32.func("void *GetWindow(void *hWnd, uint32 uCmd)")
  const IsWindowVisible = user32.func("int IsWindowVisible(void *hWnd)")

  api = {
    // The hotkey path needs the selection on the clipboard, and asking the user
    // to press Ctrl+C themselves defeats the point of a one-key gesture.
    sendCopyKeystroke(): void {
      keybd_event(VK_CONTROL, 0, 0, null)
      keybd_event(VK_C, 0, 0, null)
      keybd_event(VK_C, 0, KEYEVENTF_KEYUP, null)
      keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, null)
    },

    getForegroundWindow: () => GetForegroundWindow(),

    // GW_HWNDNEXT walks down the z-order, which is how the window behind the
    // pet is found without enumerating every window on the desktop.
    getWindowBelow: (hwnd: unknown) => GetWindow(hwnd, 2) ?? null,

    isWindowVisible: (hwnd: unknown) => (IsWindowVisible(hwnd) as number) !== 0,

    getWindowText(hwnd: unknown): string {
      const buffer = Buffer.alloc(1024)
      const written = GetWindowTextW(hwnd, buffer, 512) as number
      if (written <= 0) return ""
      return buffer.toString("utf16le", 0, written * 2)
    },

    getWindowThreadProcessId(hwnd: unknown): number {
      const pid = [0]
      GetWindowThreadProcessId(hwnd, pid)
      return pid[0] ?? 0
    },

    getWindowRect(hwnd: unknown) {
      try {
        const rect = { left: 0, top: 0, right: 0, bottom: 0 }
        const ok = GetWindowRect(hwnd, rect) as number
        if (ok === 0) return null
        return rect
      } catch {
        return null
      }
    },

    getProcessName(pid: number): string {
      if (pid <= 0) return ""
      const handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
      if (!handle) return ""
      try {
        const buffer = Buffer.alloc(2048)
        const size = [1024]
        const ok = QueryFullProcessImageNameW(handle, 0, buffer, size) as number
        if (ok === 0) return ""
        const length = size[0] ?? 0
        if (length === 0) return ""
        const full = buffer.toString("utf16le", 0, length * 2)
        const parts = full.split(/[\\/]/)
        return parts[parts.length - 1] ?? ""
      } finally {
        CloseHandle(handle)
      }
    },
  }
  return api
}

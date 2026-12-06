/** Longest selection the card will accept; anything longer is cut. */
export const MAX_SELECTION_LENGTH = 2000

/**
 * Reads the current selection through an injected clipboard reader. A failed or
 * empty read is null rather than an error: pressing the hotkey with nothing
 * selected is a normal thing to do.
 */
export interface CaptureDeps {
  /** Reads the clipboard. Electron types this as a promise, older builds return a string. */
  read: () => string | Promise<string>
  /** Sends Ctrl+C to the focused window. Returns false when unavailable. */
  copy: () => boolean
  wait: (ms: number) => Promise<void>
  /** Time for the target app to fill the clipboard. Defaults to 90ms. */
  settleMs?: number
}

async function safeRead(read: () => string | Promise<string>): Promise<string | null> {
  try {
    return await read()
  } catch {
    return null
  }
}

/**
 * Turns "the user has text selected" into "we have that text". Selecting text
 * does not put it on the clipboard, so the gesture copies it first and then
 * reads; a copy that never lands falls back to whatever was already there.
 */
export async function captureSelection(deps: CaptureDeps): Promise<string | null> {
  const before = await safeRead(deps.read)
  if (deps.copy()) await deps.wait(deps.settleMs ?? 90)
  const after = await safeRead(deps.read)
  return readSelection(() => after ?? before ?? '')
}

export function readSelection(read: () => string): string | null {
  let raw: string
  try {
    raw = read()
  } catch {
    return null
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  return trimmed.length > MAX_SELECTION_LENGTH ? trimmed.slice(0, MAX_SELECTION_LENGTH) : trimmed
}

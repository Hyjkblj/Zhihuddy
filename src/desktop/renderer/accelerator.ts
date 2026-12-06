/** Keys Electron names differently from the DOM. */
const NAMED_KEYS: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Enter: 'Return',
  Tab: 'Tab',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
}

export interface ModifierState {
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export interface KeyInput extends ModifierState {
  key: string
}

/** Modifier names in the order Electron expects them. */
export function modifierNames(input: ModifierState): string[] {
  const parts: string[] = []
  if (input.ctrl) parts.push('Ctrl')
  if (input.alt) parts.push('Alt')
  if (input.shift) parts.push('Shift')
  if (input.meta) parts.push('Super')
  return parts
}

function normalizeKey(raw: string): string | null {
  if (raw.length === 1) {
    const upper = raw.toUpperCase()
    if (/^[A-Z0-9]$/.test(upper)) return upper
    return NAMED_KEYS[raw] ?? null
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(raw)) return raw
  return NAMED_KEYS[raw] ?? null
}

/**
 * Turns a keydown into an Electron accelerator. Returns null when the press
 * cannot be a global shortcut: a bare key, or only modifiers so far.
 */
export function toAccelerator(input: KeyInput): string | null {
  const key = normalizeKey(input.key)
  if (key === null) return null
  const modifiers = modifierNames(input)
  // A global shortcut without a modifier would swallow the key everywhere.
  if (modifiers.length === 0) return null
  return [...modifiers, key].join('+')
}

/** Reads the recorder state: a lone modifier press is still in progress. */
export function isModifierKey(key: string): boolean {
  return key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta'
}

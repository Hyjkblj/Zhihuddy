export type HotkeyAction = "search-selection" | "hot-selection" | "observe-now" | "toggle-pet" | "preview"

export interface HotkeySpec {
  accelerator: string
  action: HotkeyAction
  /** Tried in order when the primary accelerator is already taken. */
  fallbacks?: readonly string[]
}

/**
 * Ctrl+Alt+Q searches Zhihu for the selection, Ctrl+Alt+W relates it to the hot
 * list, Ctrl+Alt+E looks at the screen, Ctrl+Alt+Z hides the pet.
 */
export const DEFAULT_HOTKEYS: readonly HotkeySpec[] = [
  { accelerator: "Ctrl+Alt+Q", action: "search-selection", fallbacks: ["Ctrl+Shift+Q"] },
  { accelerator: "Ctrl+Alt+D", action: "hot-selection", fallbacks: ["Ctrl+Alt+W", "Ctrl+Shift+W"] },
  { accelerator: "Ctrl+Alt+E", action: "observe-now", fallbacks: ["Ctrl+Shift+E"] },
  { accelerator: "Ctrl+Alt+Z", action: "toggle-pet", fallbacks: ["Ctrl+Shift+Z"] },
  { accelerator: "Ctrl+Alt+P", action: "preview", fallbacks: ["Ctrl+Shift+P"] },
]

/**
 * Applies stored accelerators over the defaults. A blank or missing entry keeps
 * the default, so a partial config never leaves an action unbound.
 */
export function resolveHotkeys(overrides: Record<string, string> = {}): HotkeySpec[] {
  return DEFAULT_HOTKEYS.map(spec => {
    const value = overrides[spec.action]
    const custom = typeof value === "string" && value.trim() !== "" ? value.trim() : undefined
    // A user-chosen key is used alone: silently swapping in a different key than
    // the one typed would be worse than reporting it as taken.
    if (custom !== undefined) return { accelerator: custom, action: spec.action }
    return spec.fallbacks === undefined
      ? { accelerator: spec.accelerator, action: spec.action }
      : { accelerator: spec.accelerator, action: spec.action, fallbacks: spec.fallbacks }
  })
}

/** Labels for the settings page, kept next to the actions they describe. */
export const HOTKEY_LABELS: Record<HotkeyAction, string> = {
  "search-selection": "知乎检索选中内容",
  "hot-selection": "有梗（关联热榜）",
  "observe-now": "看我在干嘛",
  "toggle-pet": "显示/隐藏宠物",
  "preview": "预览动画",
}

export interface RegistrationFailure {
  accelerator: string
  action: HotkeyAction
}

export interface RegistrationReport {
  registered: HotkeyAction[]
  failed: RegistrationFailure[]
  /** The accelerator each action actually ended up on, for menus and hints. */
  bound: Partial<Record<HotkeyAction, string>>
}

export type HotkeyRegistrar = (accelerator: string, handler: () => void) => boolean

/**
 * Registers every default hotkey. One accelerator being taken must not stop the
 * others, and the failures are reported so the tray can show them instead of
 * letting the feature fail silently.
 */
export function registerHotkeys(
  register: HotkeyRegistrar,
  handlers: Record<HotkeyAction, () => void>,
  specs: readonly HotkeySpec[] = DEFAULT_HOTKEYS,
): RegistrationReport {
  const registered: HotkeyAction[] = []
  const failed: RegistrationFailure[] = []
  const bound: Partial<Record<HotkeyAction, string>> = {}

  for (const spec of specs) {
    const handler = handlers[spec.action]
    const candidates = [spec.accelerator, ...(spec.fallbacks ?? [])]
    const accepted = candidates.find(accelerator => register(accelerator, handler))
    if (accepted === undefined) {
      failed.push({ accelerator: spec.accelerator, action: spec.action })
      continue
    }
    registered.push(spec.action)
    bound[spec.action] = accepted
  }

  return { registered, failed, bound }
}

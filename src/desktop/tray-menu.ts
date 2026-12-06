export type TrayItemId =
  | "toggle-pet"
  | "search-selection"
  | "hot-selection"
  | "observe-now"
  | "toggle-observer"
  | "quota"
  | "preview"
  | "settings"
  | "config"
  | "guide"
  | "new-chat"
  | "show-memory"
  | "clear-memory"
  | "separator-1"
  | "separator-2"
  | "launch-at-login"
  | "restart"
  | "quit"

/**
 * A menu item in framework-neutral form. Electron\u0027s Menu.buildFromTemplate
 * needs a concrete object, so keeping this pure lets the ordering and labelling
 * be tested without a Tray.
 */
export interface TrayItem {
  id: TrayItemId
  label: string
  type: "normal" | "separator" | "checkbox"
  checked?: boolean
}

export interface TrayMenuInput {
  petVisible: boolean
  observerEnabled: boolean
  launchAtLogin: boolean
  /** Accelerators that could not be registered, shown as a hint. */
  hotkeyFailures: readonly string[]
  /** Short quota summary, e.g. "知乎额度：8 项可用". */
  quotaSummary: string
  /** Accelerators actually registered, so a fallback key is shown, not the default. */
  hotkeyHints?: Partial<Record<string, string>>
}

const HOTKEY_HINT = "Ctrl+Alt+Q"
const HOT_HINT = "Ctrl+Alt+D"
const OBSERVE_HINT = "Ctrl+Alt+E"

export function buildTrayMenu(input: TrayMenuInput): TrayItem[] {
  const hint = (action: string, fallback: string): string => input.hotkeyHints?.[action] ?? fallback
  const items: TrayItem[] = [
    { id: "toggle-pet", label: input.petVisible ? "隐藏宠物" : "显示宠物", type: "normal" },
    { id: "search-selection", label: `知乎检索选中内容（${hint("search-selection", HOTKEY_HINT)}）`, type: "normal" },
    { id: "hot-selection", label: `有梗·关联热榜（${hint("hot-selection", HOT_HINT)}）`, type: "normal" },
    { id: "observe-now", label: `看我在干嘛（${hint("observe-now", OBSERVE_HINT)}）`, type: "normal" },
    { id: "separator-1", label: "", type: "separator" },
    { id: "toggle-observer", label: "观察屏幕", type: "checkbox", checked: input.observerEnabled },
    { id: "preview", label: "预览动画（Ctrl+Alt+P）", type: "normal" },
    { id: "settings", label: "设置", type: "normal" },
    { id: "config", label: "打开配置文件", type: "normal" },
    { id: "guide", label: "使用指引", type: "normal" },
    { id: "new-chat", label: "新对话", type: "normal" },
    { id: "show-memory", label: "查看记忆", type: "normal" },
    { id: "clear-memory", label: "清空记忆", type: "normal" },
    { id: "quota", label: input.quotaSummary, type: "normal" },
    { id: "separator-2", label: "", type: "separator" },
    { id: "launch-at-login", label: "开机自启", type: "checkbox", checked: input.launchAtLogin },
  ]

  for (const accelerator of input.hotkeyFailures) {
    items.push({ id: "observe-now", label: `热键被占用：${accelerator}`, type: "normal" })
  }

  items.push({ id: "restart", label: "重启", type: "normal" })
  items.push({ id: "quit", label: "退出", type: "normal" })
  return items
}

/** Menu entry that opens the quota dashboard. */
export const QUOTA_MENU_ID: TrayItemId = "quota"

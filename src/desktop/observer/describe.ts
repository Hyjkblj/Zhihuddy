import type { FocusedElement, ForegroundInfo } from './model.js'

/** Shown the moment the user asks, before the slower UIA query returns. */
export const OBSERVE_LEAD_IN = '让我看看你在干嘛…'

/** Process names people recognise, so the pet never says "chrome.exe". */
const APP_NAMES: Record<string, string> = {
  chrome: 'Chrome',
  msedge: 'Edge',
  firefox: '火狐',
  code: 'VS Code',
  cursor: 'Cursor',
  explorer: '资源管理器',
  windowsterminal: 'Windows 终端',
  cmd: '命令提示符',
  powershell: 'PowerShell',
  pwsh: 'PowerShell',
  notepad: '记事本',
  steam: 'Steam',
  steamwebhelper: 'Steam',
  wechat: '微信',
  weixin: '微信',
  qq: 'QQ',
  dingtalk: '钉钉',
  feishu: '飞书',
  lark: '飞书',
  spotify: 'Spotify',
  potplayer: 'PotPlayer',
  devenv: 'Visual Studio',
}

/** UI Automation control types, in words a person would use. */
const CONTROL_NAMES: Record<string, string> = {
  Edit: '输入框',
  Button: '按钮',
  Document: '文档',
  Window: '窗口',
  Text: '文字',
  List: '列表',
  ListItem: '列表项',
  Pane: '面板',
  MenuItem: '菜单项',
  Menu: '菜单',
  ComboBox: '下拉框',
  CheckBox: '复选框',
  RadioButton: '单选框',
  TabItem: '标签页',
  Tab: '标签栏',
  TreeItem: '树节点',
  Hyperlink: '链接',
  Image: '图片',
  ToolBar: '工具栏',
  DataGrid: '数据表格',
  Table: '表格',
  Slider: '滑块',
}

/** "chrome.exe" becomes "Chrome"; unknown names lose only the extension. */
export function appLabel(process: string): string {
  const base = process.trim().replace(/\.exe$/i, '')
  if (base === '') return '某个程序'
  const known = APP_NAMES[base.toLowerCase()]
  return known ?? base
}

export function controlLabel(controlType: string): string {
  return CONTROL_NAMES[controlType] ?? controlType
}

/**
 * One friendly sentence for the bubble. Raw process and control identifiers never
 * reach the user: the pet speaks the way the rest of the UI reads.
 */
export function describeActivity(
  info: ForegroundInfo | null,
  focused: FocusedElement | null,
): string {
  if (info === null) return '我暂时看不到你把窗口切到哪儿去了。'

  const app = appLabel(info.process)
  if (/^zhihuddy$/i.test(app)) return '我在照镜子呢，你点的是我自己。'

  let sentence = `你在用 ${app}`
  const title = info.title.trim()
  if (title.length > 0 && title !== app) sentence += `，窗口是「${title}」`
  sentence += '。'

  if (focused !== null) {
    const control = controlLabel(focused.controlType)
    const name = focused.name?.trim() ?? ''
    sentence += name.length > 0
      ? `光标停在${control}「${clip(name, 24)}」。`
      : `光标停在${control}上。`
  }
  return sentence
}

function clip(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit)}…`
}

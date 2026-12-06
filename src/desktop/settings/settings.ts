import { isModifierKey, modifierNames, toAccelerator } from '../renderer/accelerator.js'

/** Only what this window needs; pet.ts owns the global Window type. */
interface SettingsBridge {
  readSettings(): Promise<unknown>
  saveSettings(patch: unknown): Promise<unknown>
  listModels(payload: unknown): Promise<unknown>
  restart(): void
  closeSettings(): void
  zhihuAuthStatus(): Promise<unknown>
  zhihuAuthSet(secret: string): Promise<unknown>
  openExternal(url: string): void
}

interface AuthStatus {
  configured: boolean
  masked?: string | undefined
  verified?: boolean | undefined
  error?: string | undefined
}

interface AuthResult {
  ok: boolean
  masked?: string | undefined
  verified?: boolean | undefined
  error?: string | undefined
}

const bridge = (window as unknown as { zhiHuddy: SettingsBridge }).zhiHuddy

type HotkeyAction = 'search-selection' | 'hot-selection' | 'observe-now' | 'toggle-pet' | 'preview'

const HOTKEY_ACTIONS: HotkeyAction[] = [
  'search-selection', 'hot-selection', 'observe-now', 'toggle-pet', 'preview',
]

interface ProviderOption { id: string; label: string; baseUrl: string }

interface SettingsView {
  hasApiKey: boolean
  apiKeyHint: string
  baseUrl: string
  model: string
  providers: ProviderOption[]
  providerId: string
  zhihuCliHome: string
  observerEnabled: boolean
  temperament: string
  hotkeys: Record<string, string>
}

const panel = document.getElementById('panel') as HTMLElement
const setApiKey = document.getElementById('set-api-key') as HTMLInputElement
const setBaseUrl = document.getElementById('set-base-url') as HTMLInputElement
const setModel = document.getElementById('set-model') as HTMLSelectElement
const setProvider = document.getElementById('set-provider') as HTMLSelectElement
const setCli = document.getElementById('set-cli') as HTMLInputElement
const setTemperament = document.getElementById('set-temperament') as HTMLSelectElement
const setObserver = document.getElementById('set-observer') as HTMLInputElement
const modelRefresh = document.getElementById('set-model-refresh') as HTMLButtonElement
const modelNote = document.getElementById('model-note') as HTMLElement
const note = document.getElementById('note') as HTMLElement
const saveButton = document.getElementById('save') as HTMLButtonElement

let providerOptions: ProviderOption[] = []
const hotkeyButtons = new Map<HotkeyAction, HTMLButtonElement>()
const hotkeyValues = new Map<HotkeyAction, string>()
let recording: HotkeyAction | null = null

for (const action of HOTKEY_ACTIONS) {
  const field = document.getElementById(`key-${action}`)
  if (field instanceof HTMLButtonElement) hotkeyButtons.set(action, field)
}

function paintHotkey(action: HotkeyAction): void {
  const button = hotkeyButtons.get(action)
  if (button === undefined) return
  const value = hotkeyValues.get(action) ?? ''
  button.textContent = value === '' ? '未设置（用默认）' : value
  button.classList.toggle('unset', value === '')
  button.classList.toggle('recording', recording === action)
}

function stopRecording(): void {
  if (recording === null) return
  const action = recording
  recording = null
  paintHotkey(action)
}

for (const [action, button] of hotkeyButtons) {
  button.addEventListener('click', () => {
    if (recording === action) { stopRecording(); return }
    stopRecording()
    recording = action
    button.textContent = '按下组合键…'
    button.classList.add('recording')
    button.classList.remove('unset')
  })
}

// Capture phase, so the chord is read before anything else acts on it.
window.addEventListener('keydown', event => {
  if (recording === null) return
  event.preventDefault()
  event.stopPropagation()
  const action = recording
  const button = hotkeyButtons.get(action)

  if (event.key === 'Escape') { stopRecording(); return }
  if (event.key === 'Backspace' || event.key === 'Delete') {
    hotkeyValues.set(action, '')
    stopRecording()
    return
  }
  if (isModifierKey(event.key)) {
    const held = modifierNames({
      ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey,
    })
    if (button !== undefined) button.textContent = held.length === 0 ? '按下组合键…' : `${held.join('+')}+…`
    return
  }
  const accelerator = toAccelerator({
    key: event.key,
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  })
  if (accelerator === null) {
    if (button !== undefined) button.textContent = '要带 Ctrl/Alt/Shift'
    return
  }
  hotkeyValues.set(action, accelerator)
  stopRecording()
}, true)

function renderModelOptions(models: string[], selected: string): void {
  const options = models.length > 0 ? models : (selected === '' ? [] : [selected])
  setModel.replaceChildren()
  for (const id of options) {
    const option = document.createElement('option')
    option.value = id
    option.textContent = id
    setModel.append(option)
  }
  if (options.length === 0) {
    const option = document.createElement('option')
    option.value = ''
    option.textContent = '点刷新读取'
    setModel.append(option)
  }
  setModel.value = options.includes(selected) ? selected : (options[0] ?? '')
}

function fillSettings(view: SettingsView): void {
  // The stored key is never sent out; the field starts blank and shows the hint.
  setApiKey.value = ''
  setApiKey.placeholder = view.hasApiKey ? `已设置 ${view.apiKeyHint}` : '尚未设置'
  setBaseUrl.value = view.baseUrl
  providerOptions = view.providers
  setProvider.replaceChildren()
  for (const provider of view.providers) {
    const option = document.createElement('option')
    option.value = provider.id
    option.textContent = provider.label
    setProvider.append(option)
  }
  setProvider.value = view.providerId
  renderModelOptions([], view.model)
  setCli.value = view.zhihuCliHome
  setTemperament.value = view.temperament
  setObserver.checked = view.observerEnabled
  for (const action of HOTKEY_ACTIONS) {
    hotkeyValues.set(action, view.hotkeys[action] ?? '')
    paintHotkey(action)
  }
}

const tabs = Array.from(panel.querySelectorAll<HTMLButtonElement>('.tabs button'))
const panes = Array.from(panel.querySelectorAll<HTMLElement>('.pane'))

function showPane(name: string): void {
  for (const tab of tabs) tab.classList.toggle('active', tab.dataset.tab === name)
  for (const pane of panes) pane.classList.toggle('hidden', pane.dataset.pane !== name)
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    const name = tab.dataset.tab
    if (name !== undefined) showPane(name)
  })
}

// Picking a vendor fills in its base URL; "custom" leaves it for the user to type.
setProvider.addEventListener('change', () => {
  const preset = providerOptions.find(provider => provider.id === setProvider.value)
  if (preset !== undefined && preset.id !== 'custom') setBaseUrl.value = preset.baseUrl
})

modelRefresh.addEventListener('click', () => {
  void (async () => {
    modelRefresh.disabled = true
    modelNote.textContent = '正在读取模型…'
    try {
      const result = await bridge.listModels({
        baseUrl: setBaseUrl.value,
        apiKey: setApiKey.value,
      }) as { ok: boolean; models?: string[]; error?: string }
      if (result.ok && result.models !== undefined) {
        renderModelOptions(result.models, setModel.value)
        modelNote.textContent = `找到 ${String(result.models.length)} 个模型`
      } else {
        modelNote.textContent = result.error ?? '读取失败'
      }
    } catch {
      modelNote.textContent = '读取失败'
    } finally {
      modelRefresh.disabled = false
    }
  })()
})

saveButton.addEventListener('click', () => {
  void (async () => {
    saveButton.disabled = true
    try {
      const hotkeys: Record<string, string> = {}
      for (const action of HOTKEY_ACTIONS) hotkeys[action] = hotkeyValues.get(action) ?? ''
      const patch: Record<string, unknown> = {
        baseUrl: setBaseUrl.value,
        model: setModel.value,
        zhihuCliHome: setCli.value,
        observerEnabled: setObserver.checked,
        temperament: setTemperament.value,
        hotkeys,
      }
      // An untouched key field must not wipe the stored key.
      if (setApiKey.value.trim() !== '') patch.apiKey = setApiKey.value.trim()
      fillSettings(await bridge.saveSettings(patch) as SettingsView)
      note.textContent = '已保存，重启后生效'
    } catch {
      note.textContent = '保存失败'
    } finally {
      saveButton.disabled = false
    }
  })()
})

const authStatus = document.getElementById('auth-status') as HTMLElement
const authSecret = document.getElementById('set-secret') as HTMLInputElement
const authApply = document.getElementById('auth-apply') as HTMLButtonElement

function paintAuth(status: AuthStatus): void {
  authStatus.classList.remove('ok', 'bad')
  if (status.configured) {
    authStatus.classList.add('ok')
    const tail = status.verified === false ? '（联网校验未通过）' : ''
    authStatus.textContent = `已授权 ${status.masked ?? ''}${tail}`
    return
  }
  authStatus.classList.add('bad')
  authStatus.textContent = status.error ?? '尚未授权，检索功能不可用'
}

async function refreshAuth(): Promise<void> {
  try {
    paintAuth(await bridge.zhihuAuthStatus() as AuthStatus)
  } catch {
    paintAuth({ configured: false, error: '检查授权失败' })
  }
}

document.getElementById('auth-open')?.addEventListener('click', () => {
  bridge.openExternal('https://developer.zhihu.com/profile')
})

authApply.addEventListener('click', () => {
  void (async () => {
    const secret = authSecret.value.trim()
    if (secret === '') {
      paintAuth({ configured: false, error: '请先粘贴 Access Secret' })
      return
    }
    authApply.disabled = true
    authStatus.classList.remove('ok', 'bad')
    authStatus.textContent = '正在验证并保存…'
    try {
      const result = await bridge.zhihuAuthSet(secret) as AuthResult
      if (result.ok) {
        // The field is cleared so the secret does not linger on screen.
        authSecret.value = ''
        paintAuth({ configured: true, masked: result.masked, verified: result.verified })
      } else {
        paintAuth({ configured: false, error: result.error ?? '授权失败' })
      }
    } catch {
      paintAuth({ configured: false, error: '授权失败' })
    } finally {
      authApply.disabled = false
    }
  })()
})

document.getElementById('restart')?.addEventListener('click', () => { bridge.restart() })
document.getElementById('close')?.addEventListener('click', () => {
  // A recorder left armed would swallow the next chord the user types.
  stopRecording()
  bridge.closeSettings()
})

void bridge.readSettings()
  .then(view => { fillSettings(view as SettingsView) })
  .catch(() => { note.textContent = '读取配置失败' })

void refreshAuth()

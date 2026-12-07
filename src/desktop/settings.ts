import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_HOTKEYS, resolveHotkeys, type HotkeyAction } from './hotkeys.js'
import { PROVIDERS, providerFor, type ProviderPreset } from './providers.js'

/** What the settings card shows. The key is never sent to the renderer. */
export interface SettingsView {
  hasApiKey: boolean
  apiKeyHint: string
  baseUrl: string
  model: string
  zhihuCliHome: string
  observerEnabled: boolean
  temperament: string
  /** Effective accelerator per action, defaults already applied. */
  hotkeys: Record<HotkeyAction, string>
  /** Vendor presets the card offers. */
  providers: readonly ProviderPreset[]
  /** Preset matching the stored base URL. */
  providerId: string
  /** How large the pet is drawn, 1 being the design size. */
  uiScale: number
  /** False until the first-run walkthrough has been finished or skipped. */
  guideSeen: boolean
  path: string
}

/** Fields the card may change. Anything absent is left untouched. */
export interface SettingsPatch {
  apiKey?: string
  baseUrl?: string
  model?: string
  zhihuCliHome?: string
  observerEnabled?: boolean
  temperament?: string
  /** Partial overrides; a blank value resets that action to its default. */
  hotkeys?: Record<string, string>
  uiScale?: number
  guideSeen?: boolean
}

export const TEMPERAMENTS = ['clingy', 'normal', 'reserved', 'aloof'] as const

/** Smallest and largest the pet may be scaled to. */
export const MIN_SCALE = 0.6
export const MAX_SCALE = 2

/** Keeps a scale factor inside the supported range, tolerating junk input. */
export function clampScale(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

function configPath(userDataDir: string): string {
  return join(userDataDir, 'config.json')
}

/**
 * Raw JSON object, or an empty one when the file is missing or unreadable.
 * Exported so the model-list handler can read a key saved since launch.
 */
export function readRawConfig(userDataDir: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(configPath(userDataDir), 'utf8'))
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return {}
  } catch {
    return {}
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Shows only the tail of the key, which is enough to tell which one is loaded. */
export function maskKey(key: string): string {
  if (key === '') return ''
  if (key.length <= 8) return '…'
  return `${key.slice(0, 3)}…${key.slice(-4)}`
}

export function readSettings(userDataDir: string): SettingsView {
  const raw = readRawConfig(userDataDir)
  const observer = typeof raw.observer === 'object' && raw.observer !== null
    ? raw.observer as Record<string, unknown>
    : {}
  const apiKey = text(raw.apiKey)
  const baseUrl = text(raw.baseUrl)
  return {
    hasApiKey: apiKey !== '',
    apiKeyHint: maskKey(apiKey),
    baseUrl,
    providers: PROVIDERS,
    providerId: providerFor(baseUrl).id,
    model: text(raw.model),
    zhihuCliHome: text(raw.zhihuCliHome),
    observerEnabled: observer.enabled === true,
    temperament: text(observer.temperament) || 'normal',
    hotkeys: effectiveHotkeys(raw),
    uiScale: clampScale(raw.uiScale),
    guideSeen: raw.guideSeen === true,
    path: configPath(userDataDir),
  }
}

/** Stored accelerators with the defaults filled in for anything unset. */
function effectiveHotkeys(raw: Record<string, unknown>): Record<HotkeyAction, string> {
  const stored = typeof raw.hotkeys === 'object' && raw.hotkeys !== null && !Array.isArray(raw.hotkeys)
    ? raw.hotkeys as Record<string, unknown>
    : {}
  const overrides: Record<string, string> = {}
  for (const key of Object.keys(stored)) overrides[key] = text(stored[key])
  const resolved = resolveHotkeys(overrides)
  const map = {} as Record<HotkeyAction, string>
  for (const spec of resolved) map[spec.action] = spec.accelerator
  return map
}

function setIfPresent(target: Record<string, unknown>, key: string, value: string | undefined): void {
  if (value === undefined) return
  const trimmed = value.trim()
  if (trimmed === '') delete target[key]
  else target[key] = trimmed
}

/**
 * Merges a patch into config.json. Unknown keys are preserved so hand-written
 * settings survive an edit from the card.
 */
export function writeSettings(userDataDir: string, patch: SettingsPatch): SettingsView {
  const raw = readRawConfig(userDataDir)
  setIfPresent(raw, 'apiKey', patch.apiKey)
  setIfPresent(raw, 'baseUrl', patch.baseUrl)
  setIfPresent(raw, 'model', patch.model)
  setIfPresent(raw, 'zhihuCliHome', patch.zhihuCliHome)

  const observer = typeof raw.observer === 'object' && raw.observer !== null
    ? raw.observer as Record<string, unknown>
    : {}
  if (patch.observerEnabled !== undefined) observer.enabled = patch.observerEnabled
  if (patch.temperament !== undefined && (TEMPERAMENTS as readonly string[]).includes(patch.temperament)) {
    observer.temperament = patch.temperament
  }
  if (Object.keys(observer).length > 0) raw.observer = observer

  if (patch.uiScale !== undefined) raw.uiScale = clampScale(patch.uiScale)
  if (patch.guideSeen !== undefined) raw.guideSeen = patch.guideSeen

  // Only deviations from the defaults are written, so the file stays readable.
  if (patch.hotkeys !== undefined) {
    const stored = typeof raw.hotkeys === 'object' && raw.hotkeys !== null && !Array.isArray(raw.hotkeys)
      ? raw.hotkeys as Record<string, unknown>
      : {}
    for (const spec of DEFAULT_HOTKEYS) {
      const value = patch.hotkeys[spec.action]
      if (value === undefined) continue
      const trimmed = value.trim()
      if (trimmed === '' || trimmed === spec.accelerator) delete stored[spec.action]
      else stored[spec.action] = trimmed
    }
    if (Object.keys(stored).length > 0) raw.hotkeys = stored
    else delete raw.hotkeys
  }

  writeFileSync(configPath(userDataDir), `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  return readSettings(userDataDir)
}

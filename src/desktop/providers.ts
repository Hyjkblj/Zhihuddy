/** A vendor preset: the label people pick, and the base URL it implies. */
export interface ProviderPreset {
  id: string
  label: string
  /** Empty means the core's built-in default; nothing is written to config. */
  baseUrl: string
}

/**
 * Presets cover the OpenAI-compatible endpoints. `baseUrl` empty keeps the
 * default the agent core already uses, so picking DeepSeek writes nothing.
 */
export const PROVIDERS: readonly ProviderPreset[] = [
  { id: 'deepseek', label: 'DeepSeek 官方', baseUrl: '' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
  { id: 'moonshot', label: 'Moonshot', baseUrl: 'https://api.moonshot.cn/v1' },
  { id: 'zhipu', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' },
  { id: 'siliconflow', label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1' },
  { id: 'custom', label: '自定义', baseUrl: '' },
]

/** Where the model list comes from when no base URL is configured. */
export const DEFAULT_LIST_URL = 'https://api.deepseek.com/v1'

/** Picks the preset that matches a stored base URL, or `custom`. */
export function providerFor(baseUrl: string): ProviderPreset {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  if (trimmed === '') {
    const first = PROVIDERS[0]
    if (first !== undefined) return first
  }
  for (const preset of PROVIDERS) {
    if (preset.baseUrl !== '' && preset.baseUrl.replace(/\/+$/, '') === trimmed) return preset
  }
  const custom = PROVIDERS.find(preset => preset.id === 'custom')
  return custom ?? { id: 'custom', label: '自定义', baseUrl: '' }
}

/**
 * Reads model ids from an OpenAI-style `{ data: [{ id }] }` body. Vendors
 * differ, so a bare array and a `models` key are accepted too.
 */
export function parseModelsResponse(body: unknown): string[] {
  const list = Array.isArray(body)
    ? body
    : typeof body === 'object' && body !== null
      ? ((body as Record<string, unknown>).data ?? (body as Record<string, unknown>).models)
      : undefined
  if (!Array.isArray(list)) return []

  const ids: string[] = []
  for (const entry of list) {
    const id = typeof entry === 'string'
      ? entry
      : typeof entry === 'object' && entry !== null
        ? (entry as Record<string, unknown>).id
        : undefined
    if (typeof id === 'string' && id.trim() !== '' && !ids.includes(id.trim())) ids.push(id.trim())
  }
  return ids.sort((a, b) => a.localeCompare(b))
}

export interface ListModelsInput {
  baseUrl: string
  apiKey: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export type ListModelsResult =
  | { ok: true; models: string[] }
  | { ok: false; error: string }

/** Asks the vendor for its model list. Never throws: the card shows the error. */
export async function listModels(input: ListModelsInput): Promise<ListModelsResult> {
  const base = (input.baseUrl.trim() === '' ? DEFAULT_LIST_URL : input.baseUrl.trim()).replace(/\/+$/, '')
  const url = `${base}/models`
  const doFetch = input.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, input.timeoutMs ?? 8000)

  try {
    const response = await doFetch(url, {
      headers: input.apiKey === '' ? {} : { Authorization: `Bearer ${input.apiKey}` },
      signal: controller.signal,
    })
    if (!response.ok) {
      return { ok: false, error: `模型列表读取失败（HTTP ${String(response.status)}）` }
    }
    const models = parseModelsResponse(await response.json() as unknown)
    if (models.length === 0) return { ok: false, error: '该厂商没有返回任何模型' }
    return { ok: true, models }
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError'
      ? '请求超时'
      : error instanceof Error ? error.message : String(error)
    return { ok: false, error: `模型列表读取失败：${message}` }
  } finally {
    clearTimeout(timer)
  }
}

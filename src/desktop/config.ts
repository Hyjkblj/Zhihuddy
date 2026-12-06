import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface AppConfig {
  apiKey: string
  baseUrl?: string
  model?: string
  maxSteps?: number
  zhihuCliHome?: string
}

export class MissingApiKeyError extends Error {
  constructor(path: string) {
    super(`缺少 DeepSeek API Key：请在 ${path} 写入 {"apiKey":"..."}，或设置环境变量 DEEPSEEK_API_KEY`)
    this.name = 'MissingApiKeyError'
  }
}

interface ConfigFile {
  apiKey?: unknown
  baseUrl?: unknown
  model?: unknown
  maxSteps?: unknown
  zhihuCliHome?: unknown
}

/** Reads `<userDataDir>/config.json`; an env var wins over the file. */
export function loadConfig(userDataDir: string, env: NodeJS.ProcessEnv = process.env): AppConfig {
  const path = join(userDataDir, 'config.json')
  const file = readFile(path)
  const apiKey = firstNonEmpty(env.DEEPSEEK_API_KEY, file.apiKey)
  if (apiKey === undefined) throw new MissingApiKeyError(path)

  const config: AppConfig = { apiKey }
  const baseUrl = firstNonEmpty(env.DEEPSEEK_BASE_URL, file.baseUrl)
  if (baseUrl !== undefined) config.baseUrl = baseUrl
  const model = firstNonEmpty(env.ZHI_HUDDY_MODEL, file.model)
  if (model !== undefined) config.model = model
  const home = firstNonEmpty(env.ZHIHU_CLI_HOME, file.zhihuCliHome)
  if (home !== undefined) config.zhihuCliHome = home
  const maxSteps = typeof file.maxSteps === 'number' && Number.isInteger(file.maxSteps) && file.maxSteps > 0
    ? file.maxSteps
    : undefined
  if (maxSteps !== undefined) config.maxSteps = maxSteps
  return config
}

/** Raw config object, for blocks other modules parse themselves. */
export function readConfigFile(userDataDir: string): Record<string, unknown> {
  return readFile(join(userDataDir, 'config.json')) as Record<string, unknown>
}

function readFile(path: string): ConfigFile {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new TypeError('config.json must contain a JSON object')
    }
    return parsed as ConfigFile
  } catch (error) {
    throw new Error(`配置文件格式错误：${path}（${error instanceof Error ? error.message : String(error)}）`)
  }
}

function firstNonEmpty(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return undefined
}

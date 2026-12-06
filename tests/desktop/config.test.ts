import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfig, MissingApiKeyError } from '../../src/desktop/config.js'

async function withDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'zhc-config-'))
  try { await fn(dir) } finally { await rm(dir, { recursive: true, force: true }) }
}

describe('loadConfig', () => {
  it('reads config.json', async () => {
    await withDir(async dir => {
      await writeFile(join(dir, 'config.json'), JSON.stringify({ apiKey: 'k-file', model: 'm', maxSteps: 4 }))
      expect(loadConfig(dir, {})).toEqual({ apiKey: 'k-file', model: 'm', maxSteps: 4 })
    })
  })

  it('lets the environment override the file', async () => {
    await withDir(async dir => {
      await writeFile(join(dir, 'config.json'), JSON.stringify({ apiKey: 'k-file', baseUrl: 'https://file' }))
      expect(loadConfig(dir, { DEEPSEEK_API_KEY: 'k-env', DEEPSEEK_BASE_URL: 'https://env' }))
        .toMatchObject({ apiKey: 'k-env', baseUrl: 'https://env' })
    })
  })

  it('fails with a readable message when no key is configured', async () => {
    await withDir(async dir => {
      expect(() => loadConfig(dir, {})).toThrow(MissingApiKeyError)
      expect(() => loadConfig(dir, {})).toThrow(/config\.json|DEEPSEEK_API_KEY/u)
    })
  })

  it('names the file when the JSON is malformed', async () => {
    await withDir(async dir => {
      await writeFile(join(dir, 'config.json'), '{ not json')
      expect(() => loadConfig(dir, {})).toThrow(/配置文件格式错误/u)
    })
  })
})

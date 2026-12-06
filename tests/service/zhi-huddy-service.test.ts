import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { JsonlSessionStore } from '../../src/core/session/jsonl-session-store.js'
import type { LlmProvider } from '../../src/core/llm/provider.js'
import { OBSERVER_SESSION } from '../../src/service/memory/options.js'
import { ZhiHuddyService } from '../../src/service/zhi-huddy-service.js'
import type { ZhihuCliGateway } from '../../src/tools/zhihu/gateway.js'

type GatewayCall = (
  args: readonly string[],
  options?: { signal?: AbortSignal },
) => Promise<{ ok: true; data: unknown } | { ok: false; error: { code: string; message: string } }>

function fakeGateway(call: GatewayCall): ZhihuCliGateway {
  return { call } as unknown as ZhihuCliGateway
}

function makeProvider() {
  let step = 0
  const complete = vi.fn<LlmProvider['complete']>(async (request) => {
    step += 1
    if (step === 1) {
      return { role: 'assistant', content: null, toolCalls: [{ id: 'c1', name: 'zhihu_hot', arguments: '{}' }] }
    }
    const toolMessage = request.messages.find(message => message.role === 'tool')
    return { role: 'assistant', content: '热点：' + (toolMessage?.content ?? '') }
  })
  return { provider: { complete } as LlmProvider, complete }
}

describe('ZhiHuddyService', () => {
  it('runs the tool loop, reports pet states, and persists the transcript', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-service-'))
    const { provider } = makeProvider()
    const call = vi.fn<GatewayCall>(async () => ({ ok: true as const, data: { topics: ['AI'] } }))
    const states: string[] = []

    const service = new ZhiHuddyService({
      apiKey: 'test-key',
      dataDir: directory,
      provider,
      gateway: fakeGateway(call),
      memory: { enabled: false },
    })

    const result = await service.chat('最近知乎在聊什么', { onState: state => states.push(state) })

    expect(result.steps).toBe(2)
    expect(result.finishReason).toBe('completed')
    expect(result.reply).toContain('热点：')
    expect(result.reply).toContain('AI')
    expect(call.mock.calls[0]?.[0]).toEqual(['hot', '--limit=30'])
    expect(states).toEqual(['thinking', 'tool', 'tool', 'speaking', 'idle'])

    const persisted = await new JsonlSessionStore(join(directory, 'sessions')).load('desktop')
    expect(persisted.map(message => message.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    await rm(directory, { recursive: true, force: true })
  })

  it('keeps pet states separate when two sessions chat concurrently', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-concurrent-'))
    let callIndex = 0
    const provider: LlmProvider = {
      async complete(request) {
        callIndex += 1
        const toolTurns = request.messages.filter(message => message.role === 'tool').length
        if (toolTurns === 0) {
          return { role: 'assistant', content: null, toolCalls: [{ id: 'c' + callIndex, name: 'zhihu_hot', arguments: '{}' }] }
        }
        return { role: 'assistant', content: 'done' }
      },
    }
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { enabled: false },
    })
    const statesA: string[] = []
    const statesB: string[] = []

    await Promise.all([
      service.chat('a', { sessionId: 'A', onState: state => statesA.push(state) }),
      service.chat('b', { sessionId: 'B', onState: state => statesB.push(state) }),
    ])

    expect(statesA).toEqual(['thinking', 'tool', 'tool', 'speaking', 'idle'])
    expect(statesB).toEqual(['thinking', 'tool', 'tool', 'speaking', 'idle'])
    await rm(directory, { recursive: true, force: true })
  })

  it('reports a cancelled run as cancelled rather than as an error', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-cancel-'))
    const controller = new AbortController()
    const provider: LlmProvider = {
      complete: (_request, options) => new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
    }
    const states: string[] = []
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { enabled: false },
    })

    const pending = service.chat('hi', { signal: controller.signal, onState: state => states.push(state) })
    controller.abort()
    const result = await pending

    expect(result.finishReason).toBe('cancelled')
    expect(result.reply).toBe('')
    expect(states).not.toContain('error')
    expect(states.at(-1)).toBe('idle')
    await rm(directory, { recursive: true, force: true })
  })

  it('answers a double submit with busy instead of an error state', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-busy-'))
    const provider: LlmProvider = {
      complete: () => new Promise(resolve => {
        setTimeout(() => { resolve({ role: 'assistant', content: 'slow' }) }, 40)
      }),
    }
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })
    const states: string[] = []

    const first = service.chat('a', { sessionId: 'S' })
    const second = await service.chat('b', { sessionId: 'S', onState: state => states.push(state) })

    expect(second.finishReason).toBe('busy')
    expect(states).not.toContain('error')
    await expect(first).resolves.toMatchObject({ reply: 'slow' })
    await rm(directory, { recursive: true, force: true })
  })

  it('registers the official media tools before the first model call', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-media-'))
    const seen: string[][] = []
    const provider: LlmProvider = {
      async complete(request) {
        seen.push(request.tools.map(tool => tool.function.name))
        return { role: 'assistant', content: 'ok' }
      },
    }
    const media = {
      listTools: async () => [{
        name: 'upload_image',
        description: '上传图片文件到知乎图片服务，返回 media_key',
        inputSchema: { type: 'object', properties: { scene_name: { type: 'string' } }, required: ['scene_name'] },
      }],
      callTool: async () => ({ ok: true as const, data: {} }),
    }
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      media,
      memory: { enabled: false },
    })

    await service.chat('hi')

    expect(seen[0]).toContain('upload_image')
    expect(seen[0]).toContain('zhihu_search')
    await rm(directory, { recursive: true, force: true })
  })

  it('rejects an empty prompt without touching the provider', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-service-'))
    const { provider, complete } = makeProvider()
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { enabled: false },
    })

    await expect(service.chat('   ')).rejects.toThrow(/empty/iu)
    expect(complete).not.toHaveBeenCalled()
    await rm(directory, { recursive: true, force: true })
  })

  it('puts the current placement into the system prompt', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-placement-'))
    const prompts: string[] = []
    const provider: LlmProvider = {
      async complete(request) {
        const system = request.messages.find(message => message.role === 'system')
        prompts.push(system?.content ?? '')
        return { role: 'assistant', content: 'ok' }
      },
    }
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      positionProvider: () => '你在主显示器上，位于右下角。',
      memory: { enabled: false },
    })

    await service.chat('你在哪')

    expect(prompts[0]).toContain('你在主显示器上，位于右下角。')
    await rm(directory, { recursive: true, force: true })
  })

  it('survives a position provider that throws', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-placement-throws-'))
    const prompts: string[] = []
    const provider: LlmProvider = {
      async complete(request) {
        const system = request.messages.find(message => message.role === 'system')
        prompts.push(system?.content ?? '')
        return { role: 'assistant', content: 'ok' }
      },
    }
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      positionProvider: () => { throw new Error('screen read failed') },
      memory: { enabled: false },
    })

    const result = await service.chat('你在哪')

    expect(result.finishReason).toBe('completed')
    expect(prompts[0]).not.toContain('screen read failed')
    await rm(directory, { recursive: true, force: true })
  })

  it('makes no background model call when memory is off', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-off-'))
    const complete = vi.fn<LlmProvider['complete']>(async () => ({ role: 'assistant', content: 'ok' }))
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { enabled: false },
    })

    await service.chat('我是后端工程师')
    await service.flushMemory()

    expect(complete).toHaveBeenCalledTimes(1)
    await rm(directory, { recursive: true, force: true })
  })

  it('extracts long-term memory after a completed user turn', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-on-'))
    const complete = vi.fn<LlmProvider['complete']>(async request => {
      const system = request.messages.find(message => message.role === 'system')?.content ?? ''
      if (system.includes('长期记忆')) return { role: 'assistant', content: '["用户是后端工程师"]' }
      return { role: 'assistant', content: '好的' }
    })
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    await service.chat('我是后端工程师')
    await service.flushMemory()

    expect(existsSync(service.memoryPath())).toBe(true)
    expect(JSON.parse(readFileSync(service.memoryPath(), 'utf8'))).toEqual({ items: ['用户是后端工程师'] })
    await rm(directory, { recursive: true, force: true })
  })

  it('does not extract after a cancelled turn', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-cancel-'))
    const controller = new AbortController()
    const provider: LlmProvider = {
      complete: (_request, options) => new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
    }
    const service = new ZhiHuddyService({
      apiKey: 'k', dataDir: directory, provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    const pending = service.chat('我是后端工程师', { signal: controller.signal })
    controller.abort()
    await pending
    await service.flushMemory()

    expect(existsSync(service.memoryPath())).toBe(false)
    await rm(directory, { recursive: true, force: true })
  })

  it('does not extract after a busy turn', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-busy-'))
    const provider: LlmProvider = {
      complete: () => new Promise(resolve => { setTimeout(() => { resolve({ role: 'assistant', content: 'slow' }) }, 40) }),
    }
    const service = new ZhiHuddyService({
      apiKey: 'k', dataDir: directory, provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    const first = service.chat('a', { sessionId: 'S' })
    await service.chat('b', { sessionId: 'S' })
    await first
    await service.flushMemory()

    expect(existsSync(service.memoryPath())).toBe(false)
    await rm(directory, { recursive: true, force: true })
  })

  it('does not extract or summarise for the observer session', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-observer-'))
    const complete = vi.fn<LlmProvider['complete']>(async () => ({ role: 'assistant', content: 'ok' }))
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    await service.chat('（系统观察）窗口：银行账户', { sessionId: OBSERVER_SESSION })
    await service.flushMemory()

    expect(existsSync(service.memoryPath())).toBe(false)
    expect(complete).toHaveBeenCalledTimes(1)
    await rm(directory, { recursive: true, force: true })
  })

  it('hands out a fresh session id that never repeats', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zhihuddy-new-session-'))
    const service = new ZhiHuddyService({
      apiKey: 'k', dataDir: directory,
      provider: { complete: async () => ({ role: 'assistant', content: 'ok' }) } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { enabled: false },
    })

    const first = service.newSession()
    const second = service.newSession()

    expect(first).toMatch(/^desktop-\d{14}-[a-z0-9]{4}$/u)
    expect(second).not.toBe(first)
    rmSync(directory, { recursive: true, force: true })
  })

  it('refuses to clear memory while a chat is running', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-clear-busy-'))
    const provider: LlmProvider = {
      complete: () => new Promise(resolve => { setTimeout(() => { resolve({ role: 'assistant', content: 'slow' }) }, 60) }),
    }
    const service = new ZhiHuddyService({
      apiKey: 'k', dataDir: directory, provider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    const pending = service.chat('hi')
    expect(await service.clearMemory()).toBe(false)
    await pending
    await service.flushMemory()

    expect(existsSync(join(directory, 'sessions'))).toBe(true)
    await rm(directory, { recursive: true, force: true })
  })

  it('clears every session file and the memory file when idle', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-clear-'))
    const prompts: string[] = []
    const complete = vi.fn<LlmProvider['complete']>(async request => {
      const system = request.messages.find(message => message.role === 'system')?.content ?? ''
      prompts.push(system)
      if (system.includes('长期记忆')) return { role: 'assistant', content: '["用户用 Go"]' }
      return { role: 'assistant', content: '好的' }
    })
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    await service.chat('我用 Go')
    await service.flushMemory()
    expect(existsSync(service.memoryPath())).toBe(true)

    expect(await service.clearMemory()).toBe(true)

    expect(existsSync(service.memoryPath())).toBe(false)
    expect(readdirSync(join(directory, 'sessions'))).toEqual([])

    await service.chat('你还记得我用 Go 吗')
    expect(prompts.at(-1)).not.toContain('用户用 Go')
    await rm(directory, { recursive: true, force: true })
  })

it('puts an extracted memory item into the next turn\'s system prompt', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-prompt-'))
    const prompts: string[] = []
    const complete = vi.fn<LlmProvider['complete']>(async request => {
      const system = request.messages.find(message => message.role === 'system')?.content ?? ''
      prompts.push(system)
      if (system.includes('长期记忆')) return { role: 'assistant', content: '["用户是后端工程师"]' }
      return { role: 'assistant', content: '好的' }
    })
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    await service.chat('我是后端工程师')
    await service.flushMemory()
    await service.chat('你还记得我是做什么的吗')

    expect(prompts.at(-1)).toContain('用户是后端工程师')
    await rm(directory, { recursive: true, force: true })
  })

  it('reads memory.json before the first turn after a restart', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-restart-'))
    writeFileSync(join(directory, 'memory.json'), JSON.stringify({ items: ['手写的偏好'] }), 'utf8')
    const prompts: string[] = []
    const complete = vi.fn<LlmProvider['complete']>(async request => {
      prompts.push(request.messages.find(message => message.role === 'system')?.content ?? '')
      return { role: 'assistant', content: '好的' }
    })
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
    })

    await service.chat('你好')

    expect(prompts[0]).toContain('手写的偏好')
    await rm(directory, { recursive: true, force: true })
  })

  it('never summarises the observer session', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-observer-summary-'))
    const summarise = vi.fn(async () => '不该出现')
    const complete = vi.fn<LlmProvider['complete']>(async request => {
      if ((request.messages[0]?.content ?? '').includes('压缩')) return { role: 'assistant', content: '不该出现' }
      return { role: 'assistant', content: 'ok' }
    })
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { window: 2, compactBatch: 2, observerTurns: 100 },
    })

    for (let i = 0; i < 6; i += 1) await service.chat(`观察${i}`, { sessionId: OBSERVER_SESSION })
    await service.flushMemory()

    const sidecar = join(directory, 'sessions', `${createHash('sha256').update(OBSERVER_SESSION).digest('hex')}.summary.json`)
    expect(existsSync(sidecar)).toBe(false)
    await rm(directory, { recursive: true, force: true })
  })

  it('keeps two concurrent sessions from sharing a summary', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'zhihuddy-memory-concurrent-'))
    const complete = vi.fn<LlmProvider['complete']>(async request => {
      const system = request.messages.find(message => message.role === 'system')?.content ?? ''
      const firstUser = request.messages.find(message => message.role === 'user')?.content ?? ''
      if (system.includes('压缩')) return { role: 'assistant', content: `摘要:${firstUser}` }
      if (system.includes('长期记忆')) return { role: 'assistant', content: '[]' }
      return { role: 'assistant', content: 'ok' }
    })
    const service = new ZhiHuddyService({
      apiKey: 'k',
      dataDir: directory,
      provider: { complete } as LlmProvider,
      gateway: fakeGateway(async () => ({ ok: true as const, data: {} })),
      memory: { window: 2, compactBatch: 2 },
    })

    for (let i = 0; i < 4; i += 1) await service.chat(`a${i}`, { sessionId: 'A' })
    for (let i = 0; i < 4; i += 1) await service.chat(`b${i}`, { sessionId: 'B' })
    await service.flushMemory()

    const store = new JsonlSessionStore(join(directory, 'sessions'))
    expect((await store.load('A')).length).toBe(8)
    expect((await store.load('B')).length).toBe(8)
    await rm(directory, { recursive: true, force: true })
  })
})


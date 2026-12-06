import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage } from '../../../src/core/llm/types.js'
import type { SessionStore } from '../../../src/core/session/store.js'
import { sidecarPath } from '../../../src/service/memory/paths.js'
import { readSidecar } from '../../../src/service/memory/summarizer.js'
import { alignToUser, WindowedSessionStore } from '../../../src/service/memory/window-store.js'

class MemoryStore implements SessionStore {
  readonly sessions = new Map<string, ChatMessage[]>()
  constructor(seed: Record<string, ChatMessage[]> = {}) {
    for (const [id, messages] of Object.entries(seed)) this.sessions.set(id, [...messages])
  }
  async load(sessionId: string): Promise<ChatMessage[]> {
    return [...(this.sessions.get(sessionId) ?? [])]
  }
  async append(sessionId: string, messages: readonly ChatMessage[]): Promise<void> {
    this.sessions.set(sessionId, [...(this.sessions.get(sessionId) ?? []), ...messages])
  }
}

const user = (text: string): ChatMessage => ({ role: 'user', content: text })
const assistant = (text: string): ChatMessage => ({ role: 'assistant', content: text })
const tool = (text: string): ChatMessage => ({ role: 'tool', content: text, toolCallId: 'c1', name: 'zhihu_search' })

/** One user message followed by `replies` assistant messages. */
function turn(label: string, replies = 1): ChatMessage[] {
  return [user(label), ...Array.from({ length: replies }, (_, i) => assistant(`${label}-${i}`))]
}

async function dir(): Promise<string> {
  return await mkdtemp(join(tmpdir(), 'zh-window-'))
}

function makeStore(
  inner: SessionStore,
  sessionsDir: string,
  overrides: Partial<{ window: number; compactBatch: number; summarize: ReturnType<typeof vi.fn> }> = {},
) {
  const summarize = overrides.summarize ?? vi.fn(async () => '摘要')
  const store = new WindowedSessionStore(inner, {
    sessionsDir,
    window: overrides.window ?? 4,
    compactBatch: overrides.compactBatch ?? 100,
    summarize,
  })
  return { store, summarize }
}

describe('alignToUser', () => {
  it('finds the first user message at or after the index', () => {
    const messages = [user('a'), assistant('b'), tool('c'), user('d')]
    expect(alignToUser(messages, 0)).toBe(0)
    expect(alignToUser(messages, 1)).toBe(3)
    expect(alignToUser(messages, 3)).toBe(3)
  })

  it('returns the length when no user message follows', () => {
    expect(alignToUser([assistant('a'), tool('b')], 0)).toBe(2)
  })

  it('clamps an index past the end', () => {
    expect(alignToUser([user('a')], 9)).toBe(1)
  })
})

describe('WindowedSessionStore', () => {
  it('returns a short history untouched and adds no summary', async () => {
    const inner = new MemoryStore({ s: turn('a') })
    const { store, summarize } = makeStore(inner, await dir())
    expect(await store.load('s')).toEqual(turn('a'))
    expect(summarize).not.toHaveBeenCalled()
  })

  it('returns the tail window and leaves the inner store untouched', async () => {
    const history = [...turn('a'), ...turn('b'), ...turn('c')]
    const inner = new MemoryStore({ s: history })
    const { store } = makeStore(inner, await dir())
    const loaded = await store.load('s')
    expect(loaded).toEqual(history.slice(-4))
    expect(loaded[0]?.role).toBe('user')
    expect(await inner.load('s')).toEqual(history)
  })

  it('moves the cut back to a user message when it lands mid-turn', async () => {
    // 4 messages: user a, assistant a-0, assistant a-1, assistant a-2 — then user b...
    const history = [user('a'), assistant('a0'), assistant('a1'), assistant('a2'), user('b'), assistant('b0')]
    const inner = new MemoryStore({ s: history })
    const { store } = makeStore(inner, await dir(), { window: 3 })
    const loaded = await store.load('s')
    expect(loaded[0]).toEqual(user('b'))
  })

  it('sends everything when the tail window holds no user message', async () => {
    const history = [user('a'), assistant('a0'), assistant('a1'), assistant('a2'), assistant('a3')]
    const inner = new MemoryStore({ s: history })
    const { store } = makeStore(inner, await dir(), { window: 2, compactBatch: 1 })
    expect(await store.load('s')).toEqual(history)
    expect((await readSidecar(await dir(), 's')).coveredCount).toBe(0)
  })

  it('summarises when the pile reaches the batch, then leads with the summary', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b'), ...turn('c'), ...turn('d')]
    const inner = new MemoryStore({ s: history })
    const summarize = vi.fn(async () => '新摘要')
    const { store } = makeStore(inner, d, { window: 4, compactBatch: 2, summarize })

    const loaded = await store.load('s')

    expect(summarize).toHaveBeenCalledTimes(1)
    expect(loaded[0]).toMatchObject({ role: 'user' })
    expect(loaded[0]?.content).toContain('新摘要')
    expect(loaded.slice(1)).toEqual(history.slice(-4))
    expect((await readSidecar(d, 's')).summary).toBe('新摘要')
    expect(await inner.load('s')).toEqual(history)
  })

  it('sends everything and writes nothing when summarising fails', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b'), ...turn('c'), ...turn('d')]
    const inner = new MemoryStore({ s: history })
    const summarize = vi.fn(async () => { throw new Error('model down') })
    const { store } = makeStore(inner, d, { window: 4, compactBatch: 2, summarize })

    expect(await store.load('s')).toEqual(history)
    expect((await readSidecar(d, 's')).coveredCount).toBe(0)
  })

  it('sends everything when summarising times out', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b'), ...turn('c'), ...turn('d')]
    const inner = new MemoryStore({ s: history })
    const summarize = vi.fn(() => new Promise<string>(() => {}))
    const store = new WindowedSessionStore(inner, {
      sessionsDir: d, window: 4, compactBatch: 2, summarize, timeoutMs: 20,
    })
    expect(await store.load('s')).toEqual(history)
  })

  it('keeps the old sidecar when the summary comes back empty', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b'), ...turn('c'), ...turn('d')]
    const inner = new MemoryStore({ s: history })
    const summarize = vi.fn(async () => '   ')
    const { store } = makeStore(inner, d, { window: 4, compactBatch: 2, summarize })

    expect(await store.load('s')).toEqual(history)
    expect((await readSidecar(d, 's')).coveredCount).toBe(0)
  })

  it('keeps two concurrent sessions apart', async () => {
    const d = await dir()
    const inner = new MemoryStore({
      a: [...turn('a1'), ...turn('a2'), ...turn('a3')],
      b: [...turn('b1'), ...turn('b2'), ...turn('b3')],
    })
    const summarize = vi.fn(async (_previous: string, messages: readonly ChatMessage[]) =>
      `摘要:${(messages[0]?.content ?? '')}`)
    const { store } = makeStore(inner, d, { window: 2, compactBatch: 2, summarize })

    const [loadedA, loadedB] = await Promise.all([store.load('a'), store.load('b')])

    expect(loadedA[0]?.content).toContain('摘要:a1')
    expect(loadedB[0]?.content).toContain('摘要:b1')
    expect((await readSidecar(d, 'a')).summary).toContain('a1')
    expect((await readSidecar(d, 'b')).summary).toContain('b1')
  })

  it('never summarises when compactBatch is Infinity', async () => {
    const d = await dir()
    const inner = new MemoryStore({ s: Array.from({ length: 50 }, (_, i) => user(`u${i}`)) })
    const { store, summarize } = makeStore(inner, d, { window: 2, compactBatch: Number.POSITIVE_INFINITY })
    await store.load('s')
    expect(summarize).not.toHaveBeenCalled()
  })

  it('reports the window start and forgets it on request', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b'), ...turn('c')]
    const inner = new MemoryStore({ s: history })
    const { store } = makeStore(inner, d, { window: 4 })
    await store.load('s')
    expect(store.windowStartOf('s')).toBe(2)
    expect(store.windowStartOf('missing')).toBeUndefined()
    store.forget('s')
    expect(store.windowStartOf('s')).toBeUndefined()
  })

  it('lets a broken session file surface', async () => {
    const inner: SessionStore = { load: async () => { throw new Error('bad jsonl') }, append: async () => {} }
    const { store } = makeStore(inner, await dir())
    await expect(store.load('s')).rejects.toThrow('bad jsonl')
  })

it('keeps messages between the recorded coveredCount and the next user message', async () => {
    const d = await dir()
    const history = [user('a'), assistant('a0'), tool('t'), assistant('a1'), user('b'), assistant('b0')]
    const inner = new MemoryStore({ s: history })
    await writeFile(sidecarPath(d, 's'), JSON.stringify({ coveredCount: 2, summary: '旧', updatedAt: 1 }), 'utf8')
    const { store } = makeStore(inner, d, { window: 2 })

    const loaded = await store.load('s')

    // Nothing may vanish: the summary stands for [0,2), so [2,4) must still be sent.
    expect(loaded[0]?.content).toContain('旧')
    expect(loaded.slice(1)).toEqual([tool('t'), assistant('a1'), user('b'), assistant('b0')])
  })

  it('ignores a sidecar whose count is past the end and windows as usual', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b')]
    const inner = new MemoryStore({ s: history })
    await writeFile(sidecarPath(d, 's'), JSON.stringify({ coveredCount: 99, summary: '旧', updatedAt: 1 }), 'utf8')
    const { store } = makeStore(inner, d, { window: 2 })

    const loaded = await store.load('s')
    expect(loaded).toEqual(history.slice(-2))
    expect(loaded.some(message => message.content?.includes('旧') === true)).toBe(false)
  })

  it('ignores a sidecar whose summary is blank and windows as usual', async () => {
    const d = await dir()
    const history = [...turn('a'), ...turn('b')]
    const inner = new MemoryStore({ s: history })
    await writeFile(sidecarPath(d, 's'), JSON.stringify({ coveredCount: 3, summary: '', updatedAt: 1 }), 'utf8')
    const { store } = makeStore(inner, d, { window: 2 })

    expect(await store.load('s')).toEqual(history.slice(-2))
  })

  it('passes appends straight through', async () => {
    const inner = new MemoryStore()
    const { store } = makeStore(inner, await dir())
    await store.append('s', [user('a')])
    expect(await inner.load('s')).toEqual([user('a')])
  })
})

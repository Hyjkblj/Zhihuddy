import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LongTermMemory, MAX_MEMORY_ITEMS, parseItems } from '../../../src/service/memory/long-term.js'

async function pathIn(dirName = 'zh-memory-'): Promise<string> {
  return join(await mkdtemp(join(tmpdir(), dirName)), 'memory.json')
}

describe('parseItems', () => {
  it('reads a JSON array of strings', () => {
    expect(parseItems('["a","b"]')).toEqual(['a', 'b'])
  })

  it('reads an array wrapped in a json code fence', () => {
    expect(parseItems('\u0060\u0060\u0060json\n["a"]\n\u0060\u0060\u0060')).toEqual(['a'])
  })

  it('rejects an object, even one holding an array', () => {
    expect(parseItems('{"items":["a"]}')).toBeNull()
  })

  it('rejects an empty array', () => {
    expect(parseItems('[]')).toBeNull()
  })

  it('rejects text that is not JSON', () => {
    expect(parseItems('not json')).toBeNull()
  })

  it('rejects an array with a non-string element', () => {
    expect(parseItems('["a", 1]')).toBeNull()
    expect(parseItems('[null]')).toBeNull()
  })
})

describe('LongTermMemory', () => {
  it('writes what remember extracted and reads it back', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => ['用户是后端工程师', '用 Go'] })

    await memory.remember('我是后端工程师，用 Go', '好的')
    await memory.flush()

    expect(await memory.read()).toEqual(['用户是后端工程师', '用 Go'])
  })

  it('keeps the file readable as plain JSON', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => ['a'] })
    await memory.remember('x', 'y')
    await memory.flush()
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ items: ['a'] })
  })

  it('caps the list and drops blanks and exact duplicates', async () => {
    const path = await pathIn()
    const many = Array.from({ length: 40 }, (_, i) => `fact-${i}`)
    const memory = new LongTermMemory({ path, extract: async () => ['', 'a', 'a', ...many] })

    await memory.remember('x', 'y')
    await memory.flush()

    const items = await memory.read()
    expect(items).toHaveLength(MAX_MEMORY_ITEMS)
    expect(items).not.toContain('')
    expect(items.filter(item => item === 'a')).toHaveLength(1)
  })

  it('leaves the file alone when extraction throws', async () => {
    const path = await pathIn()
    await writeFile(path, JSON.stringify({ items: ['旧'] }), 'utf8')
    const memory = new LongTermMemory({ path, extract: async () => { throw new Error('model down') } })

    await expect(memory.remember('x', 'y')).resolves.toBeUndefined()
    await memory.flush()

    expect(await memory.read()).toEqual(['旧'])
  })

  it('leaves the file alone when extraction times out', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({
      path,
      extract: () => new Promise<string[]>(() => {}),
      timeoutMs: 20,
    })

    await memory.remember('x', 'y')
    await memory.flush()

    expect(await memory.read()).toEqual([])
  })

  it('leaves the file alone when extraction returns nothing usable', async () => {
    const path = await pathIn()
    await writeFile(path, JSON.stringify({ items: ['旧'] }), 'utf8')
    const memory = new LongTermMemory({ path, extract: async () => [] })

    await memory.remember('x', 'y')
    await memory.flush()

    expect(await memory.read()).toEqual(['旧'])
  })

  it('serialises read-modify-write so concurrent calls do not lose updates', async () => {
    const path = await pathIn()
    const seen: string[][] = []
    const memory = new LongTermMemory({
      path,
      extract: async (existing, userText) => {
        seen.push([...existing])
        return [...existing, userText]
      },
    })

    await Promise.all([memory.remember('a', ''), memory.remember('b', ''), memory.remember('c', '')])
    await memory.flush()

    expect(seen).toEqual([[], ['a'], ['a', 'b']])
    expect(await memory.read()).toEqual(['a', 'b', 'c'])
  })

  it('reflects new items in the prompt section, and nothing when empty', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => ['用户用 Go'] })

    expect(memory.section().content).toBe('')
    await memory.remember('x', 'y')
    await memory.flush()
    expect(memory.section().content).toContain('用户用 Go')
  })

  it('never throws from the prompt section, even for an unreadable path', () => {
    const memory = new LongTermMemory({ path: '/definitely/not/here/memory.json', extract: async () => [] })
    expect(memory.section().content).toBe('')
  })

  it('picks up a hand-edited file', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async existing => [...existing] })
    await writeFile(path, JSON.stringify({ items: ['手写的'] }), 'utf8')

    expect(await memory.read()).toEqual(['手写的'])
    expect(memory.section().content).toContain('手写的')
  })

  it('reads nothing from a broken or wrongly shaped file', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => [] })
    await writeFile(path, '{', 'utf8')
    expect(await memory.read()).toEqual([])
    await writeFile(path, JSON.stringify({ items: 'nope' }), 'utf8')
    expect(await memory.read()).toEqual([])
  })

  it('is empty after clear', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => ['a'] })
    await memory.remember('x', 'y')
    await memory.flush()

    await memory.clear()

    expect(await memory.read()).toEqual([])
    expect(memory.section().content).toBe('')
  })

  it('does not produce an unhandled rejection when extraction fails', async () => {
    const path = await pathIn()
    const rejections: unknown[] = []
    const listener = (reason: unknown): void => { rejections.push(reason) }
    process.on('unhandledRejection', listener)
    try {
      const memory = new LongTermMemory({ path, extract: async () => { throw new Error('boom') } })
      await memory.remember('x', 'y')
      await memory.flush()
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(rejections).toEqual([])
    } finally {
      process.off('unhandledRejection', listener)
    }
  })

it('shows new items through a section that was created before them', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => ['用户用 Go'] })
    const section = memory.section()

    expect(section.content).toBe('')
    await memory.remember('x', 'y')
    await memory.flush()

    expect(section.content).toContain('用户用 Go')
  })

  it('shows nothing through a section created before a clear', async () => {
    const path = await pathIn()
    const memory = new LongTermMemory({ path, extract: async () => ['a'] })
    const section = memory.section()
    await memory.remember('x', 'y')
    await memory.flush()

    await memory.clear()

    expect(section.content).toBe('')
  })

  it('does not call extract at all when there is nothing to learn from', async () => {
    const path = await pathIn()
    const extract = vi.fn(async () => ['a'])
    const memory = new LongTermMemory({ path, extract })
    await memory.remember('   ', '   ')
    await memory.flush()
    expect(extract).not.toHaveBeenCalled()
  })
})

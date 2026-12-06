import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonlSessionStore } from '../../../src/core/session/jsonl-session-store.js'

const temporaryDirectories: string[] = []

async function makeDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'moyin-session-test-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('JsonlSessionStore', () => {
  it('returns an empty history for a missing session', async () => {
    const store = new JsonlSessionStore(await makeDirectory())

    await expect(store.load('missing')).resolves.toEqual([])
  })

  it('appends and reloads messages in order', async () => {
    const store = new JsonlSessionStore(await makeDirectory())
    const messages = [
      { role: 'user' as const, content: 'hello' },
      { role: 'assistant' as const, content: 'hi' },
    ]

    await store.append('chat-1', messages)

    await expect(store.load('chat-1')).resolves.toEqual(messages)
  })

  it('keeps sessions separate and hashes path-like IDs into safe filenames', async () => {
    const directory = await makeDirectory()
    const store = new JsonlSessionStore(directory)
    const unsafeLookingId = '../../outside/session'
    const message = { role: 'user' as const, content: 'inside' }

    await store.append(unsafeLookingId, [message])

    expect(await store.load(unsafeLookingId)).toEqual([message])
    expect(await store.load('another-session')).toEqual([])
    const files = await readdir(directory)
    expect(files).toEqual([`${createHash('sha256').update(unsafeLookingId).digest('hex')}.jsonl`])
  })

  it('rejects empty, oversized, and NUL-containing session IDs', async () => {
    const store = new JsonlSessionStore(await makeDirectory())

    await expect(store.load('')).rejects.toThrow('session ID')
    await expect(store.load('x'.repeat(513))).rejects.toThrow('session ID')
    await expect(store.load('bad\u0000id')).rejects.toThrow('session ID')
  })

  it('reports the exact file and line for corrupt records', async () => {
    const directory = await makeDirectory()
    const store = new JsonlSessionStore(directory)
    const sessionId = 'corrupt-session'
    const filename = `${createHash('sha256').update(sessionId).digest('hex')}.jsonl`
    await writeFile(join(directory, filename), '{"role":"user","content":"ok"}\nnot-json\n')

    await expect(store.load(sessionId)).rejects.toThrow(new RegExp(`${filename}:2`))
  })

  it('rejects valid JSON that is not a supported chat message', async () => {
    const directory = await makeDirectory()
    const store = new JsonlSessionStore(directory)
    const sessionId = 'invalid-shape'
    const filename = `${createHash('sha256').update(sessionId).digest('hex')}.jsonl`
    await writeFile(join(directory, filename), '{"role":"system","content":42}\n')

    await expect(store.load(sessionId)).rejects.toThrow(new RegExp(`${filename}:1`))
  })
})

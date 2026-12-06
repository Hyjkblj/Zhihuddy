import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage } from '../../../src/core/llm/types.js'
import { sessionFilePath } from '../../../src/service/memory/paths.js'
import { trimSessionFile } from '../../../src/service/memory/observer-trim.js'

const user = (text: string): ChatMessage => ({ role: 'user', content: text })
const assistant = (text: string): ChatMessage => ({ role: 'assistant', content: text })

function turn(label: string): ChatMessage[] {
  return [user(`问${label}`), assistant(`答${label}`)]
}

async function dir(): Promise<string> {
  return await mkdtemp(join(tmpdir(), 'zh-trim-'))
}

async function writeSession(d: string, messages: readonly ChatMessage[]): Promise<void> {
  await writeFile(sessionFilePath(d, 'observer'), `${messages.map(m => JSON.stringify(m)).join('\n')}\n`, 'utf8')
}

async function readSession(d: string): Promise<ChatMessage[]> {
  const text = await readFile(sessionFilePath(d, 'observer'), 'utf8')
  const messages: ChatMessage[] = []
  for (const line of text.split('\n')) {
    if (line.length === 0) continue
    try {
      messages.push(JSON.parse(line) as ChatMessage)
    } catch {
      // A line the trim should have dropped; leaving it out here is what the assertion checks.
    }
  }
  return messages
}

describe('trimSessionFile', () => {
  it('keeps only the last turns and starts at a user message', async () => {
    const d = await dir()
    await writeSession(d, [...turn('1'), ...turn('2'), ...turn('3'), ...turn('4'), ...turn('5')])

    await trimSessionFile(d, 'observer', 3)

    const kept = await readSession(d)
    expect(kept).toEqual([...turn('3'), ...turn('4'), ...turn('5')])
    expect(kept[0]?.role).toBe('user')
  })

  it('keeps a whole turn when the cut falls inside it', async () => {
    const d = await dir()
    await writeSession(d, [user('a'), assistant('a1'), assistant('a2'), user('b'), assistant('b1')])

    await trimSessionFile(d, 'observer', 1)

    expect(await readSession(d)).toEqual([user('b'), assistant('b1')])
  })

  it('leaves a file with fewer turns than the limit alone', async () => {
    const d = await dir()
    const messages = [...turn('1'), ...turn('2')]
    await writeSession(d, messages)

    await trimSessionFile(d, 'observer', 3)

    expect(await readSession(d)).toEqual(messages)
  })

  it('replaces an existing file rather than appending to it', async () => {
    const d = await dir()
    await writeSession(d, [...turn('1'), ...turn('2'), ...turn('3')])

    await trimSessionFile(d, 'observer', 1)
    await trimSessionFile(d, 'observer', 1)

    expect(await readSession(d)).toEqual(turn('3'))
  })

  it('does not throw when the file does not exist', async () => {
    await expect(trimSessionFile(await dir(), 'observer', 3)).resolves.toBeUndefined()
  })

  it('does not throw on a broken line and keeps the readable ones', async () => {
    const d = await dir()
    const path = sessionFilePath(d, 'observer')
    await writeFile(path, `${JSON.stringify(user('a'))}\nnot json\n${JSON.stringify(assistant('a1'))}\n`, 'utf8')

    await expect(trimSessionFile(d, 'observer', 3)).resolves.toBeUndefined()

    expect(await readSession(d)).toEqual([user('a'), assistant('a1')])
  })

  it('does not throw when the directory does not exist', async () => {
    await expect(trimSessionFile(join(await dir(), 'nope'), 'observer', 3)).resolves.toBeUndefined()
  })

  it('leaves no temporary file behind', async () => {
    const d = await dir()
    await writeSession(d, [...turn('1'), ...turn('2'), ...turn('3')])

    await trimSessionFile(d, 'observer', 1)

    const { readdir } = await import('node:fs/promises')
    expect((await readdir(d)).filter(name => name.includes('tmp'))).toEqual([])
  })
})

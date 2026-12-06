import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sessionFilePath, sidecarPath } from '../../../src/service/memory/paths.js'
import {
  buildSummaryRequest,
  readSidecar,
  trimForSummary,
  writeSidecar,
} from '../../../src/service/memory/summarizer.js'

async function dir(): Promise<string> {
  return await mkdtemp(join(tmpdir(), 'zh-summary-'))
}

describe('sessionFilePath', () => {
  it('hashes a path-like id into a safe file name', () => {
    const path = sessionFilePath('/data/sessions', '../../outside/session')
    const expected = createHash('sha256').update('../../outside/session').digest('hex')
    expect(path).toBe(join('/data/sessions', `${expected}.jsonl`))
    expect(path.slice('/data/sessions/'.length)).not.toMatch(/[\\/]/u)
  })
})

describe('sidecarPath', () => {
  it('sits beside the session file with its own extension', () => {
    const session = sessionFilePath('/data/sessions', 'desktop')
    expect(sidecarPath('/data/sessions', 'desktop')).toBe(session.replace(/\.jsonl$/u, '.summary.json'))
  })
})

describe('readSidecar', () => {
  it('returns an empty sidecar when the file is missing', async () => {
    expect(await readSidecar(await dir(), 'desktop')).toEqual({ coveredCount: 0, summary: '', updatedAt: 0 })
  })

  it('returns an empty sidecar for broken JSON', async () => {
    const d = await dir()
    await writeFile(sidecarPath(d, 'desktop'), '{', 'utf8')
    expect(await readSidecar(d, 'desktop')).toEqual({ coveredCount: 0, summary: '', updatedAt: 0 })
  })

  it('reads a valid sidecar', async () => {
    const d = await dir()
    await writeFile(sidecarPath(d, 'desktop'), JSON.stringify({ coveredCount: 12, summary: '旧摘要', updatedAt: 99 }), 'utf8')
    expect(await readSidecar(d, 'desktop')).toEqual({ coveredCount: 12, summary: '旧摘要', updatedAt: 99 })
  })

  it('treats a negative or non-numeric coveredCount as zero', async () => {
    const d = await dir()
    for (const coveredCount of [-1, '12', null]) {
      await writeFile(sidecarPath(d, 'desktop'), JSON.stringify({ coveredCount, summary: 'x', updatedAt: 1 }), 'utf8')
      expect((await readSidecar(d, 'desktop')).coveredCount).toBe(0)
    }
  })

  it('treats a non-string summary as empty', async () => {
    const d = await dir()
    await writeFile(sidecarPath(d, 'desktop'), JSON.stringify({ coveredCount: 3, summary: 42, updatedAt: 1 }), 'utf8')
    expect((await readSidecar(d, 'desktop')).summary).toBe('')
  })
})

describe('writeSidecar', () => {
  it('writes a sidecar that reads back', async () => {
    const d = await dir()
    await writeSidecar(d, 'desktop', { coveredCount: 7, summary: '摘要', updatedAt: 1234 })
    expect(await readSidecar(d, 'desktop')).toEqual({ coveredCount: 7, summary: '摘要', updatedAt: 1234 })
  })

  it('does not throw when the directory does not exist', async () => {
    const missing = join(await dir(), 'nope')
    await expect(writeSidecar(missing, 'desktop', { coveredCount: 1, summary: 'x', updatedAt: 1 })).resolves.toBeUndefined()
  })
})

describe('trimForSummary', () => {
  it('cuts a long tool result down to the limit', () => {
    const [trimmed] = trimForSummary([{ role: 'tool', content: 'x'.repeat(8000), toolCallId: 'c1', name: 'zhihu_search' }])
    expect(trimmed?.role).toBe('tool')
    expect(trimmed?.content).toHaveLength(2000)
  })

  it('leaves user and assistant messages alone', () => {
    const messages = [
      { role: 'user' as const, content: 'y'.repeat(8000) },
      { role: 'assistant' as const, content: 'z'.repeat(8000), toolCalls: [{ id: 'c1', name: 'zhihu_search', arguments: '{}' }] },
    ]
    expect(trimForSummary(messages)).toEqual(messages)
  })

  it('does not mutate the input', () => {
    const original = { role: 'tool' as const, content: 'x'.repeat(8000), toolCallId: 'c1', name: 'zhihu_search' }
    trimForSummary([original])
    expect(original.content).toHaveLength(8000)
  })
})

describe('buildSummaryRequest', () => {
  const messages = [{ role: 'user' as const, content: '我问了什么' }]

  it('asks for facts and conclusions under 200 characters', () => {
    const request = buildSummaryRequest('', messages)
    const system = request[0]
    expect(system?.role).toBe('system')
    expect(system?.content).toContain('事实')
    expect(system?.content).toContain('结论')
    expect(system?.content).toContain('200')
  })

  it('omits the old summary when there is none', () => {
    const request = buildSummaryRequest('', messages)
    expect(request.some(message => message.content?.includes('旧摘要') === true)).toBe(false)
  })

  it('carries the old summary forward when there is one', () => {
    const request = buildSummaryRequest('之前聊过 Rust', messages)
    expect(request.some(message => message.content?.includes('之前聊过 Rust') === true)).toBe(true)
  })

  it('ends with the messages being summarised', () => {
    const request = buildSummaryRequest('', messages)
    expect(request.at(-1)).toEqual(messages[0])
  })
})

import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAppState, writeAppState } from '../../src/desktop/app-state.js'

function dir(): string {
  return mkdtempSync(join(tmpdir(), 'zh-app-state-'))
}

function write(dir: string, value: unknown): void {
  writeFileSync(join(dir, 'state.json'), typeof value === 'string' ? value : JSON.stringify(value), 'utf8')
}

describe('readAppState', () => {
  it('returns an empty state when the file is missing', () => {
    expect(readAppState(dir())).toEqual({})
  })

  it('returns an empty state for broken JSON', () => {
    const d = dir()
    write(d, '{')
    expect(readAppState(d)).toEqual({})
  })

  it('reads a valid state', () => {
    const d = dir()
    write(d, { sessionId: 'desktop-1', pet: { x: 120, bottomY: 900 } })
    expect(readAppState(d)).toEqual({ sessionId: 'desktop-1', pet: { x: 120, bottomY: 900 } })
  })

  it('drops pet when x is a string', () => {
    const d = dir()
    write(d, { sessionId: 'desktop-1', pet: { x: '120', bottomY: 900 } })
    expect(readAppState(d)).toEqual({ sessionId: 'desktop-1' })
  })

  it('drops pet when a coordinate is NaN or Infinity', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const d = dir()
      writeFileSync(join(d, 'state.json'), `{"pet":{"x":${bad === Number.NaN ? 'null' : '1e999'},"bottomY":900}}`, 'utf8')
      expect(readAppState(d)).toEqual({})
    }
  })

  it('drops pet when bottomY is missing', () => {
    const d = dir()
    write(d, { pet: { x: 120 } })
    expect(readAppState(d)).toEqual({})
  })

  it('drops a session id that is empty, too long, or contains NUL', () => {
    for (const bad of ['', 'x'.repeat(513), 'bad\u0000id']) {
      const d = dir()
      write(d, { sessionId: bad, pet: { x: 1, bottomY: 2 } })
      expect(readAppState(d)).toEqual({ pet: { x: 1, bottomY: 2 } })
    }
  })

  it('ignores a top-level array', () => {
    const d = dir()
    write(d, [1, 2])
    expect(readAppState(d)).toEqual({})
  })
})

describe('writeAppState', () => {
  it('writes a state that reads back', () => {
    const d = dir()
    writeAppState(d, { pet: { x: 10, bottomY: 20 } })
    expect(readAppState(d)).toEqual({ pet: { x: 10, bottomY: 20 } })
  })

  it('keeps the session id when only the pet is written', () => {
    const d = dir()
    writeAppState(d, { sessionId: 'desktop-1' })
    writeAppState(d, { pet: { x: 10, bottomY: 20 } })
    expect(readAppState(d)).toEqual({ sessionId: 'desktop-1', pet: { x: 10, bottomY: 20 } })
  })

  it('keeps the pet when only the session id is written', () => {
    const d = dir()
    writeAppState(d, { pet: { x: 10, bottomY: 20 } })
    writeAppState(d, { sessionId: 'desktop-2' })
    expect(readAppState(d)).toEqual({ sessionId: 'desktop-2', pet: { x: 10, bottomY: 20 } })
  })

  it('does not throw when the directory does not exist', () => {
    const missing = join(dir(), 'nope')
    expect(() => writeAppState(missing, { pet: { x: 1, bottomY: 2 } })).not.toThrow()
  })

  it('returns the merged state even when the write fails', () => {
    const missing = join(dir(), 'nope')
    expect(writeAppState(missing, { pet: { x: 1, bottomY: 2 } })).toEqual({ pet: { x: 1, bottomY: 2 } })
  })

  it('reports a failed write through onError', () => {
    const missing = join(dir(), 'nope')
    const errors: unknown[] = []
    writeAppState(missing, { pet: { x: 1, bottomY: 2 } }, error => { errors.push(error) })
    expect(errors).toHaveLength(1)
  })

  it('does not call onError when the write succeeds', () => {
    const errors: unknown[] = []
    writeAppState(dir(), { pet: { x: 1, bottomY: 2 } }, error => { errors.push(error) })
    expect(errors).toEqual([])
  })
})


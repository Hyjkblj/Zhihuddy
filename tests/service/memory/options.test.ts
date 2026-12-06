import { describe, expect, it } from 'vitest'
import { OBSERVER_SESSION, resolveMemoryOptions } from '../../../src/service/memory/options.js'

const DEFAULTS = { enabled: true, window: 40, compactBatch: 20, longTerm: true, observerTurns: 3 }

describe('resolveMemoryOptions', () => {
  it('uses the defaults when nothing is configured', () => {
    expect(resolveMemoryOptions(undefined)).toEqual(DEFAULTS)
    expect(resolveMemoryOptions({})).toEqual(DEFAULTS)
  })

  it('uses the defaults for anything that is not an object', () => {
    for (const raw of [null, 'memory', 42, true, [1, 2]]) {
      expect(resolveMemoryOptions(raw)).toEqual(DEFAULTS)
    }
  })

  it('honours an explicit false', () => {
    expect(resolveMemoryOptions({ enabled: false }).enabled).toBe(false)
    expect(resolveMemoryOptions({ longTerm: false }).longTerm).toBe(false)
  })

  it('honours valid numbers', () => {
    expect(resolveMemoryOptions({ window: 12, compactBatch: 5, observerTurns: 1 }))
      .toEqual({ ...DEFAULTS, window: 12, compactBatch: 5, observerTurns: 1 })
  })

  it('falls back when window is not a positive integer', () => {
    for (const window of [0, -1, 1.5, '40', null, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(resolveMemoryOptions({ window }).window).toBe(40)
    }
  })

  it('falls back when compactBatch is not a positive integer', () => {
    for (const compactBatch of [0, -5, 2.5, '20']) {
      expect(resolveMemoryOptions({ compactBatch }).compactBatch).toBe(20)
    }
  })

  it('falls back when observerTurns is not a positive integer', () => {
    for (const observerTurns of [0, -3, 1.2, '3']) {
      expect(resolveMemoryOptions({ observerTurns }).observerTurns).toBe(3)
    }
  })

  it('ignores unknown fields', () => {
    expect(resolveMemoryOptions({ nope: 1, window: 10 })).toEqual({ ...DEFAULTS, window: 10 })
  })

  it('ignores a non-boolean enabled or longTerm', () => {
    expect(resolveMemoryOptions({ enabled: 'yes', longTerm: 1 })).toEqual(DEFAULTS)
  })
})

describe('OBSERVER_SESSION', () => {
  it('is the fixed id the observer chats under', () => {
    expect(OBSERVER_SESSION).toBe('observer')
  })
})

import { describe, expect, it } from 'vitest'
import { SystemPromptBuilder } from '../../../src/core/system-prompt/builder.js'

describe('SystemPromptBuilder', () => {
  it('orders sections by ascending priority and preserves registration order for ties', () => {
    const builder = new SystemPromptBuilder()
    builder.add({ id: 'last', content: 'last', priority: 10 })
    builder.add({ id: 'first', content: 'first', priority: -1 })
    builder.add({ id: 'same-a', content: 'same A', priority: 2 })
    builder.add({ id: 'same-b', content: 'same B', priority: 2 })

    expect(builder.build()).toBe('first\nsame A\nsame B\nlast')
  })

  it('builds an empty prompt when no sections are registered', () => {
    expect(new SystemPromptBuilder().build()).toBe('')
  })

  it('rejects duplicate section IDs', () => {
    const builder = new SystemPromptBuilder()
    builder.add({ id: 'identity', content: 'first' })

    expect(() => builder.add({ id: 'identity', content: 'second' })).toThrow('identity')
  })
})

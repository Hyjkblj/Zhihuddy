import { describe, expect, it } from 'vitest'
import { DEFAULT_AGENT_PRESET } from '../../../src/core/preset/defaults.js'

describe('default agent preset', () => {
  it('uses the documented DeepSeek model and a bounded request count', () => {
    expect(DEFAULT_AGENT_PRESET.model).toBe('deepseek-v4-flash')
    expect(DEFAULT_AGENT_PRESET.baseUrl).toBe('https://api.deepseek.com')
    expect(DEFAULT_AGENT_PRESET.maxSteps).toBe(8)
  })
})

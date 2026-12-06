import { describe, expect, it } from 'vitest'
import { createAgentScope } from '../../../src/core/scope/context.js'

describe('AgentScope', () => {
  it('carries the session identity and cancellation signal for one run', () => {
    const controller = new AbortController()
    const scope = createAgentScope('chat-1', controller.signal)

    expect(scope.sessionId).toBe('chat-1')
    expect(scope.signal).toBe(controller.signal)
  })
})

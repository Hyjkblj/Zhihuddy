import { describe, expect, it } from 'vitest'
import { runAgentLoop, MaxStepsExceededError } from '../../../src/core/agent-loop/run-agent-loop.js'
import type { LlmProvider } from '../../../src/core/llm/provider.js'
import type { AssistantMessage, ChatMessage } from '../../../src/core/llm/types.js'
import { ToolRegistry } from '../../../src/core/tools/registry.js'

const scope = { sessionId: 'loop-test', signal: new AbortController().signal }

function providerFrom(...responses: AssistantMessage[]): LlmProvider & { requests: ChatMessage[][] } {
  const requests: ChatMessage[][] = []
  let index = 0
  return {
    requests,
    async complete(request) {
      requests.push([...request.messages])
      const response = responses[index]
      index += 1
      if (response === undefined) throw new Error('fake provider ran out of responses')
      return response
    },
  }
}

describe('runAgentLoop', () => {
  it('returns a final assistant response and records the assistant message', async () => {
    const provider = providerFrom({ role: 'assistant', content: 'done' })
    const messages: ChatMessage[] = [{ role: 'user', content: 'hello' }]
    const recorded: ChatMessage[] = []
    const registry = new ToolRegistry()

    await expect(runAgentLoop({
      provider, tools: registry, messages, model: 'test-model', maxSteps: 3, scope,
      onMessage: message => { recorded.push(message); messages.push(message) },
    })).resolves.toEqual({ finalResponse: 'done', steps: 1, finishReason: 'completed' })
    expect(recorded).toEqual([{ role: 'assistant', content: 'done' }])
  })

  it('executes tool calls, appends results, and continues to the final answer', async () => {
    const provider = providerFrom(
      { role: 'assistant', content: null, toolCalls: [{ id: 'call-1', name: 'add', arguments: '{"left":2,"right":5}' }] },
      { role: 'assistant', content: '7' },
    )
    const messages: ChatMessage[] = [{ role: 'user', content: 'add them' }]
    const registry = new ToolRegistry()
    registry.register({
      name: 'add', description: 'Add numbers', parameters: { type: 'object' },
      parseArguments: raw => JSON.parse(raw) as { left: number; right: number },
      execute: input => input.left + input.right,
    })

    const result = await runAgentLoop({
      provider, tools: registry, messages, model: 'test-model', maxSteps: 3, scope,
      onMessage: message => { messages.push(message) },
    })

    expect(result).toEqual({ finalResponse: '7', steps: 2, finishReason: 'completed' })
    expect(messages).toEqual([
      { role: 'user', content: 'add them' },
      { role: 'assistant', content: null, toolCalls: [{ id: 'call-1', name: 'add', arguments: '{"left":2,"right":5}' }] },
      { role: 'tool', content: '7', toolCallId: 'call-1', name: 'add' },
      { role: 'assistant', content: '7' },
    ])
  })

  it('finishes at the model-request bound after resolving the final tool calls', async () => {
    const provider = providerFrom({
      role: 'assistant', content: null,
      toolCalls: [{ id: 'call-1', name: 'noop', arguments: '{}' }],
    })
    const messages: ChatMessage[] = [{ role: 'user', content: 'work' }]
    const registry = new ToolRegistry()
    registry.register({
      name: 'noop', description: 'No-op', parameters: { type: 'object' },
      parseArguments: () => ({}), execute: () => 'complete',
    })

    await expect(runAgentLoop({
      provider, tools: registry, messages, model: 'test-model', maxSteps: 1, scope,
      onMessage: message => { messages.push(message) },
    })).resolves.toEqual({ finalResponse: '', steps: 1, finishReason: 'max_steps' })
    expect(messages.at(-1)).toEqual({ role: 'tool', content: '"complete"', toolCallId: 'call-1', name: 'noop' })
  })

  it('rejects an invalid step limit and aborts before another provider request', async () => {
    const provider = providerFrom({ role: 'assistant', content: 'never' })
    const controller = new AbortController()
    controller.abort(new Error('cancelled'))
    const registry = new ToolRegistry()

    await expect(runAgentLoop({
      provider, tools: registry, messages: [{ role: 'user', content: 'stop' }], model: 'test-model', maxSteps: 0,
      scope: { sessionId: 'loop-test', signal: new AbortController().signal }, onMessage: () => {},
    })).rejects.toBeInstanceOf(MaxStepsExceededError)
    await expect(runAgentLoop({
      provider, tools: registry, messages: [{ role: 'user', content: 'stop' }], model: 'test-model', maxSteps: 2,
      scope: { sessionId: 'loop-test', signal: controller.signal }, onMessage: () => {},
    })).rejects.toThrow('cancelled')
  })

  it('closes returned tool calls when cancellation arrives before execution', async () => {
    const controller = new AbortController()
    const provider: LlmProvider = {
      async complete() {
        controller.abort(new Error('cancelled'))
        return {
          role: 'assistant', content: null,
          toolCalls: [{ id: 'call-1', name: 'noop', arguments: '{}' }],
        }
      },
    }
    const toolCalls: string[] = []
    const registry = new ToolRegistry()
    registry.register({
      name: 'noop', description: 'No-op', parameters: { type: 'object' },
      parseArguments: () => ({}), execute: () => { toolCalls.push('run') },
    })
    const recorded: ChatMessage[] = []

    await expect(runAgentLoop({
      provider, tools: registry, messages: [{ role: 'user', content: 'run' }], model: 'test-model', maxSteps: 2,
      scope: { sessionId: 'cancelled', signal: controller.signal },
      onMessage: message => { recorded.push(message) },
    })).rejects.toThrow('cancelled')
    expect(toolCalls).toEqual([])
    expect(recorded.at(-1)).toEqual({
      role: 'tool', content: '{"error":"Tool was not started because the run was cancelled"}',
      toolCallId: 'call-1', name: 'noop',
    })
  })

  it('records an unknown tool outcome before propagating cancellation during execution', async () => {
    const controller = new AbortController()
    const provider = providerFrom({
      role: 'assistant', content: null,
      toolCalls: [{ id: 'call-1', name: 'write', arguments: '{}' }],
    })
    const registry = new ToolRegistry()
    registry.register({
      name: 'write', description: 'Write data', parameters: { type: 'object' },
      parseArguments: () => ({}),
      execute: () => {
        controller.abort(new Error('cancelled'))
        throw new Error('partially completed')
      },
    })
    const recorded: ChatMessage[] = []

    await expect(runAgentLoop({
      provider, tools: registry, messages: [{ role: 'user', content: 'write' }], model: 'test-model', maxSteps: 2,
      scope: { sessionId: 'cancelled', signal: controller.signal },
      onMessage: message => { recorded.push(message) },
    })).rejects.toThrow('cancelled')
    expect(recorded.at(-1)).toEqual({
      role: 'tool', content: '{"error":"Tool outcome may be incomplete after cancellation"}',
      toolCallId: 'call-1', name: 'write',
    })
  })
})

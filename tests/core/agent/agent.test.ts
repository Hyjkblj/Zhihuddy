import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Agent, SessionBusyError } from '../../../src/core/agent/agent.js'
import { SystemPromptBuilder } from '../../../src/core/system-prompt/builder.js'
import { JsonlSessionStore } from '../../../src/core/session/jsonl-session-store.js'
import { ToolRegistry } from '../../../src/core/tools/registry.js'
import type { LlmProvider } from '../../../src/core/llm/provider.js'

async function makeAgent(
  responses: Array<{ role: 'assistant'; content: string | null }>,
  delay = 0,
  existingDirectory?: string,
) {
  const directory = existingDirectory ?? await mkdtemp(join(tmpdir(), 'agent-core-test-'))
  const calls: unknown[] = []
  let index = 0
  const provider: LlmProvider = {
    async complete(request) {
      calls.push(request)
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
      const response = responses[index]
      index += 1
      if (response === undefined) throw new Error('provider exhausted')
      return response
    },
  }
  const prompt = new SystemPromptBuilder()
  prompt.add({ id: 'base', content: 'You are a test agent.' })
  return {
    directory,
    calls,
    agent: new Agent({
      provider,
      store: new JsonlSessionStore(join(directory, 'sessions')),
      tools: new ToolRegistry(),
      systemPrompt: prompt,
      model: 'test-model',
      maxSteps: 3,
    }),
  }
}

describe('Agent', () => {
  it('runs a prompt and reuses persisted history across Agent instances', async () => {
    const first = await makeAgent([{ role: 'assistant', content: 'first' }])
    await expect(first.agent.run('hello', { sessionId: 'chat-1' })).resolves.toMatchObject({
      sessionId: 'chat-1', finalResponse: 'first', steps: 1, finishReason: 'completed',
    })
    const second = await makeAgent([{ role: 'assistant', content: 'second' }], 0, first.directory)
    await expect(second.agent.run('continue', { sessionId: 'chat-1' })).resolves.toMatchObject({
      sessionId: 'chat-1', finalResponse: 'second', steps: 1,
    })
    const request = second.calls[0] as { messages: Array<{ role: string; content: string | null }> }
    expect(request.messages.map(message => message.content)).toEqual([
      'You are a test agent.', 'hello', 'first', 'continue', 'second',
    ])
    await rm(second.directory, { recursive: true, force: true })
  })

  it('generates a session ID when one is not supplied and rejects same-session concurrency', async () => {
    const setup = await makeAgent([{ role: 'assistant', content: 'done' }, { role: 'assistant', content: 'later' }], 30)
    const running = setup.agent.run('first', { sessionId: 'same' })
    await expect(setup.agent.run('second', { sessionId: 'same' })).rejects.toBeInstanceOf(SessionBusyError)
    await running
    await expect(setup.agent.run('third')).resolves.toMatchObject({ finalResponse: 'later' })
    await rm(setup.directory, { recursive: true, force: true })
  })
})

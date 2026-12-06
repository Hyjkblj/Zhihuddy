import { describe, expect, it, vi } from 'vitest'
import { DeepSeekProvider, ProviderError } from '../../../src/core/llm/deepseek-provider.js'
import type { LlmRequest } from '../../../src/core/llm/provider.js'

const request: LlmRequest = {
  model: 'deepseek-v4-flash',
  messages: [{ role: 'user', content: 'say hi' }],
  tools: [],
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('DeepSeekProvider', () => {
  it('sends an OpenAI-compatible text request and maps the assistant response', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      choices: [{ message: { role: 'assistant', content: 'hello' } }],
    }))
    const provider = new DeepSeekProvider({ apiKey: 'test-key', fetchImpl })

    await expect(provider.complete(request)).resolves.toEqual({ role: 'assistant', content: 'hello' })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe('https://api.deepseek.com/chat/completions')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key')
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'deepseek-v4-flash',
      messages: [{ role: 'user', content: 'say hi' }],
    })
  })

  it('maps tool schemas and assistant tool calls', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      choices: [{
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [{
            id: 'call-1',
            type: 'function',
            function: { name: 'clock', arguments: '{"zone":"UTC"}' },
          }],
        },
      }],
    }))
    const provider = new DeepSeekProvider({ apiKey: 'test-key', fetchImpl })
    const toolDefinition = {
      type: 'function' as const,
      function: { name: 'clock', description: 'Read time', parameters: { type: 'object' } },
    }

    await expect(provider.complete({ ...request, tools: [toolDefinition] })).resolves.toEqual({
      role: 'assistant',
      content: null,
      toolCalls: [{ id: 'call-1', name: 'clock', arguments: '{"zone":"UTC"}' }],
    })
    const [, init] = fetchImpl.mock.calls[0]!
    expect(JSON.parse(String(init?.body))).toMatchObject({ tools: [toolDefinition] })
  })

  it('forwards the cancellation signal to fetch', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      choices: [{ message: { role: 'assistant', content: 'ok' } }],
    }))
    const provider = new DeepSeekProvider({ apiKey: 'test-key', fetchImpl })
    const controller = new AbortController()

    await provider.complete(request, { signal: controller.signal })

    const [, init] = fetchImpl.mock.calls[0]!
    expect(init?.signal).toBe(controller.signal)
  })

  it('rejects malformed JSON and malformed response shapes', async () => {
    const malformedJsonFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('{', { status: 200 }))
    await expect(new DeepSeekProvider({ apiKey: 'test-key', fetchImpl: malformedJsonFetch }).complete(request))
      .rejects.toThrow('malformed JSON')

    const malformedShapeFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ choices: [] }))
    await expect(new DeepSeekProvider({ apiKey: 'test-key', fetchImpl: malformedShapeFetch }).complete(request))
      .rejects.toThrow('malformed response')
  })

  it('reports non-success HTTP status without including credentials', async () => {
    const apiKey = 'secret-value'
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('private server details', { status: 401 }))
    const provider = new DeepSeekProvider({ apiKey, fetchImpl })

    const failure = provider.complete(request)
    await expect(failure).rejects.toBeInstanceOf(ProviderError)
    await expect(failure).rejects.toThrow('401')
    await expect(failure).rejects.not.toThrow(apiKey)
  })

  it('rejects an empty API key before sending a request', async () => {
    const fetchImpl = vi.fn<typeof fetch>()

    expect(() => new DeepSeekProvider({ apiKey: '', fetchImpl })).toThrow('API key')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

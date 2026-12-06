import { describe, expect, it, vi } from 'vitest'
import { createChatHandler } from '../../src/desktop/chat-handler.js'
import type { ChatService } from '../../src/desktop/chat-handler.js'

function service(overrides: Partial<ChatService> = {}): ChatService {
  return {
    chat: vi.fn(async () => ({ reply: 'hi', steps: 1, finishReason: 'completed' as const })),
    ...overrides,
  }
}

describe('createChatHandler', () => {
  it('rejects a blank prompt without calling the service', async () => {
    const chat = vi.fn()
    const handler = createChatHandler({ service: { chat }, emit: vi.fn() })
    await expect(handler('   ')).resolves.toEqual({ ok: false, message: '说点什么吧' })
    expect(chat).not.toHaveBeenCalled()
  })

  it('returns the reply and forwards pet states', async () => {
    const emit = vi.fn()
    const chat = vi.fn(async (_text, options) => {
      options.onState('thinking')
      options.onState('speaking')
      return { reply: '答案', steps: 2, finishReason: 'completed' as const }
    })
    const handler = createChatHandler({ service: { chat }, emit })

    await expect(handler('你好')).resolves.toEqual({
      ok: true, reply: '答案', steps: 2, finishReason: 'completed',
    })
    expect(emit.mock.calls).toEqual([['thinking'], ['speaking']])
  })

  it('never rejects when the service throws', async () => {
    const handler = createChatHandler({
      service: { chat: async () => { throw new Error('网络炸了') } },
      emit: vi.fn(),
    })
    await expect(handler('你好')).resolves.toEqual({ ok: false, message: '网络炸了' })
  })

  it('turns a busy run into a readable message instead of an error', async () => {
    const handler = createChatHandler({
      service: { chat: async () => ({ reply: '', steps: 0, finishReason: 'busy' as const }) },
      emit: vi.fn(),
    })
    const outcome = await handler('你好')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) throw new Error('unreachable')
    expect(outcome.reply).toContain('稍等')
  })

  it('turns a cancelled run into an empty successful reply', async () => {
    const handler = createChatHandler({
      service: { chat: async () => ({ reply: '', steps: 0, finishReason: 'cancelled' as const }) },
      emit: vi.fn(),
    })
    await expect(handler('你好')).resolves.toEqual({
      ok: true, reply: '', steps: 0, finishReason: 'cancelled',
    })
  })

  it('passes a session id through to the service', async () => {
    const chat = vi.fn<ChatService['chat']>(async () => ({ reply: 'ok', steps: 1, finishReason: 'completed' as const }))
    const handler = createChatHandler({ service: { chat }, emit: vi.fn(), sessionId: 'observer' })

    await handler('你好')

    expect(chat.mock.calls[0]?.[1]).toMatchObject({ sessionId: 'observer' })
  })

  it('sends no session id when none is configured', async () => {
    const chat = vi.fn<ChatService['chat']>(async () => ({ reply: 'ok', steps: 1, finishReason: 'completed' as const }))
    const handler = createChatHandler({ service: { chat }, emit: vi.fn() })

    await handler('你好')

    expect(chat.mock.calls[0]?.[1]).not.toHaveProperty('sessionId')
  })
})

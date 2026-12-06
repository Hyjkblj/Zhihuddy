import type { ChatOutcome, ChatResult, PetState } from './ipc-contract.js'

export interface ChatService {
  chat(text: string, options: { onState(state: PetState): void; sessionId?: string }): Promise<ChatResult>
}

export interface ChatHandlerDeps {
  service: ChatService
  emit(state: PetState): void
  /** Which session this handler's chats belong to; omitted means the service's own default. */
  sessionId?: string
}

const BUSY_MESSAGE = '还在回答上一个问题，稍等一下'

/**
 * Wraps the service for `ipcMain.handle`. It must never reject: an unhandled
 * rejection inside an IPC handler takes down the main process.
 */
export function createChatHandler(deps: ChatHandlerDeps): (text: string) => Promise<ChatOutcome> {
  return async (text: string): Promise<ChatOutcome> => {
    if (typeof text !== 'string' || text.trim().length === 0) {
      return { ok: false, message: '说点什么吧' }
    }
    try {
      const result = await deps.service.chat(text, {
        onState: state => deps.emit(state),
        ...(deps.sessionId === undefined ? {} : { sessionId: deps.sessionId }),
      })
      if (result.finishReason === 'busy') {
        return { ok: true, reply: BUSY_MESSAGE, steps: 0, finishReason: 'busy' }
      }
      if (result.finishReason === 'cancelled') {
        return { ok: true, reply: '', steps: result.steps, finishReason: 'cancelled' }
      }
      return { ok: true, reply: result.reply, steps: result.steps, finishReason: result.finishReason }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }
}

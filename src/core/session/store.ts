import type { ChatMessage } from '../llm/types.js'

export interface SessionStore {
  load(sessionId: string): Promise<ChatMessage[]>
  append(sessionId: string, messages: readonly ChatMessage[]): Promise<void>
}

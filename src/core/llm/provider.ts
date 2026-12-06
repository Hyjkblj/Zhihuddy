import type { AssistantMessage, ChatMessage } from './types.js'
import type { ToolDefinition } from '../tools/registry.js'

export interface LlmRequest {
  model: string
  messages: readonly ChatMessage[]
  tools: readonly ToolDefinition[]
}

export interface LlmRequestOptions {
  signal?: AbortSignal
}

export interface LlmProvider {
  complete(request: LlmRequest, options?: LlmRequestOptions): Promise<AssistantMessage>
}

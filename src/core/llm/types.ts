export interface ToolCall {
  id: string
  name: string
  arguments: string
}

export interface SystemMessage {
  role: 'system'
  content: string
}

export interface UserMessage {
  role: 'user'
  content: string
}

export interface AssistantMessage {
  role: 'assistant'
  content: string | null
  toolCalls?: ToolCall[]
}

export interface ToolMessage {
  role: 'tool'
  content: string
  toolCallId: string
  name: string
}

export type ChatMessage = SystemMessage | UserMessage | AssistantMessage | ToolMessage

export function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Record<string, unknown>

  if (message.role === 'system' || message.role === 'user') {
    return typeof message.content === 'string'
  }

  if (message.role === 'assistant') {
    if (message.content !== null && typeof message.content !== 'string') return false
    if (message.toolCalls === undefined) return true
    return Array.isArray(message.toolCalls) && message.toolCalls.every(isToolCall)
  }

  if (message.role === 'tool') {
    return typeof message.content === 'string'
      && typeof message.toolCallId === 'string'
      && typeof message.name === 'string'
  }

  return false
}

function isToolCall(value: unknown): value is ToolCall {
  if (typeof value !== 'object' || value === null) return false
  const call = value as Record<string, unknown>
  return typeof call.id === 'string'
    && typeof call.name === 'string'
    && typeof call.arguments === 'string'
}

export interface AgentScope {
  sessionId: string
  signal: AbortSignal
}

export function createAgentScope(sessionId: string, signal: AbortSignal): AgentScope {
  return { sessionId, signal }
}

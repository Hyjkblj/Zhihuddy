import { randomUUID } from 'node:crypto'
import type { AgentLoopResult } from '../agent-loop/run-agent-loop.js'
import { runAgentLoop } from '../agent-loop/run-agent-loop.js'
import type { LlmProvider } from '../llm/provider.js'
import type { ChatMessage } from '../llm/types.js'
import { createAgentScope } from '../scope/context.js'
import type { SessionStore } from '../session/store.js'
import type { SystemPromptBuilder } from '../system-prompt/builder.js'
import type { ToolRegistry } from '../tools/registry.js'

export interface AgentOptions {
  provider: LlmProvider
  store: SessionStore
  tools: ToolRegistry
  systemPrompt: SystemPromptBuilder
  model: string
  maxSteps: number
}

export interface AgentRunOptions {
  sessionId?: string
  signal?: AbortSignal
}

export interface AgentResult extends AgentLoopResult {
  sessionId: string
}

export class SessionBusyError extends Error {
  constructor(sessionId: string) {
    super(`Session ${sessionId} is already running`)
    this.name = 'SessionBusyError'
  }
}

export class Agent {
  private readonly running = new Set<string>()

  constructor(private readonly options: AgentOptions) {}

  async run(input: string, runOptions: AgentRunOptions = {}): Promise<AgentResult> {
    if (input.trim().length === 0) throw new TypeError('Agent input cannot be empty')
    const sessionId = runOptions.sessionId ?? randomUUID()
    if (this.running.has(sessionId)) throw new SessionBusyError(sessionId)
    this.running.add(sessionId)

    try {
      const signal = runOptions.signal ?? new AbortController().signal
      const history = (await this.options.store.load(sessionId)).filter(message => message.role !== 'system')
      const system: ChatMessage = { role: 'system', content: this.options.systemPrompt.build() }
      const messages: ChatMessage[] = [system, ...history, { role: 'user', content: input }]
      const userMessage: ChatMessage = { role: 'user', content: input }
      await this.options.store.append(sessionId, [userMessage])
      const result = await runAgentLoop({
        provider: this.options.provider,
        tools: this.options.tools,
        messages,
        model: this.options.model,
        maxSteps: this.options.maxSteps,
        scope: createAgentScope(sessionId, signal),
        onMessage: message => this.options.store.append(sessionId, [message]),
      })
      return { sessionId, ...result }
    } finally {
      this.running.delete(sessionId)
    }
  }
}

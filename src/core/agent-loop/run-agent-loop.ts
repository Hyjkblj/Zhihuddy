import type { AgentScope } from '../scope/context.js'
import type { LlmProvider } from '../llm/provider.js'
import type { ChatMessage } from '../llm/types.js'
import type { ToolRegistry } from '../tools/registry.js'

export interface AgentLoopOptions {
  provider: LlmProvider
  tools: ToolRegistry
  messages: ChatMessage[]
  model: string
  maxSteps: number
  scope: AgentScope
  onMessage(message: ChatMessage): void | Promise<void>
}

export interface AgentLoopResult {
  finalResponse: string
  steps: number
  finishReason: 'completed' | 'max_steps'
}

export class MaxStepsExceededError extends Error {
  constructor() {
    super('Agent loop requires at least one model step')
    this.name = 'MaxStepsExceededError'
  }
}

export async function runAgentLoop(options: AgentLoopOptions): Promise<AgentLoopResult> {
  if (!Number.isInteger(options.maxSteps) || options.maxSteps < 1) {
    throw new MaxStepsExceededError()
  }

  const conversation = [...options.messages]
  for (let step = 1; step <= options.maxSteps; step += 1) {
    options.scope.signal.throwIfAborted()
    const assistant = await options.provider.complete({
      model: options.model,
      messages: conversation,
      tools: options.tools.listDefinitions(),
    }, { signal: options.scope.signal })
    conversation.push(assistant)
    await options.onMessage(assistant)

    if (assistant.toolCalls === undefined || assistant.toolCalls.length === 0) {
      return {
        finalResponse: assistant.content ?? '',
        steps: step,
        finishReason: 'completed',
      }
    }

    for (const call of assistant.toolCalls) {
      let content: string
      if (options.scope.signal.aborted) {
        content = JSON.stringify({ error: 'Tool was not started because the run was cancelled' })
      } else {
        try {
          content = await options.tools.execute(call, options.scope)
        } catch {
          content = JSON.stringify({
            error: options.scope.signal.aborted
              ? 'Tool outcome may be incomplete after cancellation'
              : 'Tool execution failed',
          })
        }
      }
      const toolMessage = {
        role: 'tool' as const,
        content,
        toolCallId: call.id,
        name: call.name,
      }
      conversation.push(toolMessage)
      await options.onMessage(toolMessage)
    }

    options.scope.signal.throwIfAborted()

    if (step === options.maxSteps) {
      return { finalResponse: assistant.content ?? '', steps: step, finishReason: 'max_steps' }
    }
  }

  throw new MaxStepsExceededError()
}

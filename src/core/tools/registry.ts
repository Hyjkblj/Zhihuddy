import type { AgentScope } from '../scope/context.js'
import type { ToolCall } from '../llm/types.js'

export interface ToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface AgentTool<Input = unknown> {
  name: string
  description: string
  parameters: Record<string, unknown>
  parseArguments(raw: string): Input
  execute(input: Input, scope: AgentScope): unknown | Promise<unknown>
}

export class ToolRegistry {
  private readonly tools = new Map<string, AgentTool<never>>()

  register<Input>(tool: AgentTool<Input>): void {
    if (!/^[a-zA-Z0-9_-]{1,64}$/u.test(tool.name)) {
      throw new TypeError(`Invalid tool name: ${tool.name}`)
    }
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool ${tool.name} is already registered`)
    }
    this.tools.set(tool.name, tool as AgentTool<never>)
  }

  listDefinitions(): ToolDefinition[] {
    return [...this.tools.values()].map(tool => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }))
  }

  async execute(call: ToolCall, scope: AgentScope): Promise<string> {
    const tool = this.tools.get(call.name)
    if (tool === undefined) throw new Error(`Unknown tool: ${call.name}`)
    scope.signal.throwIfAborted()

    let input: never
    try {
      input = tool.parseArguments(call.arguments) as never
    } catch (error) {
      throw new Error(`Invalid arguments for tool ${call.name}`, { cause: error })
    }

    const result = await tool.execute(input, scope)
    let serialized: string | undefined
    try {
      serialized = JSON.stringify(result)
    } catch (error) {
      throw new TypeError(`Tool ${call.name} returned a value that is not JSON-serializable`, { cause: error })
    }
    if (serialized === undefined) {
      throw new TypeError(`Tool ${call.name} returned a value that is not JSON-serializable`)
    }
    return serialized
  }
}

import type { AgentTool, ToolRegistry } from '../../core/tools/registry.js'
import type { AgentScope } from '../../core/scope/context.js'
import type { McpToolDescriptor, MediaToolResult } from './mcp-client.js'

/** The subset of `MediaUploadClient` the tool layer needs; lets tests pass a fake. */
export interface MediaToolSource {
  listTools(): Promise<McpToolDescriptor[]>
  callTool(name: string, args: Record<string, unknown>): Promise<MediaToolResult>
}

function asObject(raw: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError('Arguments must be a JSON object')
  }
  return parsed as Record<string, unknown>
}

/**
 * Builds one agent tool per tool the official MCP server advertises, so the
 * schemas always match the installed uploader version instead of a local copy.
 */
export async function createMediaTools(source: MediaToolSource): Promise<AgentTool<Record<string, unknown>>[]> {
  const descriptors = await source.listTools()
  return descriptors.map(descriptor => ({
    name: descriptor.name,
    description: descriptor.description,
    parameters: descriptor.inputSchema,
    parseArguments: asObject,
    execute(input: Record<string, unknown>, _scope: AgentScope): Promise<MediaToolResult> {
      return source.callTool(descriptor.name, input)
    },
  }))
}

export async function registerMediaTools(registry: ToolRegistry, source: MediaToolSource): Promise<void> {
  for (const tool of await createMediaTools(source)) registry.register(tool)
}

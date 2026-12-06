import { describe, expect, it, vi } from 'vitest'
import { ToolRegistry } from '../../../src/core/tools/registry.js'

const scope = { sessionId: 'chat-1', signal: new AbortController().signal }

function makeTool(overrides: Partial<Parameters<ToolRegistry['register']>[0]> = {}) {
  return {
    name: 'add',
    description: 'Add two numbers',
    parameters: {
      type: 'object',
      properties: { left: { type: 'number' }, right: { type: 'number' } },
      required: ['left', 'right'],
    },
    parseArguments: (raw: string) => JSON.parse(raw) as { left: number; right: number },
    execute: vi.fn(({ left, right }: { left: number; right: number }) => left + right),
    ...overrides,
  }
}

describe('ToolRegistry', () => {
  it('registers tool schemas and executes parsed arguments', async () => {
    const registry = new ToolRegistry()
    const tool = makeTool()
    registry.register(tool)

    expect(registry.listDefinitions()).toEqual([{
      type: 'function',
      function: { name: 'add', description: 'Add two numbers', parameters: tool.parameters },
    }])
    await expect(registry.execute({ id: 'call-1', name: 'add', arguments: '{"left":2,"right":5}' }, scope))
      .resolves.toBe('7')
    expect(tool.execute).toHaveBeenCalledWith({ left: 2, right: 5 }, scope)
  })

  it('rejects duplicate and malformed tool names', () => {
    const registry = new ToolRegistry()
    registry.register(makeTool())
    expect(() => registry.register(makeTool())).toThrow('already registered')
    expect(() => registry.register(makeTool({ name: 'bad name' }))).toThrow('tool name')
  })

  it('rejects invalid JSON arguments and unknown tools', async () => {
    const registry = new ToolRegistry()
    registry.register(makeTool())
    await expect(registry.execute({ id: 'call-1', name: 'add', arguments: '{' }, scope)).rejects.toThrow('add')
    await expect(registry.execute({ id: 'call-2', name: 'missing', arguments: '{}' }, scope)).rejects.toThrow('missing')
  })

  it('serializes structured results and rejects values JSON cannot represent', async () => {
    const registry = new ToolRegistry()
    registry.register(makeTool({ execute: () => ({ sum: 7 }) }))
    await expect(registry.execute({ id: 'call-1', name: 'add', arguments: '{}' }, scope)).resolves.toBe('{"sum":7}')

    const invalid = new ToolRegistry()
    invalid.register(makeTool({ execute: () => BigInt(1) }))
    await expect(invalid.execute({ id: 'call-2', name: 'add', arguments: '{}' }, scope)).rejects.toThrow('JSON-serializable')
  })

  it('stops tool execution when the run has been aborted', async () => {
    const registry = new ToolRegistry()
    const tool = makeTool()
    registry.register(tool)
    const controller = new AbortController()
    controller.abort(new Error('cancelled'))

    await expect(registry.execute({ id: 'call-1', name: 'add', arguments: '{}' }, {
      sessionId: 'chat-1', signal: controller.signal,
    })).rejects.toThrow('cancelled')
    expect(tool.execute).not.toHaveBeenCalled()
  })
})

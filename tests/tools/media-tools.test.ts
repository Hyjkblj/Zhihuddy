import { describe, expect, it, vi } from 'vitest'
import { ToolRegistry } from '../../src/core/tools/registry.js'
import { createMediaTools, registerMediaTools } from '../../src/tools/media/tools.js'
import type { McpToolDescriptor, MediaToolResult } from '../../src/tools/media/mcp-client.js'

const scope = { sessionId: 'chat-1', signal: new AbortController().signal }

const descriptors: McpToolDescriptor[] = [
  {
    name: 'upload_image',
    description: '上传图片文件到知乎图片服务',
    inputSchema: {
      type: 'object',
      properties: { file_path: { type: 'string' }, scene_name: { type: 'string' } },
      required: ['scene_name'],
    },
  },
  {
    name: 'upload_object',
    description: '上传任意静态文件到知乎云',
    inputSchema: {
      type: 'object',
      properties: { file_path: { type: 'string' }, scene_name: { type: 'string' }, template_name: { type: 'string' } },
      required: ['scene_name', 'template_name'],
    },
  },
]

function makeSource(result: MediaToolResult = { ok: true, data: { media_key: 'mk-1' } }) {
  const callTool = vi.fn(async () => result)
  return { source: { listTools: vi.fn(async () => descriptors), callTool }, callTool }
}

describe('media tools', () => {
  it('mirrors the schemas the official server advertises', async () => {
    const { source } = makeSource()
    const tools = await createMediaTools(source)

    expect(tools.map(tool => tool.name)).toEqual(['upload_image', 'upload_object'])
    expect(tools[0]?.parameters).toEqual(descriptors[0]!.inputSchema)
    expect(tools[0]?.description).toBe(descriptors[0]!.description)
  })

  it('registers every advertised tool into a registry', async () => {
    const { source } = makeSource()
    const registry = new ToolRegistry()
    await registerMediaTools(registry, source)

    expect(registry.listDefinitions().map(definition => definition.function.name))
      .toEqual(['upload_image', 'upload_object'])
    expect((registry.listDefinitions()[0]!.function.parameters as { required: string[] }).required)
      .toEqual(['scene_name'])
  })

  it('forwards parsed arguments to the server unchanged', async () => {
    const { source, callTool } = makeSource()
    const tools = await createMediaTools(source)
    const image = tools[0]!

    const result = await image.execute(
      image.parseArguments('{"file_path":"C:/tmp/a.png","scene_name":"article"}'),
      scope,
    )

    expect(callTool).toHaveBeenCalledWith('upload_image', { file_path: 'C:/tmp/a.png', scene_name: 'article' })
    expect(result).toEqual({ ok: true, data: { media_key: 'mk-1' } })
  })

  it('returns server-side failures as data instead of throwing', async () => {
    const { source } = makeSource({ ok: false, error: { code: 'validation_error', message: 'file too large' } })
    const tools = await createMediaTools(source)
    const image = tools[0]!

    await expect(image.execute(image.parseArguments('{"scene_name":"article"}'), scope))
      .resolves.toEqual({ ok: false, error: { code: 'validation_error', message: 'file too large' } })
  })
})

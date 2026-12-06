import { describe, expect, it } from 'vitest'
import { normalizeToolResult } from '../../src/tools/media/mcp-client.js'

describe('normalizeToolResult', () => {
  it('unwraps a successful JSON text block', () => {
    const result = normalizeToolResult({
      content: [{ type: 'text', text: JSON.stringify({ success: true, media_key: 'mk-1' }) }],
    })
    expect(result).toEqual({ ok: true, data: { success: true, media_key: 'mk-1' } })
  })

  it('treats an in-payload success:false as a tool error even when isError is absent', () => {
    const result = normalizeToolResult({
      content: [{ type: 'text', text: JSON.stringify({ success: false, error_type: 'validation_error', message: 'file too large' }) }],
    })
    expect(result).toEqual({ ok: false, error: { code: 'validation_error', message: 'file too large' } })
  })

  it('treats an in-payload error_type as a tool error', () => {
    const result = normalizeToolResult({
      content: [{ type: 'text', text: JSON.stringify({ error_type: 'internal_error', message: '未知上传工具' }) }],
    })
    expect(result).toEqual({ ok: false, error: { code: 'internal_error', message: '未知上传工具' } })
  })

  it('maps the isError flag with non-JSON detail to an error', () => {
    const result = normalizeToolResult({ isError: true, content: [{ type: 'text', text: 'boom' }] })
    expect(result).toMatchObject({ ok: false, error: { code: 'MCP_TOOL_ERROR' } })
  })

  it('reads structuredContent and still respects an in-payload failure', () => {
    expect(normalizeToolResult({ structuredContent: { media_key: 'mk-2' } }))
      .toEqual({ ok: true, data: { media_key: 'mk-2' } })
    expect(normalizeToolResult({ structuredContent: { success: false, error_type: 'auth_error', message: 'no secret' } }))
      .toEqual({ ok: false, error: { code: 'auth_error', message: 'no secret' } })
  })

  it('returns undefined when there is nothing usable', () => {
    expect(normalizeToolResult({})).toBeUndefined()
    expect(normalizeToolResult(null)).toBeUndefined()
  })
})

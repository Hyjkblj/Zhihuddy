import { describe, expect, it, vi } from 'vitest'
import { ToolRegistry } from '../../src/core/tools/registry.js'
import { createZhihuTools, registerZhihuTools } from '../../src/tools/zhihu/tools.js'
import type { ZhihuCliGateway } from '../../src/tools/zhihu/gateway.js'

const scope = { sessionId: 'chat-1', signal: new AbortController().signal }

type GatewayCall = (
  args: readonly string[],
  options?: { signal?: AbortSignal },
) => Promise<{ ok: true; data: unknown } | { ok: false; error: { code: string; message: string } }>

function makeGateway() {
  const call = vi.fn<GatewayCall>(async () => ({ ok: true as const, data: { done: true } }))
  return { gateway: { call } as unknown as ZhihuCliGateway, call }
}

function argvOf(call: ReturnType<typeof makeGateway>['call'], index = -1): readonly string[] | undefined {
  const calls = call.mock.calls
  const entry = index < 0 ? calls[calls.length - 1] : calls[index]
  return entry?.[0]
}

function toolsBy(gateway: ZhihuCliGateway) {
  return Object.fromEntries(createZhihuTools(gateway).map(tool => [tool.name, tool]))
}

describe('zhihu tools', () => {
  it('registers five tools with schemas the model can actually satisfy', () => {
    const { gateway } = makeGateway()
    const registry = new ToolRegistry()
    registerZhihuTools(registry, gateway)
    const definitions = registry.listDefinitions()

    expect(definitions.map(definition => definition.function.name)).toEqual([
      'zhihu_search',
      'zhihu_search_global',
      'zhihu_hot',
      'zhihu_question_answers',
      'zhihu_question_recommend',
    ])
    for (const definition of definitions) {
      const parameters = definition.function.parameters as { type: string; properties: Record<string, unknown> }
      expect(parameters.type).toBe('object')
      expect(Object.keys(parameters.properties).length).toBeGreaterThan(0)
      expect(definition.function.description.length).toBeGreaterThan(20)
    }
    const required = definitions
      .filter(definition => definition.function.name !== 'zhihu_hot' && definition.function.name !== 'zhihu_question_recommend')
      .map(definition => (definition.function.parameters as { required?: string[] }).required ?? [])
    expect(required.every(fields => fields.length === 1)).toBe(true)
  })

  it('builds equals-form search argv and clamps count to the documented maximum', async () => {
    const { gateway, call } = makeGateway()
    const search = toolsBy(gateway).zhihu_search!

    await search.execute(search.parseArguments('{"query":"ai agent","count":50}'), scope)

    expect(argvOf(call)).toEqual(['search', 'zhihu', '--query=ai agent', '--count=10'])
  })

  it('keeps a query that starts with a dash as a value, not an option', async () => {
    const { gateway, call } = makeGateway()
    const search = toolsBy(gateway).zhihu_search!

    await search.execute(search.parseArguments('{"query":"-1 加价"}'), scope)

    expect(argvOf(call)?.[2]).toBe('--query=-1 加价')
  })

  it('defaults global search to the all index and rejects an unknown index', async () => {
    const { gateway, call } = makeGateway()
    const search = toolsBy(gateway).zhihu_search_global!

    await search.execute(search.parseArguments('{"query":"openai"}'), scope)
    expect(argvOf(call)).toEqual(['search', 'global', '--query=openai', '--count=10', '--search-db=all'])

    await search.execute(search.parseArguments('{"query":"openai","count":20,"search_db":"realtime"}'), scope)
    expect(argvOf(call)).toEqual(['search', 'global', '--query=openai', '--count=20', '--search-db=realtime'])

    await expect(search.execute(search.parseArguments('{"query":"openai","search_db":"weekly"}'), scope))
      .resolves.toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
  })

  it('treats null and empty counts as "use the default", not "use the minimum"', async () => {
    const { gateway, call } = makeGateway()
    const search = toolsBy(gateway).zhihu_search!

    await search.execute(search.parseArguments('{"query":"ai","count":null}'), scope)
    expect(argvOf(call)).toContain('--count=10')

    await search.execute(search.parseArguments('{"query":"ai","count":""}'), scope)
    expect(argvOf(call)).toContain('--count=10')
  })

  it('omits the query flag for profile-based question recommendations', async () => {
    const { gateway, call } = makeGateway()
    const recommend = toolsBy(gateway).zhihu_question_recommend!

    await recommend.execute(recommend.parseArguments('{}'), scope)
    expect(argvOf(call)).toEqual(['question', 'recommend', '--count=5'])

    await recommend.execute(recommend.parseArguments('{"query":"  AI 教育  ","count":3}'), scope)
    expect(argvOf(call)).toEqual(['question', 'recommend', '--query=AI 教育', '--count=3'])
  })

  it('returns a readable INVALID_ARGUMENT instead of throwing when the model passes junk', async () => {
    const { gateway, call } = makeGateway()
    const tools = toolsBy(gateway)

    await expect(tools.zhihu_search!.execute(tools.zhihu_search!.parseArguments('{}'), scope))
      .resolves.toEqual({ ok: false, error: { code: 'INVALID_ARGUMENT', message: expect.stringContaining('query') } })
    await expect(tools.zhihu_question_answers!.execute(
      tools.zhihu_question_answers!.parseArguments('{"question_url":"http://www.zhihu.com/question/1"}'),
      scope,
    )).resolves.toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })
    expect(call).not.toHaveBeenCalled()
  })

  it('passes the run signal through so a cancelled run stops the CLI call', async () => {
    const { gateway, call } = makeGateway()
    const hot = toolsBy(gateway).zhihu_hot!

    await hot.execute(hot.parseArguments('{}'), scope)

    const options = call.mock.calls[0]?.[1]
    expect(options?.signal).toBe(scope.signal)
  })

  it('returns gateway failures as data instead of throwing', async () => {
    const call = vi.fn<GatewayCall>(async () => ({ ok: false as const, error: { code: 'X', message: 'nope' } }))
    const hot = toolsBy({ call } as unknown as ZhihuCliGateway).zhihu_hot!

    await expect(hot.execute(hot.parseArguments('{}'), scope)).resolves.toEqual({
      ok: false, error: { code: 'X', message: 'nope' },
    })
  })
})

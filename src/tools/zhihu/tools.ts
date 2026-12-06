import type { AgentTool, ToolRegistry } from '../../core/tools/registry.js'
import type { AgentScope } from '../../core/scope/context.js'
import type { ZhihuCliGateway, ZhihuToolResult } from './gateway.js'
import type { QuotaGuard } from './quota.js'

const SEARCH_DB = ['all', 'realtime', 'static'] as const
type SearchDb = typeof SEARCH_DB[number]

type RawInput = Record<string, unknown>

/**
 * Validation happens in `execute`, not `parseArguments`, because the agent loop rewrites a
 * thrown tool error into a generic string — the model would never learn what it got wrong.
 */
function invalid(message: string): ZhihuToolResult {
  return { ok: false, error: { code: 'INVALID_ARGUMENT', message } }
}

function asObject(raw: string): RawInput {
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new TypeError('Arguments must be a JSON object')
  }
  return parsed as RawInput
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

function count(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(numeric)))
}

function searchDb(value: unknown): SearchDb | undefined {
  if (value === undefined || value === null || value === '') return 'all'
  return typeof value === 'string' && (SEARCH_DB as readonly string[]).includes(value)
    ? value as SearchDb
    : undefined
}

function makeSearch(gateway: ZhihuCliGateway): AgentTool<RawInput> {
  return {
    name: 'zhihu_search',
    description: '在知乎搜索回答、文章、经验和观点，返回标题、作者、摘要和原文链接。'
      + '需要事实出处、比较不同观点、查找真实经验或保留证据时使用；'
      + '只要一句概括、不需要出处时不要使用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索问题或关键词' },
        count: { type: 'number', description: '返回条数，1-10，默认 10' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    parseArguments: asObject,
    execute(input: RawInput, scope: AgentScope): Promise<ZhihuToolResult> {
      const query = text(input.query)
      if (query === undefined) return Promise.resolve(invalid('query 必须是非空字符串'))
      const limit = count(input.count, 1, 10, 10)
      return gateway.call(['search', 'zhihu', `--query=${query}`, `--count=${limit}`], { signal: scope.signal })
    },
  }
}

function makeGlobalSearch(gateway: ZhihuCliGateway): AgentTool<RawInput> {
  return {
    name: 'zhihu_search_global',
    description: '搜索全网原始来源（新闻、官网、权威资料），返回标题、摘要和链接。'
      + '需要知乎之外的时效事实或官方说法时使用；需要社区观点时改用 zhihu_search。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索问题或关键词' },
        count: { type: 'number', description: '返回条数，1-20，默认 10' },
        search_db: {
          type: 'string',
          enum: [...SEARCH_DB],
          description: '索引库：all 全部、realtime 实时、static 静态，默认 all',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    parseArguments: asObject,
    execute(input: RawInput, scope: AgentScope): Promise<ZhihuToolResult> {
      const query = text(input.query)
      if (query === undefined) return Promise.resolve(invalid('query 必须是非空字符串'))
      const db = searchDb(input.search_db)
      if (db === undefined) return Promise.resolve(invalid(`search_db 只能是 ${SEARCH_DB.join('、')}`))
      const limit = count(input.count, 1, 20, 10)
      return gateway.call([
        'search', 'global', `--query=${query}`, `--count=${limit}`, `--search-db=${db}`,
      ], { signal: scope.signal })
    },
  }
}

function makeHot(gateway: ZhihuCliGateway): AgentTool<RawInput> {
  return {
    name: 'zhihu_hot',
    description: '获取知乎当前热榜，回答「现在大家在关注什么」。'
      + '热榜只说明热度，不等于事实或完整解释；理解某个热点时继续用 zhihu_search 取原始资料。',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '热榜条数，1-30，默认 30' },
      },
      additionalProperties: false,
    },
    parseArguments: asObject,
    execute(input: RawInput, scope: AgentScope): Promise<ZhihuToolResult> {
      const limit = count(input.limit, 1, 30, 30)
      return gateway.call(['hot', `--limit=${limit}`], { signal: scope.signal })
    },
  }
}

function makeQuestionAnswers(gateway: ZhihuCliGateway): AgentTool<RawInput> {
  return {
    name: 'zhihu_question_answers',
    description: '读取某个知乎问题下的回答列表，返回回答链接和上游摘要。'
      + '需要深读一个问题下的多方观点时使用；摘要不是回答全文。',
    parameters: {
      type: 'object',
      properties: {
        question_url: { type: 'string', description: '知乎问题完整 HTTPS URL，例如 https://www.zhihu.com/question/123' },
        limit: { type: 'number', description: '返回条数，1-50，默认 20' },
      },
      required: ['question_url'],
      additionalProperties: false,
    },
    parseArguments: asObject,
    execute(input: RawInput, scope: AgentScope): Promise<ZhihuToolResult> {
      const questionUrl = text(input.question_url)
      if (questionUrl === undefined) return Promise.resolve(invalid('question_url 必须是完整的问题链接'))
      if (!/^https:\/\//iu.test(questionUrl)) {
        return Promise.resolve(invalid('question_url 必须是 HTTPS 链接，例如 https://www.zhihu.com/question/123'))
      }
      const limit = count(input.limit, 1, 50, 20)
      return gateway.call([
        'question', 'answers', `--question-url=${questionUrl}`, `--limit=${limit}`,
      ], { signal: scope.signal })
    },
  }
}

function makeQuestionRecommend(gateway: ZhihuCliGateway): AgentTool<RawInput> {
  return {
    name: 'zhihu_question_recommend',
    description: '推荐适合回答的知乎问题。不给 query 时按当前账号画像推荐；'
      + '给 query 时按主题推荐。用户问「我能回答什么」「有什么值得答的问题」时使用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '可选主题或关键词；不传则按本人画像推荐' },
        count: { type: 'number', description: '返回条数，1-20，默认 5' },
      },
      additionalProperties: false,
    },
    parseArguments: asObject,
    execute(input: RawInput, scope: AgentScope): Promise<ZhihuToolResult> {
      const query = text(input.query)
      const limit = count(input.count, 1, 20, 5)
      const args = ['question', 'recommend']
      if (query !== undefined) args.push(`--query=${query}`)
      args.push(`--count=${limit}`)
      return gateway.call(args, { signal: scope.signal })
    },
  }
}

/** Maps each tool to the quota bucket the open platform charges it against. */
const QUOTA_API: Record<string, string | undefined> = {
  zhihu_search: 'zhihu_search',
  zhihu_search_global: 'global_search',
  zhihu_hot: 'hot_list',
  // `question answers` has no documented bucket; leave it unguarded rather than guess.
  zhihu_question_answers: undefined,
  zhihu_question_recommend: 'question_discovery',
}

function withQuota(tool: AgentTool, quota: QuotaGuard | undefined, apiId: string | undefined): AgentTool {
  if (quota === undefined || apiId === undefined) return tool
  const inner = tool as AgentTool<unknown>
  return {
    name: inner.name,
    description: inner.description,
    parameters: inner.parameters,
    parseArguments: raw => inner.parseArguments(raw),
    async execute(input: unknown, scope: AgentScope): Promise<ZhihuToolResult> {
      const check = await quota.check(apiId)
      if (!check.ok) return check
      const result = await inner.execute(input, scope) as ZhihuToolResult
      if (result.ok) await quota.noteUsed(apiId)
      return result
    },
  } as AgentTool
}

/** The five read-only zhihu tools, in registration order. */
export function createZhihuTools(gateway: ZhihuCliGateway, quota?: QuotaGuard): AgentTool[] {
  const tools = [
    makeSearch(gateway) as AgentTool,
    makeGlobalSearch(gateway) as AgentTool,
    makeHot(gateway) as AgentTool,
    makeQuestionAnswers(gateway) as AgentTool,
    makeQuestionRecommend(gateway) as AgentTool,
  ]
  return tools.map(tool => withQuota(tool, quota, QUOTA_API[tool.name]))
}

export function registerZhihuTools(registry: ToolRegistry, gateway: ZhihuCliGateway, quota?: QuotaGuard): void {
  for (const tool of createZhihuTools(gateway, quota)) registry.register(tool)
}

import type { CardData, CardSource, HotTopic } from "./card-types.js"
import type { ZhihuToolResult } from "../tools/zhihu/gateway.js"

export interface CardGateway {
  call(args: readonly string[], options?: { signal?: AbortSignal }): Promise<ZhihuToolResult>
}

export interface CardHotSource {
  get(): Promise<{ topics: CardData["hotTopics"]; fetchedAt: number; error?: string }>
}

export interface CardServiceDeps {
  gateway: CardGateway
  hot: CardHotSource
  /** How many search results to ask for. Defaults to five. */
  maxSources?: number
}

const EMPTY_PROMPT = "说点什么吧"

/**
 * Builds the card for a selection. It talks to the gateway directly instead of
 * going through the agent loop: the card must show the real search results, and
 * a model paraphrasing them would only add latency and lose the source links.
 */
export class CardService {
  constructor(private readonly deps: CardServiceDeps) {}

  async build(query: string, options: { signal?: AbortSignal } = {}): Promise<CardData> {
    const trimmed = query.trim()
    if (trimmed.length === 0) {
      return { query: "", sources: [], hotTopics: [], hotFetchedAt: null, notice: EMPTY_PROMPT }
    }

    const maxSources = this.deps.maxSources ?? 5
    const result = await this.deps.gateway.call(
      ["search", "zhihu", `--query=${trimmed}`, `--count=${maxSources}`],
      options.signal === undefined ? {} : { signal: options.signal },
    )
    const hot = await this.deps.hot.get()

    const card: CardData = {
      query: trimmed,
      sources: [],
      hotTopics: hot.topics,
      hotFetchedAt: hot.fetchedAt,
    }
    if (result.ok) {
      card.sources = mapSources(result.data, maxSources)
      // Only explain an empty card: a working search tab speaks for itself.
      if (card.sources.length === 0 && hot.error !== undefined) card.notice = hot.error
    } else {
      card.notice = result.error.message
    }
    return card
  }
}

function mapSources(data: unknown, limit: number): CardSource[] {
  if (typeof data !== "object" || data === null) return []
  const items = (data as { Items?: unknown }).Items
  if (!Array.isArray(items)) return []

  const sources: CardSource[] = []
  for (const item of items.slice(0, limit)) {
    if (typeof item !== "object" || item === null) continue
    const record = item as Record<string, unknown>
    const title = text(record.Title) ?? ""
    const url = text(record.Url) ?? ""
    if (title === "" && url === "") continue
    sources.push({ title, url, excerpt: text(record.Summary) ?? "" })
  }
  return sources
}

/** Maps the `hot` command payload into topics for the "有梗" tab. */
export function mapHotTopics(data: unknown, limit = 30): HotTopic[] {
  if (typeof data !== "object" || data === null) return []
  const items = (data as { Items?: unknown }).Items
  if (!Array.isArray(items)) return []

  const topics: HotTopic[] = []
  for (const item of items.slice(0, limit)) {
    if (typeof item !== "object" || item === null) continue
    const record = item as Record<string, unknown>
    const title = text(record.Title) ?? ""
    const url = text(record.Url) ?? ""
    if (title === "") continue
    topics.push({ title, url })
  }
  return topics
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined
}

import type { HotTopic } from "./card-types.js"

export interface HotTopicCacheOptions {
  fetchTopics(): Promise<HotTopic[]>
  /** How long a fetch stays fresh. Defaults to one day. */
  ttlMs?: number
  now?(): number
}

export interface HotTopicSnapshot {
  topics: HotTopic[]
  fetchedAt: number
  fromCache: boolean
  /** Set when the last fetch failed, so the card can say why it is empty. */
  error?: string
}

const DEFAULT_TTL_MS = 86_400_000

/**
 * Hot topics change slowly and cost quota to fetch, so they are cached for a
 * day. A failed fetch also stamps the clock: an endpoint that is down should not
 * be hammered on every card.
 */
export class HotTopicCache {
  private topics: HotTopic[] = []
  private fetchedAt: number | null = null

  constructor(private readonly options: HotTopicCacheOptions) {}

  async get(): Promise<HotTopicSnapshot> {
    const now = (this.options.now ?? Date.now)()
    const ttl = this.options.ttlMs ?? DEFAULT_TTL_MS

    if (this.fetchedAt !== null && now - this.fetchedAt < ttl) {
      return { topics: this.topics, fetchedAt: this.fetchedAt, fromCache: true }
    }

    try {
      const topics = await this.options.fetchTopics()
      this.topics = topics
      this.fetchedAt = now
      return { topics, fetchedAt: now, fromCache: false }
    } catch (error) {
      this.topics = []
      this.fetchedAt = now
      return {
        topics: [],
        fetchedAt: now,
        fromCache: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  invalidate(): void {
    this.fetchedAt = null
  }
}

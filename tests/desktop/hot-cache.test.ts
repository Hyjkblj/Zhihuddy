import { describe, expect, it, vi } from "vitest"
import { HotTopicCache } from "../../src/service/hot-cache.js"
import { filterByQuery } from "../../src/desktop/cards/filter.js"

const topics = [
  { title: "人工智能的未来", url: "https://h/1" },
  { title: "今天天气不错", url: "https://h/2" },
]

describe("HotTopicCache", () => {
  it("fetches on the first read", async () => {
    const fetchTopics = vi.fn(async () => topics)
    const cache = new HotTopicCache({ fetchTopics, now: () => 0 })
    const result = await cache.get()
    expect(fetchTopics).toHaveBeenCalledTimes(1)
    expect(result.fromCache).toBe(false)
    expect(result.topics).toEqual(topics)
  })

  it("serves from cache inside the ttl", async () => {
    let clock = 0
    const fetchTopics = vi.fn(async () => topics)
    const cache = new HotTopicCache({ fetchTopics, now: () => clock })
    await cache.get()
    clock = 60_000
    const second = await cache.get()
    expect(fetchTopics).toHaveBeenCalledTimes(1)
    expect(second.fromCache).toBe(true)
  })

  it("refetches after the ttl", async () => {
    let clock = 0
    const fetchTopics = vi.fn(async () => topics)
    const cache = new HotTopicCache({ fetchTopics, now: () => clock, ttlMs: 1_000 })
    await cache.get()
    clock = 2_000
    await cache.get()
    expect(fetchTopics).toHaveBeenCalledTimes(2)
  })

  it("returns an empty list and the reason when fetching fails", async () => {
    const cache = new HotTopicCache({ fetchTopics: async () => { throw new Error("offline") }, now: () => 0 })
    await expect(cache.get()).resolves.toMatchObject({ topics: [], error: "offline" })
  })
})

describe("filterByQuery", () => {
  it("keeps topics that share characters with the query", () => {
    const result = filterByQuery(topics, "人工智能", 10)
    expect(result.map(topic => topic.url)).toEqual(["https://h/1"])
  })

  it("drops topics with no overlap", () => {
    expect(filterByQuery(topics, "股票行情", 10)).toEqual([])
  })

  it("respects the limit", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ title: `人工智能${i}`, url: `u${i}` }))
    expect(filterByQuery(many, "人工智能", 3)).toHaveLength(3)
  })

  it("ranks a closer match first", () => {
    const list = [
      { title: "人工智能与未来科技", url: "close" },
      { title: "人工", url: "far" },
    ]
    expect(filterByQuery(list, "人工智能", 2)[0]?.url).toBe("close")
  })

  it("handles a single character query", () => {
    expect(filterByQuery(topics, "天", 10).map(topic => topic.url)).toEqual(["https://h/2"])
  })
})

import { describe, expect, it, vi } from "vitest"
import { CardService } from "../../src/service/card-service.js"
import type { ZhihuToolResult } from "../../src/tools/zhihu/gateway.js"

function gateway(result: ZhihuToolResult) {
  return { call: vi.fn(async () => result) }
}

function hot(topics: Array<{ title: string; url: string }> = [], fetchedAt = 1_000) {
  return { get: vi.fn(async () => ({ topics, fetchedAt })) }
}

describe("CardService.build", () => {
  it("rejects an empty query without calling the gateway", async () => {
    const gw = gateway({ ok: true, data: {} })
    const service = new CardService({ gateway: gw, hot: hot() })
    const card = await service.build("   ")
    expect(card).toEqual({ query: "", sources: [], hotTopics: [], hotFetchedAt: null, notice: "说点什么吧" })
    expect(gw.call).not.toHaveBeenCalled()
  })

  it("maps search items into sources", async () => {
    const gw = gateway({
      ok: true,
      data: { Items: [
        { Title: "人工智能是什么", Url: "https://z/1", Summary: "一段摘要" },
        { Title: "机器学习入门", Url: "https://z/2" },
      ] },
    })
    const service = new CardService({ gateway: gw, hot: hot() })
    const card = await service.build("人工智能")
    expect(card.sources).toEqual([
      { title: "人工智能是什么", url: "https://z/1", excerpt: "一段摘要" },
      { title: "机器学习入门", url: "https://z/2", excerpt: "" },
    ])
  })

  it("sends the documented argv", async () => {
    const gw = gateway({ ok: true, data: { Items: [] } })
    const service = new CardService({ gateway: gw, hot: hot(), maxSources: 5 })
    await service.build("知乎")
    expect(gw.call).toHaveBeenCalledWith(["search", "zhihu", "--query=知乎", "--count=5"], expect.anything())
  })

  it("turns a gateway failure into a notice instead of throwing", async () => {
    const gw = gateway({ ok: false, error: { code: "QUOTA_EXHAUSTED", message: "今天没有了" } })
    const service = new CardService({ gateway: gw, hot: hot() })
    const card = await service.build("知乎")
    expect(card.sources).toEqual([])
    expect(card.notice).toContain("今天没有了")
  })

  it("attaches cached hot topics", async () => {
    const gw = gateway({ ok: true, data: { Items: [] } })
    const topics = [{ title: "人工智能大火", url: "https://h/1" }]
    const service = new CardService({ gateway: gw, hot: hot(topics, 5_000) })
    const card = await service.build("人工智能")
    expect(card.hotTopics).toEqual(topics)
    expect(card.hotFetchedAt).toBe(5_000)
  })
})

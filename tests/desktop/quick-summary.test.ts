import { describe, expect, it } from "vitest"
import { summarizeCard } from "../../src/desktop/quick-summary.js"
import type { CardData } from "../../src/service/card-types.js"

function card(over: Partial<CardData> = {}): CardData {
  return { query: "苹果", sources: [], hotTopics: [], hotFetchedAt: null, ...over }
}

const source = (title: string) => ({ title, url: "https://x", excerpt: "" })
const topic = (title: string) => ({ title, url: "https://x", excerpt: "" })

describe("summarizeCard", () => {
  it("names how many results and the first few", () => {
    const text = summarizeCard(card({ sources: [source("一"), source("二")] }), "sources")
    expect(text).toContain("2 条")
    expect(text).toContain("一｜二")
  })

  it("caps the list at three titles", () => {
    const text = summarizeCard(card({ sources: [source("a"), source("b"), source("c"), source("d")] }), "sources")
    expect(text).toContain("a｜b｜c")
    expect(text).not.toContain("d")
  })

  it("clips a long title", () => {
    const text = summarizeCard(card({ sources: [source("x".repeat(40))] }), "sources")
    expect(text).toContain("…")
  })

  it("says so when there is nothing", () => {
    expect(summarizeCard(card(), "sources")).toContain("没有找到")
  })

  it("prefers the notice when the search failed", () => {
    expect(summarizeCard(card({ notice: "额度不足" }), "sources")).toBe("额度不足")
  })

  it("summarises the hot list on its own tab", () => {
    const text = summarizeCard(card({ hotTopics: [topic("热搜一"), topic("热搜二")] }), "hot")
    expect(text).toContain("热榜")
    expect(text).toContain("热搜一")
  })

  it("stays short enough for one bubble line", () => {
    const many = [source("x".repeat(30)), source("y".repeat(30)), source("z".repeat(30))]
    const text = summarizeCard(card({ query: "很长的关键词" , sources: many }), "sources")
    expect(text.length).toBeLessThan(80)
  })
})

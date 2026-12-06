import { describe, expect, it } from "vitest"
import { DEFAULT_LABELS, summariseQuota, toQuotaRows } from "../../src/desktop/quota-view.js"

const snap = (apiId: string, total: number, used: number, remaining: number) => ({ apiId, total, used, remaining })

describe("toQuotaRows", () => {
  it("maps a normal bucket", () => {
    expect(toQuotaRows([snap("zhihu_search", 10, 3, 7)])).toEqual([
      { apiId: "zhihu_search", label: "知乎搜索", used: 3, total: 10, remaining: 7, ratio: 0.7, exhausted: false },
    ])
  })

  it("drops buckets with no total", () => {
    expect(toQuotaRows([snap("x", 0, 0, 0)])).toEqual([])
    expect(toQuotaRows([snap("x", -1, 0, 0)])).toEqual([])
  })

  it("flags an exhausted bucket", () => {
    const [row] = toQuotaRows([snap("hot_list", 2, 2, 0)])
    expect(row?.exhausted).toBe(true)
    expect(row?.ratio).toBe(0)
  })

  it("clamps remaining into range", () => {
    const [over] = toQuotaRows([snap("a", 10, 0, 99)])
    expect(over?.remaining).toBe(10)
    expect(over?.ratio).toBe(1)
    const [under] = toQuotaRows([snap("b", 10, 10, -5)])
    expect(under?.remaining).toBe(0)
  })

  it("sorts by api id so the panel is stable", () => {
    const rows = toQuotaRows([snap("z", 1, 0, 1), snap("a", 1, 0, 1)])
    expect(rows.map(row => row.apiId)).toEqual(["a", "z"])
  })

  it("falls back to the raw id for an unknown bucket", () => {
    expect(toQuotaRows([snap("mystery", 5, 0, 5)])[0]?.label).toBe("mystery")
  })

  it("accepts a custom label map", () => {
    expect(toQuotaRows([snap("a", 1, 0, 1)], { a: "自定义" })[0]?.label).toBe("自定义")
  })

  it("ships labels for every documented bucket", () => {
    for (const id of ["zhihu_search", "global_search", "hot_list", "question_discovery"]) {
      expect(DEFAULT_LABELS[id]).toBeTruthy()
    }
  })
})

describe("summariseQuota", () => {
  it("reports unknown for an empty table", () => {
    expect(summariseQuota([])).toContain("未知")
  })

  it("reports availability when nothing is exhausted", () => {
    expect(summariseQuota(toQuotaRows([snap("a", 10, 1, 9)]))).toContain("可用")
  })

  it("names the exhausted bucket", () => {
    const rows = toQuotaRows([snap("hot_list", 2, 2, 0), snap("zhihu_search", 10, 0, 10)])
    expect(summariseQuota(rows)).toContain("热榜")
  })
})

import type { QuotaSnapshot } from "../tools/zhihu/quota.js"

export interface QuotaRow {
  apiId: string
  label: string
  used: number
  total: number
  remaining: number
  /** remaining / total, clamped to 0..1. */
  ratio: number
  exhausted: boolean
}

/** Human labels for the buckets the open platform reports. */
export const DEFAULT_LABELS: Readonly<Record<string, string>> = {
  zhihu_search: "知乎搜索",
  global_search: "全网搜索",
  hot_list: "热榜",
  question_discovery: "问题发现",
  zhida_openai: "知乎直答",
  knowledge: "知识库",
  creator: "创作能力",
  user_data: "用户数据",
}

/**
 * Turns the raw quota table into dashboard rows. Buckets with no total are
 * dropped rather than shown as 0/0, and the order is stable so the panel does
 * not reshuffle between refreshes.
 */
export function toQuotaRows(
  snapshot: readonly QuotaSnapshot[],
  labels: Readonly<Record<string, string>> = DEFAULT_LABELS,
): QuotaRow[] {
  const rows: QuotaRow[] = []
  for (const item of snapshot) {
    if (!Number.isFinite(item.total) || item.total <= 0) continue
    const remaining = Math.max(0, Math.min(item.total, item.remaining))
    rows.push({
      apiId: item.apiId,
      label: labels[item.apiId] ?? item.apiId,
      used: Math.max(0, item.used),
      total: item.total,
      remaining,
      ratio: remaining / item.total,
      exhausted: remaining <= 0,
    })
  }
  rows.sort((a, b) => a.apiId.localeCompare(b.apiId))
  return rows
}

/** One-line summary for the tray tooltip. */
export function summariseQuota(rows: readonly QuotaRow[]): string {
  if (rows.length === 0) return "知乎额度：未知"
  const exhausted = rows.filter(row => row.exhausted)
  if (exhausted.length === 0) return `知乎额度：${rows.length} 项可用`
  return `知乎额度：${exhausted.map(row => row.label).join("、")}已用完`
}

import type { CardData } from '../service/card-types.js'

/** How much of a title fits in a one-line bubble. */
const TITLE_LIMIT = 14
const MAX_ITEMS = 3

function clip(value: string, limit: number): string {
  const trimmed = value.trim()
  return trimmed.length <= limit ? trimmed : `${trimmed.slice(0, limit)}…`
}

function joinTitles(titles: string[]): string {
  return titles.slice(0, MAX_ITEMS).map(title => clip(title, TITLE_LIMIT)).join('｜')
}

/**
 * One short sentence for the bubble. The card holds the full list; the bubble
 * only has room for a glance, so it says how many and names a few.
 */
export function summarizeCard(card: CardData, tab: 'sources' | 'hot'): string {
  const query = clip(card.query, 12)
  if (tab === 'hot') {
    if (card.hotTopics.length === 0) return '热榜暂时没拿到内容。'
    return `「${query}」看看热榜：${joinTitles(card.hotTopics.map(topic => topic.title))}`
  }

  if (card.sources.length === 0) {
    return card.notice === undefined
      ? `知乎上没有找到「${query}」的相关内容。`
      : clip(card.notice, 40)
  }
  return `「${query}」知乎 ${String(card.sources.length)} 条：${joinTitles(card.sources.map(source => source.title))}`
}

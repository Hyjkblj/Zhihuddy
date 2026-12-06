import type { HotTopic } from "../../service/card-types.js"

/**
 * Ranks hot topics against a query by shared character bigrams. Bigrams keep the
 * match meaningful for Chinese, where single characters are far too common, and
 * a single-character query falls back to a plain substring test.
 */
export function filterByQuery(topics: readonly HotTopic[], query: string, limit: number): HotTopic[] {
  const needle = normalize(query)
  if (needle.length === 0 || limit <= 0) return []

  const needleGrams = grams(needle)
  const scored: Array<{ topic: HotTopic; score: number }> = []

  for (const topic of topics) {
    const haystack = normalize(topic.title)
    if (haystack.length === 0) continue

    let score = 0
    if (needleGrams.size === 0) {
      score = haystack.includes(needle) ? 1 : 0
    } else {
      for (const gram of grams(haystack)) {
        if (needleGrams.has(gram)) score += 1
      }
    }
    if (score > 0) scored.push({ topic, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map(entry => entry.topic)
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "")
}

function grams(text: string): Set<string> {
  const set = new Set<string>()
  for (let i = 0; i + 1 < text.length; i += 1) set.add(text.slice(i, i + 2))
  return set
}

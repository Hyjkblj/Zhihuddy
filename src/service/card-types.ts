export interface CardSource {
  title: string
  url: string
  excerpt: string
}

export interface HotTopic {
  title: string
  url: string
}

/** Everything the card renders for one query. */
export interface CardData {
  query: string
  sources: CardSource[]
  hotTopics: HotTopic[]
  hotFetchedAt: number | null
  /** Present when the card has nothing to show and the reason is worth stating. */
  notice?: string
}

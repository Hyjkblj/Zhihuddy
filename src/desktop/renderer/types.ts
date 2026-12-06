/** Shapes the renderer consumes. Declared here so the browser bundle never
 * depends on main-process modules. */

export type PetState = "idle" | "thinking" | "tool" | "speaking" | "error"

export interface CardSource {
  title: string
  url: string
  excerpt: string
}

export interface HotTopic {
  title: string
  url: string
}

export interface CardData {
  query: string
  sources: CardSource[]
  hotTopics: HotTopic[]
  hotFetchedAt: number | null
  notice?: string
}

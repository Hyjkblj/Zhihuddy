import { readFile, rm, writeFile } from 'node:fs/promises'
import type { SystemPromptSection } from '../../core/system-prompt/builder.js'

/** Enough for stable facts about one person; beyond that the list stops being a memory and starts being noise. */
export const MAX_MEMORY_ITEMS = 30

/** Returns the whole list the pet should remember from now on, given what it already knows. */
export type Extract = (existing: readonly string[], userText: string, reply: string) => Promise<string[]>

export interface LongTermMemoryOptions {
  path: string
  extract: Extract
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 30_000

/**
 * Reads the model's answer as a list of facts. Only a non-empty array of strings
 * counts: an object, an empty array or a stray sentence means the model did not
 * answer the question, and the stored memory must not be touched.
 */
export function parseItems(text: string): string[] | null {
  const fenced = /^\s*\u0060\u0060\u0060(?:json)?\s*([\s\S]*?)\s*\u0060\u0060\u0060\s*$/u.exec(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(fenced?.[1] ?? text)
  } catch {
    return null
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null
  if (!parsed.every((item): item is string => typeof item === 'string')) return null
  return parsed
}

/**
 * What the pet remembers about the user between conversations: one JSON file the
 * user can open, edit and delete.
 *
 * Every update runs on one promise chain, read-modify-write included, so two
 * chats finishing at once cannot overwrite each other. Nothing here can reject:
 * a model that is down must not fail the conversation that just succeeded.
 */
export class LongTermMemory {
  private chain: Promise<void> = Promise.resolve()
  private items: string[] = []

  constructor(private readonly options: LongTermMemoryOptions) {}

  /** A getter, because `build()` reads `content` on every request. It never throws. */
  section(): SystemPromptSection {
    // The instance, not the array: updates reassign `items`, so a getter closing
    // over the array would keep reading the empty one it was created with.
    const memory = this
    return {
      id: 'memory',
      priority: 5,
      get content() {
        const items = memory.items
        if (items.length === 0) return ''
        return `你记得关于用户的这些事：\n${items.map(item => `- ${item}`).join('\n')}`
      },
    }
  }

  /** Queues one extraction; resolves as soon as it is queued, not when it is done. */
  remember(userText: string, reply: string): Promise<void> {
    if (userText.trim().length === 0 && reply.trim().length === 0) return Promise.resolve()
    this.chain = this.chain.then(() => this.update(userText, reply)).catch(() => {})
    return Promise.resolve()
  }

  /** Resolves when every queued update has settled. */
  async flush(): Promise<void> {
    await this.chain
  }

  /** Reads the file and refreshes what the prompt section shows, so a hand edit is picked up. */
  async read(): Promise<string[]> {
    let items: string[] = []
    try {
      const parsed: unknown = JSON.parse(await readFile(this.options.path, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const stored = (parsed as Record<string, unknown>).items
        if (Array.isArray(stored)) items = stored.filter((item): item is string => typeof item === 'string')
      }
    } catch {
      // A missing or broken file means nothing is remembered yet.
    }
    this.items = items
    return items
  }

  async clear(): Promise<void> {
    this.items = []
    try {
      await rm(this.options.path, { force: true })
    } catch {
      // A file that cannot be removed is still forgotten in memory.
    }
  }

  private async update(userText: string, reply: string): Promise<void> {
    const existing = await this.read()
    const extracted = await this.withTimeout(this.options.extract(existing, userText, reply))
    if (extracted === null) return

    const items = normalise(extracted)
    if (items.length === 0) return
    await writeFile(this.options.path, `${JSON.stringify({ items }, null, 2)}\n`, 'utf8')
    this.items = items
  }

  /** The extract call cannot be cancelled, so it is raced: a hung model must not stall the chain. */
  private async withTimeout(work: Promise<string[]>): Promise<string[] | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<null>(resolve => {
        timer = setTimeout(() => { resolve(null) }, this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      })
      return await Promise.race([work, timeout])
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}

function normalise(items: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of items) {
    const item = raw.trim()
    if (item.length === 0 || seen.has(item)) continue
    seen.add(item)
    result.push(item)
    if (result.length === MAX_MEMORY_ITEMS) break
  }
  return result
}

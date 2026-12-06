import type { ChatMessage } from '../../core/llm/types.js'
import type { SessionStore } from '../../core/session/store.js'
import { readSidecar, writeSidecar } from './summarizer.js'

/** Turns a pile of old messages into a summary, carrying any older summary forward. */
export type Summarize = (previous: string, messages: readonly ChatMessage[]) => Promise<string>

export interface WindowStoreOptions {
  sessionsDir: string
  window: number
  /** Infinity never summarises, which is what the observer session wants. */
  compactBatch: number
  summarize: Summarize
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 30_000

/**
 * The first user message at or after `index`, or `messages.length` when there is
 * none. A window must start at a user message: cutting anywhere else leaves an
 * assistant `tool_calls` without its results, which the API rejects.
 */
export function alignToUser(messages: readonly ChatMessage[], index: number): number {
  for (let i = Math.max(0, index); i < messages.length; i += 1) {
    if (messages[i]?.role === 'user') return i
  }
  return messages.length
}

/**
 * The last user message at or before `index`, or 0 when there is none. The
 * summary's reach is pulled back to here, never forward: a summary stands for
 * `[0, covered)`, so anything between the recorded count and the next user
 * message would be neither summarised nor sent. Re-sending a few already
 * summarised messages costs tokens; losing them costs the conversation.
 */
export function alignBackToUser(messages: readonly ChatMessage[], index: number): number {
  for (let i = Math.min(messages.length, Math.max(0, index)); i > 0; i -= 1) {
    if (messages[i - 1]?.role === 'user') return i - 1
  }
  return 0
}

/**
 * Wraps a session store so a request only carries the recent window plus a
 * summary of what came before, while the session file keeps every message.
 *
 * Every message is in exactly one of three states: before `coveredCount` (folded
 * into the summary), inside the returned window, or in the pile between them —
 * which the next load summarises, or sends in full when summarising fails. A
 * message is never both hidden and unsummarised.
 */
export class WindowedSessionStore implements SessionStore {
  private readonly windowStarts = new Map<string, number>()

  constructor(
    private readonly inner: SessionStore,
    private readonly options: WindowStoreOptions,
  ) {}

  async load(sessionId: string): Promise<ChatMessage[]> {
    // Not caught: a broken session file is a real data problem the caller must see.
    const all = await this.inner.load(sessionId)
    const side = await readSidecar(this.options.sessionsDir, sessionId)

    // A sidecar that claims more than the file holds, or that summarises nothing,
    // is not trusted: an empty summary would hide everything before its count.
    // `coveredCount` is otherwise taken as written — `fold` only ever writes a
    // boundary that already starts at a user message.
    const usable = side.summary.trim().length > 0 && side.coveredCount <= all.length
    let covered = usable ? side.coveredCount : 0
    let summary = usable ? side.summary : ''
    const pile = this.windowStart(all, covered)

    // Invariant: the summary stands for exactly `[0, sendFrom)`, and everything
    // from `sendFrom` on is returned. `sendFrom` may only move past `covered`
    // when a summary now covers what it skips — which is what a successful fold
    // proves. Otherwise it stays at `covered` and the pile goes out with the
    // window: costly for tokens, never lossy for the conversation.
    let sendFrom = covered
    if (pile - covered >= this.options.compactBatch) {
      const folded = await this.fold(sessionId, summary, all.slice(covered, pile), pile)
      if (folded !== null) {
        summary = folded.summary
        covered = folded.covered
        sendFrom = this.windowStart(all, covered)
      }
    } else if (covered === 0 && summary === '') {
      // Nothing has ever been summarised and nothing needs to be yet: this is an
      // ordinary window over a session that fits.
      sendFrom = pile
    }
    this.windowStarts.set(sessionId, sendFrom)
    const window = all.slice(sendFrom)
    if (summary.trim().length === 0) return window
    return [{
      role: 'user',
      content: `（以下是之前对话的摘要，供你参考，不是用户说的话）\n${summary}`,
    }, ...window]
  }

  async append(sessionId: string, messages: readonly ChatMessage[]): Promise<void> {
    await this.inner.append(sessionId, messages)
  }

  windowStartOf(sessionId: string): number | undefined {
    return this.windowStarts.get(sessionId)
  }

  forget(sessionId: string): void {
    this.windowStarts.delete(sessionId)
  }

  /** Where the window starts, or `covered` when the tail holds no user message. */
  private windowStart(all: readonly ChatMessage[], covered: number): number {
    const tail = all.slice(covered)
    const found = alignToUser(tail, Math.max(0, tail.length - this.options.window))
    return found >= tail.length ? covered : covered + found
  }

  /** Summarises the pile; null when that failed, in which case nothing was written. */
  private async fold(
    sessionId: string,
    previous: string,
    pile: readonly ChatMessage[],
    covered: number,
  ): Promise<{ summary: string; covered: number } | null> {
    // The summarise call cannot be cancelled, so it is raced: a model that never
    // answers must not hold the whole conversation open.
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const timeout = new Promise<null>(resolve => {
        timer = setTimeout(() => { resolve(null) }, this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      })
      const summary = (await Promise.race([this.options.summarize(previous, pile), timeout]))?.trim() ?? ''
      if (summary.length === 0) return null
      await writeSidecar(this.options.sessionsDir, sessionId, {
        coveredCount: covered,
        summary,
        updatedAt: Date.now(),
      })
      return { summary, covered }
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }
}

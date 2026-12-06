export interface QuotaSnapshot {
  apiId: string
  total: number
  used: number
  remaining: number
}

export type QuotaCheck = { ok: true } | { ok: false; error: { code: 'QUOTA_EXHAUSTED'; message: string } }

export interface QuotaGuardOptions {
  /** Reads the live quota table, usually `zhihu-cli quota`. */
  fetchQuota: () => Promise<QuotaSnapshot[]>
  /** How long a fetched table is trusted. Default 60s. */
  ttlMs?: number
  now?: () => number
}

const DEFAULT_TTL_MS = 60_000

/**
 * Keeps the daily open-platform quota from being burned silently. The CLI reports
 * a hard failure only after the quota is gone, so we check first and decrement
 * locally between refreshes.
 */
export class QuotaGuard {
  private snapshot: QuotaSnapshot[] | undefined
  private fetchedAt = 0
  private readonly ttlMs: number
  private readonly now: () => number

  constructor(private readonly options: QuotaGuardOptions) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
    this.now = options.now ?? Date.now
  }

  async check(apiId: string): Promise<QuotaCheck> {
    const entry = await this.lookup(apiId)
    if (entry === undefined) return { ok: true }
    if (entry.remaining > 0) return { ok: true }
    return {
      ok: false,
      error: {
        code: 'QUOTA_EXHAUSTED',
        message: `${apiId} 今天的额度已用完（每日 ${entry.total} 次），请明天再试或改用其他工具`,
      },
    }
  }

  /** Called after a successful call so the next check sees the decrement without refetching. */
  async noteUsed(apiId: string): Promise<void> {
    const entry = await this.lookup(apiId)
    if (entry === undefined) return
    entry.used += 1
    entry.remaining = Math.max(0, entry.remaining - 1)
  }

  /** Drops the cache so the next check refetches, e.g. after a QUOTA_EXHAUSTED from the server. */
  invalidate(): void {
    this.snapshot = undefined
    this.fetchedAt = 0
  }

  private async lookup(apiId: string): Promise<QuotaSnapshot | undefined> {
    if (this.snapshot === undefined || this.now() - this.fetchedAt > this.ttlMs) {
      try {
        this.snapshot = await this.options.fetchQuota()
        this.fetchedAt = this.now()
      } catch {
        // A failed quota read must never block a real request.
        return undefined
      }
    }
    return this.snapshot.find(entry => entry.apiId === apiId)
  }
}

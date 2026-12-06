const DEFAULT_TTL_MS = 60_000;
/**
 * Keeps the daily open-platform quota from being burned silently. The CLI reports
 * a hard failure only after the quota is gone, so we check first and decrement
 * locally between refreshes.
 */
export class QuotaGuard {
    options;
    snapshot;
    fetchedAt = 0;
    ttlMs;
    now;
    constructor(options) {
        this.options = options;
        this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
        this.now = options.now ?? Date.now;
    }
    async check(apiId) {
        const entry = await this.lookup(apiId);
        if (entry === undefined)
            return { ok: true };
        if (entry.remaining > 0)
            return { ok: true };
        return {
            ok: false,
            error: {
                code: 'QUOTA_EXHAUSTED',
                message: `${apiId} 今天的额度已用完（每日 ${entry.total} 次），请明天再试或改用其他工具`,
            },
        };
    }
    /** Called after a successful call so the next check sees the decrement without refetching. */
    async noteUsed(apiId) {
        const entry = await this.lookup(apiId);
        if (entry === undefined)
            return;
        entry.used += 1;
        entry.remaining = Math.max(0, entry.remaining - 1);
    }
    /** Drops the cache so the next check refetches, e.g. after a QUOTA_EXHAUSTED from the server. */
    invalidate() {
        this.snapshot = undefined;
        this.fetchedAt = 0;
    }
    async lookup(apiId) {
        if (this.snapshot === undefined || this.now() - this.fetchedAt > this.ttlMs) {
            try {
                this.snapshot = await this.options.fetchQuota();
                this.fetchedAt = this.now();
            }
            catch {
                // A failed quota read must never block a real request.
                return undefined;
            }
        }
        return this.snapshot.find(entry => entry.apiId === apiId);
    }
}
//# sourceMappingURL=quota.js.map
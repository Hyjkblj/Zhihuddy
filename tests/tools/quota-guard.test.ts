import { describe, expect, it, vi } from 'vitest'
import { QuotaGuard } from '../../src/tools/zhihu/quota.js'
import type { QuotaSnapshot } from '../../src/tools/zhihu/quota.js'

function table(overrides: Partial<QuotaSnapshot> = {}): QuotaSnapshot[] {
  return [
    { apiId: 'zhihu_search', total: 10, used: 3, remaining: 7, ...overrides },
    { apiId: 'hot_list', total: 2, used: 2, remaining: 0 },
  ]
}

describe('QuotaGuard', () => {
  it('allows a call while quota remains', async () => {
    const guard = new QuotaGuard({ fetchQuota: async () => table() })
    await expect(guard.check('zhihu_search')).resolves.toEqual({ ok: true })
  })

  it('refuses a call when the daily quota is gone, naming the limit', async () => {
    const guard = new QuotaGuard({ fetchQuota: async () => table() })
    const result = await guard.check('hot_list')
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('unreachable')
    expect(result.error.code).toBe('QUOTA_EXHAUSTED')
    expect(result.error.message).toContain('每日 2 次')
  })

  it('decrements locally after a successful call without refetching', async () => {
    const fetchQuota = vi.fn(async () => table())
    const guard = new QuotaGuard({ fetchQuota })

    await guard.check('hot_list')
    await guard.noteUsed('hot_list')
    const after = await guard.check('hot_list')

    expect(fetchQuota).toHaveBeenCalledTimes(1)
    expect(after.ok).toBe(false)
  })

  it('refetches once the cache expires', async () => {
    let clock = 0
    const fetchQuota = vi.fn(async () => table())
    const guard = new QuotaGuard({ fetchQuota, ttlMs: 1000, now: () => clock })

    await guard.check('zhihu_search')
    clock = 500
    await guard.check('zhihu_search')
    expect(fetchQuota).toHaveBeenCalledTimes(1)

    clock = 1500
    await guard.check('zhihu_search')
    expect(fetchQuota).toHaveBeenCalledTimes(2)
  })

  it('never blocks a call when the quota table cannot be read', async () => {
    const guard = new QuotaGuard({ fetchQuota: async () => { throw new Error('cli down') } })
    await expect(guard.check('zhihu_search')).resolves.toEqual({ ok: true })
  })

  it('ignores APIs it has no data for', async () => {
    const guard = new QuotaGuard({ fetchQuota: async () => table() })
    await expect(guard.check('unknown_api')).resolves.toEqual({ ok: true })
  })
})

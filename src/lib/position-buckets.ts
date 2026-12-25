import type { Position } from './types'
import { normTicker } from './plan'

type Bucket = NonNullable<Position['allocationBucket']>

export function isAllocationBucket(value: unknown): value is Bucket {
  return value === 'Growth' || value === 'CEFs' || value === 'High Yield' || value === 'Leveraged'
}

// Account-specific choices win. New accounts inherit a ticker's explicit
// category only when all saved choices agree; never guess across conflicts.
export function applyPositionBuckets(positions: Position[], overrides: Record<string, Bucket> = {}) {
  const bySymbol = new Map<string, Set<Bucket>>()
  const byAccount = new Map<string, Bucket>()
  const saved = overrides && typeof overrides === 'object' && !Array.isArray(overrides) ? overrides : {}
  for (const [key, bucket] of Object.entries(saved)) {
    if (!isAllocationBucket(bucket)) continue
    const split = key.lastIndexOf('|')
    if (split <= 0) continue
    const symbol = normTicker(key.slice(split + 1))
    if (!symbol) continue
    byAccount.set(`${key.slice(0, split)}|${symbol}`, bucket)
    const choices = bySymbol.get(symbol) ?? new Set<Bucket>()
    choices.add(bucket)
    bySymbol.set(symbol, choices)
  }
  for (const row of positions) {
    const symbol = normTicker(row.symbol)
    const exact = byAccount.get(`${row.accountId}|${symbol}`)
    const shared = bySymbol.get(symbol)
    // Keep an existing explicit choice when persisted data is invalid or absent.
    // Previously inferred shared choices must still clear when accounts conflict.
    const manual = row.allocationBucketSource !== 'shared' && isAllocationBucket(row.allocationBucket) ? row.allocationBucket : undefined
    row.allocationBucket = exact ?? manual ?? (shared?.size === 1 ? [...shared][0] : undefined)
    row.allocationBucketSource = exact || manual ? 'account' : row.allocationBucket ? 'shared' : undefined
  }
}

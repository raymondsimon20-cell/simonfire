import assert from 'node:assert/strict'
import { dividendStats, holdingsWithMetrics, positionMetrics } from '../src/lib/calc'
import { qty, shortDate, usd, num } from '../src/lib/format'
import { bucketStats } from '../src/lib/buckets'
import type { Position, Transaction } from '../src/lib/types'

const position = (id: string, accountId: string, symbol: string, extra: Partial<Position> = {}): Position => ({ id, accountId, symbol, name: symbol, shares: 10, avgCost: 5, lastPrice: 6, prevClose: 5.5, dividendsReceived: 99, ...extra })
const dividend = (id: string, accountId: string, symbol: string | undefined, date: string, amount: number): Transaction => ({ id, accountId, symbol, date, type: 'Dividend', description: 'Cash dividend', amount, units: 0, tags: [] })

const positions = [position('1', 'a', 'BRK.B'), position('2', 'b', 'BRK.B'), position('3', 'a', 'QQQY'), position('4', 'a', 'QQQY', { isOption: true }), position('5', 'a', 'NONE')]
const transactions = [
  dividend('t1', 'a', 'BRK/B', '2020-01-02', 1.1), dividend('t2', 'b', 'brk.b', '2020-01-02', 2.2),
  dividend('t3', 'a', 'QQQY', '2020-02-02', 3.3), dividend('t4', 'a', 'QQQY', '2020-03-02', -0.3),
  dividend('t5', 'a', 'QQQY', '2999-01-01', 500), dividend('t6', 'a', undefined, '2020-01-02', 7),
  { ...dividend('t7', 'a', 'QQQY', '2020-01-02', -40), type: 'Buy' as const, units: 5 },
]
// The one-pass version used by tables must agree with the per-holding version.
assert.deepEqual(holdingsWithMetrics(positions, transactions), positions.map((p) => ({ p, m: positionMetrics(p, transactions) })))
const [a, b, held, option, none] = holdingsWithMetrics(positions, transactions).map((row) => row.m.totalReturn - row.m.totalGain)
assert.ok(Math.abs(a - 1.1) < 1e-9 && Math.abs(b - 2.2) < 1e-9, 'accounts stay separate and symbol spellings match')
assert.ok(Math.abs(held - 3) < 1e-9, 'corrections count and future payments do not')
assert.equal(option, 0)
assert.equal(none, 0)

const now = new Date(), today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
assert.deepEqual(bucketStats(positions, transactions, dividendStats(positions, transactions, today)), bucketStats(positions, transactions), 'reusing income figures does not change buckets')

assert.equal(usd(-1234.5), '-$1,234.50')
assert.equal(usd(1234.5, { cents: false }), '$1,235')
assert.equal(num(1.5), '1.5000')
assert.equal(qty(45), '45')
assert.equal(qty(12.34567), '12.3457')
assert.equal(shortDate('2026-12-22'), 'Dec 22, 2026')
assert.equal(shortDate('bad'), 'Invalid Date')
console.log('Holding metrics and formatting tests passed')

import { strict as assert } from 'node:assert'
import { buildTrendHistory } from '../src/lib/trend-history'

const series = (length: number, value: (index: number) => number = (i) => i + 100) =>
  Array.from({ length }, (_, i) => ({ date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10), value: value(i) }))
const near = (actual: number | null | undefined, expected: number) => {
  assert.equal(typeof actual, 'number')
  assert.ok(Math.abs(actual! - expected) < 1e-12, `${actual} != ${expected}`)
}
const empty = { asOf: '', momentum1m: null, momentum3m: null, momentum6m: null, sma50Slope20: null, sma200Slope20: null, rsi14: null, drawdownFromHigh: null }
assert.deepEqual(buildTrendHistory([]), empty)
assert.deepEqual(buildTrendHistory([
  { date: '2024-02-30', value: 10 }, { date: '2023-02-29', value: 10 },
  { date: 'bad', value: 10 }, { date: '2024-1-01', value: 10 },
  { date: '2024-01-01T12:00:00Z', value: 10 },
  ...[0, -1, NaN, Infinity, -Infinity].map(value => ({ date: '2024-01-01', value })),
]), empty)

for (const [window, field] of [[21, 'momentum1m'], [63, 'momentum3m'], [126, 'momentum6m']] as const) {
  assert.equal(buildTrendHistory(series(window))[field], null)
  near(buildTrendHistory(series(window + 1))[field], (100 + window) / 100 - 1)
}
for (const [window, field] of [[50, 'sma50Slope20'], [200, 'sma200Slope20']] as const) {
  assert.equal(buildTrendHistory(series(window + 19))[field], null)
  const result = buildTrendHistory(series(window + 20))
  near(result[field], (100 + 20 + (window - 1) / 2) / (100 + (window - 1) / 2) - 1)
}
assert.equal(buildTrendHistory(series(14)).rsi14, null)
near(buildTrendHistory(series(15)).rsi14, 100)
near(buildTrendHistory(series(15, i => 100 - i)).rsi14, 0)
near(buildTrendHistory(series(15, () => 100)).rsi14, 50)
near(buildTrendHistory(series(15, i => 100 + (i % 2))).rsi14, 50)
near(buildTrendHistory(series(30, i => i < 15 ? 500 - i * 10 : 100)).rsi14, 50)
const mixed = series(15, i => 100 + (i % 2 ? 2 : i / 2))
const changes = mixed.slice(1).map((point, index) => point.value - mixed[index].value)
const gains = changes.reduce((sum, change) => sum + Math.max(0, change), 0)
const losses = changes.reduce((sum, change) => sum + Math.max(0, -change), 0)
near(buildTrendHistory(mixed).rsi14, 100 - 100 / (1 + gains / losses))
assert.equal(buildTrendHistory(series(251)).drawdownFromHigh, null)
near(buildTrendHistory(series(252, i => i === 0 ? 200 : 100)).drawdownFromHigh, -.5)
near(buildTrendHistory(series(253, i => i === 0 ? 200 : 100)).drawdownFromHigh, 0)

const flat = buildTrendHistory(series(252, () => 100))
for (const field of ['momentum1m', 'momentum3m', 'momentum6m', 'sma50Slope20', 'sma200Slope20', 'drawdownFromHigh'] as const) near(flat[field], 0)
near(flat.rsi14, 50)
const points = series(260)
const original = JSON.stringify(points)
assert.deepEqual(buildTrendHistory([...points].reverse()), buildTrendHistory(points))
assert.equal(JSON.stringify(points), original, 'input is not mutated')
assert.deepEqual(buildTrendHistory([...points, { date: points[0].date, value: NaN }, { date: '2024-02-30', value: 1000 }]), buildTrendHistory(points), 'invalid observations do not affect windows or overwrite valid closes')

assert.deepEqual(buildTrendHistory([...points, ...points]), buildTrendHistory(points), 'duplicate dates are not additional sessions')
const duplicate = [...series(22), { date: series(22)[21].date, value: 200 }]
near(buildTrendHistory(duplicate).momentum1m, 1)
assert.equal(buildTrendHistory([{ date: '2024-02-29', value: 1 }]).asOf, '2024-02-29')
assert.equal(buildTrendHistory([{ date: '2099-01-01', value: 1 }]).asOf, '2099-01-01', 'asOf comes only from supplied history, without a wall-clock cutoff')
assert.deepEqual(buildTrendHistory(points), buildTrendHistory(points), 'deterministic output')
console.log('Trend history: invalid data, dedupe, exact windows, SMA slopes, RSI, drawdown, flat history, immutability and deterministic dates passed')

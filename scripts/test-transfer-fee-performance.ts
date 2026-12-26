import assert from 'node:assert/strict'
import { test } from 'node:test'
import { snapshotFlows, hydrateSnapshotFlows, automaticBalances, snapshotMonth } from '../src/lib/balance-snapshots'
import { computeTwr, flowsByDate, twrForScope } from '../src/lib/twr'
import { flowContext, monthlyReturn, statementHistory } from '../src/lib/statement-history'
import { incomeAndRealizedGains, incomePerformance, recordedIncomePerformance } from '../src/lib/income-performance'
import { fundingTransfers } from '../src/lib/funding-review'
import type { Account, BalanceSnapshot, Transaction, TwrSeries } from '../src/lib/types'

const account = (id: string, mask: string): Account => ({ id, mask, broker: 'Schwab', name: id, fullName: id, type: 'Individual', isMargin: false, cash: 0, marginBalance: 0 })
const accounts = [account('a', '1234'), account('b', '5678')]
const leg = (id: string, accountId: string, date: string, type: Transaction['type'], amount: number, fee?: number): Transaction => ({
  id, accountId, date, type, amount, description: 'Own account transfer', units: 0, tags: [],
  fundingReview: { kind: 'internal', pairId: 'fee-group', ...(fee ? { fee } : {}) },
})
// The full group crosses a month boundary and pays exactly $2, not $1,002, in costs.
const outgoing = leg('out', 'a', '2026-06-30', 'Withdrawal', -1002, 2)
const incoming = leg('in', 'b', '2026-07-02', 'Contribution', 1000)
const pool = [outgoing, incoming]
const point = (accountMask: string, date: string, equity: number): BalanceSnapshot => ({
  accountMask, date, equity, cash: equity, marginDebt: 0, capturedAt: `${date}T22:00:00Z`, monthEnd: true, source: 'sync',
  flows: { deposits: 0, withdrawals: 0, dividendsInterest: 0, expenses: 0, available: false, reviewRequired: false },
})

test('snapshot separates a confirmed gross withdrawal into principal and fee before selecting its month', () => {
  const flows = snapshotFlows(pool, 'a', '2026-06-30', true)
  assert.equal(flows.withdrawals, -1000)
  assert.equal(flows.expenses, -2)
  assert.equal(flows.reviewRequired, false)
  assert.equal(snapshotFlows(pool, 'b', '2026-07-31', true).deposits, 1000)
})

test('hydration keeps global proof and leaves no invented market gain in the snapshot bridge', () => {
  const saved = [snapshotMonth(point('1234', '2026-05-31', 10000)), snapshotMonth(point('1234', '2026-06-30', 8998))]
  const hydrated = hydrateSnapshotFlows(saved, accounts, pool)
  const june = automaticBalances(hydrated, []).find(row => row.month === '2026-06')!
  assert.equal(june.withdrawals, -1000)
  assert.equal(june.expenses, -2)
  assert.equal(june.marketChange, 0)
  assert.equal(june.openingEquity! + june.withdrawals + june.expenses + june.marketChange, june.closingEquity)
})

test('invalid groups never confirm a fee or funding amount in snapshots', () => {
  for (const rows of [[outgoing], [outgoing, { ...incoming, amount: 900 }]]) {
    const flows = snapshotFlows(rows, 'a', '2026-06-30', true)
    assert.equal(flows.reviewRequired, true)
    assert.equal(flows.withdrawals, 0)
    assert.equal(flows.expenses, 0)
  }
})

test('ambiguous reference matches and explicit bookkeeping are not confirmed snapshot flows', () => {
  const pending = { ...outgoing, amount: -1000, fundingReview: undefined, description: 'ACCOUNT TRANSFER REF TRACE-123456' }
  const deposit = { ...incoming, date: '2026-06-30', fundingReview: undefined, description: pending.description }
  const flows = snapshotFlows([pending, deposit, { ...deposit, id: 'duplicate-in' }], 'a', '2026-06-30', true)
  assert.equal(flows.reviewRequired, true)
  assert.equal(flows.withdrawals, 0)
  const bookkeeping = snapshotFlows([{ ...pending, fundingReview: { kind: 'bookkeeping' } }], 'a', '2026-06-30', true)
  assert.equal(bookkeeping.withdrawals, 0)
  assert.equal(bookkeeping.reviewRequired, false)
})

test('daily TWR neutralizes dated principal while retaining the fee across transit days', () => {
  const flows = flowsByDate(pool)
  assert.equal(flows.get('2026-06-30'), -1000)
  assert.equal(flows.get('2026-07-02'), 1000)
  const result = computeTwr([{ date: '2026-06-29', value: 20000 }, { date: '2026-06-30', value: 18998 }, { date: '2026-07-02', value: 19998 }], flows)
  assert.equal(result.gainUsd, -2)
  assert.ok(Math.abs(result.twrPct - (-2 / 20000)) < 1e-12)
})

test('account TWR establishes fee proof before scoping and a cutoff before the incoming leg', () => {
  const stored: TwrSeries = { all: [], byAccount: { a: [{ date: '2026-06-29', value: 10000 }, { date: '2026-06-30', value: 8998 }] }, generatedAt: '' }
  const result = twrForScope(stored, 'a', pool, '2026-06-30')
  assert.equal(result.gainUsd, -2)
  assert.ok(Math.abs(result.twrPct - (-2 / 10000)) < 1e-12)
})

test('income performance assigns an embedded fee to costs instead of option cash or price change', () => {
  const result = incomePerformance([{ date: '2026-06-29', value: 20000 }, { date: '2026-07-02', value: 19998 }], pool)!
  assert.equal(result.costs, 2)
  assert.equal(result.withdrawals, 1000)
  assert.equal(result.optionCash, 0)
  assert.equal(result.investmentChange, -2)
  assert.equal(result.netIncome, -2)
  assert.equal(result.priceChange, 0)
})

test('earnings retain the fee when the receiving leg falls outside the report window', () => {
  const result = incomeAndRealizedGains(pool, '2026-06-01', '2026-06-30')
  assert.equal(result.fees, 2)
  assert.equal(result.net, -2)
  assert.equal(incomeAndRealizedGains([outgoing], '2026-06-01', '2026-06-30').fees, 0)
})

test('recorded performance reports only transfer principal as internal out and charges the snapshot fee once', () => {
  const saved = [snapshotMonth(point('1234', '2026-05-31', 10000)), snapshotMonth(point('1234', '2026-06-30', 8998))]
  const rows = statementHistory([], accounts, 'a', hydrateSnapshotFlows(saved, accounts, pool))
  const result = recordedIncomePerformance(rows, [outgoing], '2026-06', pool)!
  assert.equal(result.costs, 2)
  assert.equal(result.internalOut, 1000)
  assert.ok(result.withdrawals === 0)
  assert.equal(result.investmentChange, -2)
  assert.equal(result.priceChange, 0)
})

test('scoped consumers reuse global proof instead of losing fees with the other account', () => {
  const ids = fundingTransfers(pool).ids
  assert.equal(flowsByDate([outgoing], ids).get(outgoing.date), -1000)
  assert.equal(flowContext([outgoing], ids).daily.get(outgoing.date), -1000)
  const result = incomePerformance([{ date: '2026-06-29', value: 10000 }, { date: '2026-06-30', value: 8998 }], [outgoing], ids)!
  assert.equal(result.investmentChange, -2)
  assert.equal(result.costs, 2)
  assert.equal(result.withdrawals, 1000)
  assert.equal(result.optionCash, 0)
  assert.equal(incomeAndRealizedGains([outgoing], '2026-06-01', '2026-06-30', ids).fees, 2)
})

test('dated recorded flow context neutralizes principal, not costs, in an account month', () => {
  const saved = [snapshotMonth(point('1234', '2026-05-31', 10000)), snapshotMonth(point('1234', '2026-06-30', 8998))]
  const june = statementHistory([], accounts, 'a', hydrateSnapshotFlows(saved, accounts, pool)).find(row => row.month === '2026-06')!
  const context = flowContext([outgoing], fundingTransfers(pool).ids)
  const result = monthlyReturn(june, context)!
  assert.equal(result.gain, -2)
  assert.ok(Math.abs(result.r - (-2 / (10000 - 1000 / 60))) < 1e-12)
  const combined = flowContext(pool)
  assert.equal(combined.daily.get('2026-06-30'), -1000)
  assert.equal(combined.daily.get('2026-07-02'), 1000)
})

test('split recipients and a separate fee record retain each cost exactly once', () => {
  const split = [outgoing, { ...incoming, amount: 600 }, { ...incoming, id: 'in-2', amount: 400, date: '2026-07-03' }]
  const fee: Transaction = { ...outgoing, id: 'separate-fee', type: 'Fee', amount: -3, fundingReview: undefined }
  const result = incomePerformance([{ date: '2026-06-29', value: 20000 }, { date: '2026-07-03', value: 19995 }], [...split, fee])!
  assert.equal(result.costs, 5)
  assert.equal(result.investmentChange, -5)
  assert.equal(result.priceChange, 0)
  assert.equal(snapshotFlows(split, 'a', '2026-06-30', true).expenses, -2)
})

test('unresolved groups do not neutralize invented daily flows or recognize an unverified fee', () => {
  assert.equal(flowsByDate([outgoing]).size, 0)
  assert.equal(flowContext([outgoing]).daily.size, 0)
  const result = incomePerformance([{ date: '2026-06-29', value: 10000 }, { date: '2026-06-30', value: 8998 }], [outgoing])!
  assert.equal(result.costs, 0)
  assert.equal(result.needsReview, 1)
  assert.equal(result.investmentChange, -1002)
})

test('same-day confirmed Transfer categories cancel principal while retaining the fee', () => {
  const rows = pool.map(t => ({ ...t, type: 'Transfer' as const, date: '2026-06-30' }))
  assert.equal(flowsByDate(rows).get('2026-06-30'), 0)
  assert.equal(flowContext(rows).daily.get('2026-06-30'), 0)
  assert.equal(snapshotFlows(rows, 'a', '2026-06-30', true).withdrawals, -1000)
  assert.equal(snapshotFlows(rows, 'b', '2026-06-30', true).deposits, 1000)
  const result = incomePerformance([{ date: '2026-06-29', value: 20000 }, { date: '2026-06-30', value: 19998 }], rows)!
  assert.equal(result.costs, 2)
  assert.equal(result.investmentChange, -2)
  assert.equal(result.optionCash, 0)
  assert.equal(result.needsReview, 0)
})

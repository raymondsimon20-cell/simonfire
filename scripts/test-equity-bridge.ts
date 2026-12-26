import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bridgeTransactions, cashFlow, ledgerKpis, monthClose, portfolioSummary } from '../src/lib/calc'
import { fundingTransfers } from '../src/lib/funding-review'
import type { Transaction, TxnType } from '../src/lib/types'
const txn = (id: string, type: TxnType, amount: number, extra: Partial<Transaction> = {}): Transaction => ({ id, type, amount, accountId: 'a', date: '2026-06-15', description: '', units: 0, tags: [], ...extra })
const transactions = [
  txn('deposit', 'Contribution', 1000), txn('dividend', 'Dividend', 100), txn('interest', 'Interest', 5),
  txn('margin', 'Interest', -10), txn('fee', 'Fee', -2), txn('bill', 'Bill Payment', -40),
  txn('withdrawal', 'Withdrawal', -30), txn('tax', 'Tax Withholding', -3), txn('other', 'Other', 4),
  txn('gain', 'Sell', 500, { pl: 50 }), txn('loss', 'Sell', 100, { pl: -20 }),
  txn('missing', 'Sell', 200), txn('opening', 'Sell', 300, { positionEffect: 'Opening' }),
  txn('buy', 'Buy', -500), txn('transfer', 'Transfer', 200),
  txn('prior', 'Dividend', 999, { date: '2026-05-31' }), txn('next', 'Dividend', 999, { date: '2026-07-01' }),
]
const close = monthClose([], transactions, 'all', '2026-06', portfolioSummary([], [], 'all', transactions))
for (const step of [1, 2, 3]) {
  const rows = bridgeTransactions(transactions, close.ym, step)
  assert.equal(rows.reduce((sum, row) => sum + row.value, 0), close.bridge[step].value)
  assert.ok(rows.every((row) => row.transaction.date.startsWith('2026-06')))
}
assert.equal(close.bridge[2].value, 50,'outside funding and unclassified activity are not operating income/expense')
assert.equal(close.bridge[3].value, 30)
assert.deepEqual(bridgeTransactions(transactions, close.ym, 3).map((r) => r.transaction.id), ['gain', 'loss', 'missing'])
assert.deepEqual(bridgeTransactions(transactions, close.ym, 4), [])
assert.deepEqual(bridgeTransactions([], close.ym, 2), [])
console.log('equity bridge tests passed')

// Broker balances, including zero, override independently priced holdings.
const account = { id: 'a', broker: 'Schwab', name: 'A', fullName: 'A', mask: '1', type: 'Margin' as const, isMargin: true, cash: 0, marginBalance: 69886.43, equity: 72240.03 }
const position = { id: 'p', accountId: 'a', symbol: 'TEST', name: 'Test', shares: 1, avgCost: 100000, lastPrice: 143971.46, prevClose: 143000, dividendsReceived: 0 }
const reported = portfolioSummary([position], [account], 'all', [])
assert.equal(reported.net, 72240.03)
assert.equal(reported.gross, 142126.46)
assert.equal(portfolioSummary([position], [{ ...account, equity: 0 }], 'all', []).net, 0)
assert.equal(portfolioSummary([position], [{ ...account, equity: undefined }], 'all', []).net, 74085.03)
assert.equal(close.historyAvailable, false)
assert.equal(close.marketOther, 0) // no pseudo market result

test('month-close operating bridge and details preserve explicit split-transfer fees', () => {
  const rows: Transaction[] = [
    txn('fee-out', 'Withdrawal', -1002, { date: '2026-06-30', fundingReview: { kind: 'internal', pairId: 'split', fee: 2 } }),
    txn('fee-in1', 'Contribution', 600, { date: '2026-07-01', accountId: 'b', fundingReview: { kind: 'internal', pairId: 'split' } }),
    txn('fee-in2', 'Contribution', 400, { date: '2026-07-02', accountId: 'b', fundingReview: { kind: 'internal', pairId: 'split' } }),
  ]
  const close = monthClose([], rows, 'all', '2026-06', portfolioSummary([], [], 'all', rows))
  assert.equal(close.bridge[2].value, -2)
  assert.deepEqual(bridgeTransactions(rows, '2026-06', 2).map(r => [r.transaction.id, r.value]), [['fee-out', -2]])
  assert.equal(cashFlow(rows, '2026-06-01', '2026-06-30').totalExpenses, 2)
  const july = monthClose([], rows, 'all', '2026-07', portfolioSummary([], [], 'all', rows))
  assert.equal(july.bridge[1].value, 0)
  assert.deepEqual(bridgeTransactions(rows, '2026-07', 1), [])
})

test('bridge contributions and cash flow exclude unresolved deposits and household transfers', () => {
  const rows: Transaction[] = [
    txn('pay', 'W-2', 1000),
    txn('gift', 'Contribution', 200),
    txn('pending', 'Contribution', 9000, { description: 'ACCOUNT TRANSFER awaiting evidence' }),
    txn('orphan', 'Contribution', 8000, { fundingReview: { kind: 'internal', pairId: 'missing' } }),
    txn('negative', 'Contribution', -40),
    txn('out', 'Withdrawal', -500, { description: 'ACCOUNT TRANSFER REF UNIQUE-123' }),
    txn('in', 'Contribution', 500, { accountId: 'b', description: 'ACCOUNT TRANSFER REF UNIQUE-123' }),
  ]
  const close = monthClose([], rows, 'all', '2026-06', portfolioSummary([], [], 'all', rows))
  assert.equal(close.bridge[1].value, 1200)
  assert.deepEqual(bridgeTransactions(rows, '2026-06', 1).map(r => r.transaction.id).sort(), ['gift', 'pay'])
  assert.equal(cashFlow(rows, '2026-06-01', '2026-06-30').contributions, 1200)
})

test('month-close matches the full pool before account selection while account cash retains transfer principal', () => {
  const rows: Transaction[] = [
    txn('pay-a', 'W-2', 1000),
    txn('pay-b', 'W-2', 2000, { accountId: 'b' }),
    txn('out', 'Withdrawal', -1002, { fundingReview: { kind: 'internal', pairId: 'scope', fee: 2 } }),
    txn('in', 'Contribution', 1000, { accountId: 'b', fundingReview: { kind: 'internal', pairId: 'scope' } }),
    txn('div-a', 'Dividend', 10),
    txn('div-b', 'Dividend', 20, { accountId: 'b' }),
  ]
  const summary = portfolioSummary([], [], 'all', rows)
  const accountA = monthClose([], rows, 'a', '2026-06', summary)
  const accountB = monthClose([], rows, 'b', '2026-06', summary)
  assert.equal(accountA.bridge[1].value, 1000)
  assert.equal(accountA.bridge[2].value, 8)
  assert.equal(accountB.bridge[1].value, 2000, 'a received household transfer is account cash, not a new contribution')
  assert.equal(accountB.bridge[2].value, 20)
  assert.deepEqual(bridgeTransactions(rows, '2026-06', 1, 'a').map(r => r.transaction.id), ['pay-a'])
  assert.deepEqual(bridgeTransactions(rows, '2026-06', 1, 'b').map(r => r.transaction.id), ['pay-b'])
  assert.deepEqual(bridgeTransactions(rows, '2026-06', 2, 'a').map(r => [r.transaction.id, r.value]), [['out', -2], ['div-a', 10]])
  const ids = fundingTransfers(rows).ids
  const selectedA = rows.filter(t => t.accountId === 'a')
  assert.equal(monthClose([], selectedA, 'a', '2026-06', summary, [], [], {}, ids).bridge[2].value, 8, 'preselected rows can use full-pool evidence')
  assert.deepEqual(bridgeTransactions(selectedA, '2026-06', 2, 'a', ids).map(r => [r.transaction.id, r.value]), [['out', -2], ['div-a', 10]])
  assert.equal(ledgerKpis(rows.filter(t => t.accountId === 'a'), ids).netCashMovement, 8)
  assert.equal(ledgerKpis(rows.filter(t => t.accountId === 'b'), ids).netCashMovement, 3020)
})

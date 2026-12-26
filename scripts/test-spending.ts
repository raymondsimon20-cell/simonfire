import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { averageMonthlyContributions, averagePortfolioSpending, spendingExclusionKey } from '../src/lib/spending'
import { fundingTransfers } from '../src/lib/funding-review'
import { isPayrollDeposit } from '../src/lib/transaction-classification'
import type { Transaction, TxnType } from '../src/lib/types'

const txn = (id: string, date: string, type: TxnType, amount: number): Transaction => ({ id, date, type, amount, accountId: 'a1', description: type, units: 0, tags: [] })
const result = averagePortfolioSpending([
  txn('partial', '2025-09-12', 'Withdrawal', -9_999),
  txn('oct-bill', '2025-10-02', 'Bill Payment', -1_000),
  txn('nov-withdrawal', '2025-11-15', 'Withdrawal', -2_000),
  txn('buy', '2025-12-01', 'Buy', -100_000),
  txn('tax', '2026-01-01', 'Tax Withholding', -5_000),
  txn('transfer', '2026-02-01', 'Transfer', -10_000),
  txn('margin-interest', '2026-03-01', 'Interest', -550),
  txn('fee', '2026-04-01', 'Fee', -55),
  txn('positive-interest', '2026-05-01', 'Interest', 100),
], '2026-09-12')

assert.ok(result)
assert.equal(result.months, 11)
assert.equal(result.total, 1_605, 'funding withdrawals are not living spending')
assert.equal(result.monthlyAverage, 145.91)
assert.equal(result.transactionCount, 3)
assert.equal(result.livingSpending, 1_000)
assert.equal(result.marginInterest, 550)
assert.equal(result.fees, 55)
assert.equal(result.taxWithholding, 5_000)
assert.equal(result.from, '2025-10')
assert.equal(result.to, '2026-08')
const excludedWithdrawal = txn('excluded', '2026-02-03', 'Withdrawal', -1_100)
const excluded = averagePortfolioSpending([
  txn('start', '2025-10-01', 'Other', 1),
  excludedWithdrawal,
], '2026-09-12', [spendingExclusionKey(excludedWithdrawal)])
assert.ok(excluded)
assert.equal(excluded.total, 0)
assert.equal(averagePortfolioSpending([], '2026-09-12'), null)
// Contributions: partial first month and the current month are skipped,
// internal transfers and non-deposit types are ignored.
const deposits = averageMonthlyContributions([
  txn('dep-partial', '2025-09-12', 'Contribution', 9_999),
  txn('dep-oct', '2025-10-01', 'Contribution', 3_000),
  txn('dep-nov', '2025-11-01', 'Contribution', 3_000),
  txn('dep-internal', '2025-11-20', 'Contribution', 5_000),
  txn('dep-div', '2025-12-01', 'Dividend', 800),
  txn('dep-neg', '2026-01-01', 'Contribution', -50),
  txn('dep-aug', '2026-08-15', 'Contribution', 5_000),
  txn('dep-current', '2026-09-05', 'Contribution', 7_000),
], '2026-09-12', new Set(['dep-internal']))
assert.ok(deposits)
assert.equal(deposits.months, 11)
assert.equal(deposits.total, 11_000)
assert.equal(deposits.monthlyAverage, +(11_000 / 11).toFixed(2))
assert.equal(deposits.transactionCount, 3)
assert.equal(averageMonthlyContributions([txn('only', '2026-09-02', 'Contribution', 100)], '2026-09-12'), null)
// A loan deposit is outside money but not a contribution, and a loan
// repayment is not living spending.
const withLoan = [txn('w2', '2026-07-01', 'Contribution', 4_000), txn('loan', '2026-07-10', 'Loan', 20_000), txn('repay', '2026-08-10', 'Loan', -1_000)]
assert.equal(averageMonthlyContributions(withLoan, '2026-09-12')!.total, 4_000)
assert.equal(averagePortfolioSpending(withLoan, '2026-09-12')!.total, 0)
// W-2 counts as a contribution by default; the FIRE salary average uses W-2 only.
const paychecks = [txn('pay', '2026-07-01', 'W-2', 4_000), txn('gift', '2026-07-03', 'Contribution', 1_000), txn('loan2', '2026-07-05', 'Loan', 9_000)]
assert.equal(averageMonthlyContributions(paychecks, '2026-09-12')!.total, 5_000)
assert.equal(averageMonthlyContributions(paychecks, '2026-09-12', new Set(), ['W-2'])!.total, 4_000)
assert.equal(averageMonthlyContributions(paychecks, '2026-09-12', new Set(), ['W-2'])!.transactionCount, 1)
for (const d of ['ACH Deposit — Payroll', 'DFAS-CLEVELAND MIL PAY', 'DIR DEP ACME', 'Direct Deposit Salary']) assert.ok(isPayrollDeposit(d, 100), d)
for (const d of ['TRANSFER FUNDS FROM SCHWAB BANK', 'LOAN PROCEEDS', 'MONEYLINK DEPOSIT']) assert.ok(!isPayrollDeposit(d, 100), d)
assert.ok(!isPayrollDeposit('PAYROLL', -100))
console.log('portfolio spending tests passed')

test('spending excludes external funding and unresolved saved withdrawals', () => {
  const rows: Transaction[] = [
    txn('start', '2026-06-01', 'Dividend', 1),
    txn('bill', '2026-07-10', 'Bill Payment', -100),
    { ...txn('outside', '2026-07-11', 'Withdrawal', -2000), fundingReview: { kind: 'external', purpose: 'funding' } },
    { ...txn('pending', '2026-07-12', 'Withdrawal', -3000), fundingReview: { kind: 'internal', pairId: 'missing' } },
    txn('interest', '2026-07-13', 'Interest', -5),
  ]
  const result = averagePortfolioSpending(rows, '2026-09-12')!
  assert.equal(result.total, 105)
  assert.equal(result.livingSpending, 100)
  assert.equal(result.monthlyAverage, 35)
  assert.equal(result.transactionCount, 2)
})

test('spending preserves confirmed split-transfer fees across month and account selection', () => {
  const rows: Transaction[] = [
    txn('start', '2026-07-01', 'Dividend', 1),
    { ...txn('out', '2026-08-31', 'Withdrawal', -1002), fundingReview: { kind: 'internal', pairId: 'fee-split', fee: 2 } },
    { ...txn('in1', '2026-09-01', 'Contribution', 600), accountId: 'a2', fundingReview: { kind: 'internal', pairId: 'fee-split' } },
    { ...txn('in2', '2026-09-01', 'Contribution', 400), accountId: 'a2', fundingReview: { kind: 'internal', pairId: 'fee-split' } },
  ]
  const result = averagePortfolioSpending(rows, '2026-09-12')!
  assert.equal(result.total, 2, 'the current-month partners still establish proof for the prior month fee')
  assert.equal(result.fees, 2)
  assert.equal(result.livingSpending, 0)
  const ids = fundingTransfers(rows).ids
  assert.equal(averagePortfolioSpending(rows.filter(t => t.accountId === 'a1'), '2026-09-12', [], ids)!.total, 2)
  assert.equal(averagePortfolioSpending(rows, '2026-09-12', [spendingExclusionKey(rows[1])])!.total, 0)
})

test('monthly contributions exclude pending and household transfers before selecting complete months', () => {
  const rows: Transaction[] = [
    txn('pay', '2026-07-01', 'W-2', 4000),
    txn('gift', '2026-08-02', 'Contribution', 1000),
    { ...txn('pending', '2026-08-03', 'Contribution', 9000), description: 'ACCOUNT TRANSFER awaiting partner' },
    { ...txn('orphan', '2026-08-04', 'Contribution', 8000), fundingReview: { kind: 'internal', pairId: 'missing' } },
    { ...txn('out', '2026-08-31', 'Withdrawal', -5000), description: 'ACCOUNT TRANSFER REF MONTH-123' },
    { ...txn('in', '2026-09-01', 'Contribution', 5000), accountId: 'a2', description: 'ACCOUNT TRANSFER REF MONTH-123' },
    { ...txn('early-out', '2026-06-30', 'Withdrawal', -6000), description: 'ACCOUNT TRANSFER REF EARLY-123' },
    { ...txn('early-in', '2026-07-01', 'Contribution', 6000), accountId: 'a2', description: 'ACCOUNT TRANSFER REF EARLY-123' },
  ]
  const result = averageMonthlyContributions(rows, '2026-09-12')!
  assert.equal(result.total, 5000)
  assert.equal(result.months, 2)
  assert.equal(result.monthlyAverage, 2500)
  assert.equal(result.transactionCount, 2)
  const ids = fundingTransfers(rows).ids
  assert.equal(averageMonthlyContributions(rows.filter(t => t.accountId === 'a2'), '2026-09-12', ids)!.total, 0)
  assert.equal(averageMonthlyContributions(rows, '2026-09-12', ids, ['W-2'])!.total, 4000)
})

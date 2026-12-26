import { strict as assert } from 'node:assert'
import { incomePerformance, incomeAndRealizedGains, internalTransferIds, recordedIncomePerformance } from '../src/lib/income-performance'
import { statementHistory } from '../src/lib/statement-history'
import { equityGrowth } from '../src/lib/equity-growth'
import { fundingTransfers, saveFundingReview, saveFundingGroup } from '../src/lib/funding-review'
import { applyTransactionOverrides, cleanTransactionOverrides } from '../src/lib/transaction-overrides'
import type { AppData } from '../src/lib/types'
import type { Account } from '../src/lib/types'
import type { Transaction, TxnType } from '../src/lib/types'

const txn = (type: TxnType, amount: number, date = '2026-06-01', symbol?: string): Transaction => ({ id: `${type}-${amount}`, accountId: 'a', date, type, amount, symbol, description: '', units: 0, tags: [] })
const points = [{ date: '2026-04-08', value: 334 }, { date: '2026-09-16', value: 72140.60 }]
const transactions = [txn('Contribution', 132762.69), txn('Withdrawal', -60006.34), txn('Dividend', 6037.42), txn('Fee', -575.84)]
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`)
// Arithmetic fixture based on the supplied statement; not a claim of data parity.
const r = incomePerformance(points, transactions)!
close(r.investmentChange, -949.75)
close(r.priceChange, -6411.33)
close(r.netIncome, 5461.58)
close(r.retained, -60956.09)
close(r.end.value, r.start.value + r.contributions - r.withdrawals + r.investmentChange + r.optionCash)
// A new deposit cannot improve investment performance or retained results.
const deposit = incomePerformance([points[0], { ...points[1], value: points[1].value + 10000 }], [...transactions, txn('Contribution', 10000)])!
close(deposit.investmentChange, r.investmentChange)
close(deposit.retained, r.retained)
// High cash coverage can coexist with capital depletion.
const erosion = incomePerformance([{ date: '2026-01-01', value: 10000 }, { date: '2026-07-01', value: 9000 }], [txn('Dividend', 1000), txn('Bill Payment', -800)])!
close(erosion.incomeAfterWithdrawals, 200)
close(erosion.investmentChange, -200)
close(erosion.priceChange, -1200)
close(erosion.retained, -1000)
// Option cash is explicitly separated, never mislabeled as a contribution or gain.
const option = incomePerformance([points[0], { ...points[1], value: points[1].value + 200 }], [...transactions, txn('Sell', 200, '2026-06-01', 'SPY 260619C00600000')])!
close(option.optionCash, 200)
close(option.investmentChange, r.investmentChange)
// Start is an existing end-of-day balance; include only later transactions.
const boundary = incomePerformance(points, [...transactions, txn('Dividend', 100, '2026-04-08'), txn('Dividend', 200, '2026-09-17'), txn('Interest', 25, '2026-09-16'), txn('Interest', -10), txn('Tax Withholding', -5), txn('Fee', 2), txn('Other', 0)])!
close(boundary.dividends, 6037.42)
close(boundary.interest, 25)
close(boundary.costs, 583.84)
close(boundary.taxes, 5)
assert.equal(boundary.needsReview, 1)
assert.deepEqual(incomePerformance([...points].reverse(), transactions), r)
assert.equal(incomePerformance([], transactions), null)
assert.equal(incomePerformance([points[0]], transactions), null)
assert.equal(incomePerformance([points[0], points[0]], transactions), null)
assert.equal(incomePerformance([points[0], { ...points[1], value: NaN }], transactions), null)
console.log('income performance tests passed')

// Primary plan metric: keep spending and taxes deducted, remove only funding.
{
  const account = (id: string, mask: string): Account => ({ id, mask, broker: 'Schwab', name: id, fullName: id, type: 'Margin', isMargin: true, cash: 0, marginBalance: 0 })
  const accounts = [account('a', '1111'), account('b', '2222')]
  const statement = (month: string, openingEquity: number, closingEquity: number, deposits: number, accountMask = '1111') => ({ id: `${month}-${accountMask}`, month, openingEquity, closingEquity, deposits, accountMask, withdrawals: -800, dividendsInterest: 100, expenses: -50, marketChange: 0, source: 'Schwab statement' as const, fileName: 'fixture', importedAt: '2026-09-22' })
  const calculate = (balances: ReturnType<typeof statement>[], txns: Transaction[] = [], scope = 'a', from = '') => equityGrowth(statementHistory(balances, accounts, scope), txns, accounts, from, '2026-09-22')
  const base = [statement('2026-07', 10000, 12500, 3000), statement('2026-08', 12500, 15000, 3000)]
  const r = calculate(base, [txn('Tax Withholding', -500, '2026-08-15')])
  assert.equal(r.totalGrowth, 5000, 'accumulation growth includes new contributions')
  assert.equal(r.value, -1000, 'paychecks cannot masquerade as growth; spending and taxes stay deducted')
  assert.equal(r.outsideContributions, 6000)
  assert.equal(r.estimated, false)
  assert.equal(r.months.reduce((n, m) => n + m.value, 0), r.value)
  assert.equal(calculate([statement('2026-08', 15000, 15100, 0)]).value, 100)
  assert.equal(calculate([statement('2026-08', 15000, 15000, 0)]).value, 0)
  assert.equal(calculate([statement('2026-08', 0, 1000, 900)]).value, 100, 'new account can begin at zero')
  assert.equal(calculate(base, [], 'a', '2026-08').value, -500)
  assert.equal(calculate(base, [], 'a', '2026-08').totalGrowth, 2500)
  assert.equal(calculate([], []).value, null)
  assert.equal(calculate(base, [], 'all').value, null, 'missing second account must not yield a whole-portfolio result')
  assert.equal(calculate([base[0], statement('2026-09', 12500, 15000, 3000)]).value, null)
  assert.equal(calculate([base[0], statement('2026-08', 14000, 15000, 3000)]).value, null, 'opening discontinuity is not investment growth')
  assert.equal(calculate([{ ...base[0], closingEquity: NaN }]).value, null)
  const rows = statementHistory(base, accounts, 'a')
  assert.equal(equityGrowth([{ ...rows[0], flowsAvailable: false }], [], accounts).value, null)
  assert.equal(equityGrowth([{ ...rows[0], flowsAvailable: false }], [], accounts).totalGrowth, 2500, 'missing cash-flow detail must not hide observed accumulation progress')
  assert.equal(equityGrowth([{ ...rows[0], openingEquity: undefined }], [], accounts).value, null)
  const balances = [{ ...statement('2026-08', 10000, 5000, 0), withdrawals: -5000 }, { ...statement('2026-08', 2000, 11000, 8000, '2222'), withdrawals: 0 }]
  const transfer = [
    { ...txn('Withdrawal', -5000, '2026-08-10'), id: 'out',description:'ACCOUNT TRANSFER REF PLAN-123' },
    { ...txn('Contribution', 5000, '2026-08-11'), id: 'in', accountId: 'b',description:'ACCOUNT TRANSFER REF PLAN-123' },
    { ...txn('Contribution', 3000, '2026-08-15'), id: 'paycheck', accountId: 'b' },
  ]
  const internal = calculate(balances, transfer, 'all')
  assert.equal(internal.value, 1000)
  assert.equal(internal.internalDeposits, 5000)
  assert.equal(internal.outsideContributions, 3000)
  assert.equal(internal.estimated, true, 'transfer matching is an estimate')
  assert.equal(calculate(balances, transfer, 'b').value, 1000, 'single account treats inbound transfer as outside its scope')
  const unknown = calculate(balances, [], 'all')
  assert.equal(unknown.value, null, 'unreconciled funding is not a confirmed loss headline')
  assert.equal(unknown.provisionalValue, -4000)
  assert.equal(unknown.ending - unknown.beginning, 4000, 'total equity growth still counts contributions')
  assert.equal(unknown.fundingNeedsReview, true)
  assert.equal(unknown.totalGrowth, 4000)
  assert.equal(unknown.estimated, true)
  assert.equal(unknown.funding[1].deposits, 8000)
  assert.equal(unknown.funding[1].ledgerDeposits, 0)
  assert.match(unknown.funding[1].issues.join(' '), /Deposit transactions do not reconcile/)
  assert.equal(calculate(balances, [...transfer, { ...transfer[0], date: '2026-08-20', id: 'out2' }, { ...transfer[1], date: '2026-08-21', id: 'in2' }], 'all').value, null, 'duplicate transfer details cannot exceed statement deposits')
  const multi = statementHistory(balances, accounts, 'all')
  const mismatched = { ...multi[0], statements: multi[0].statements.map((s, i) => ({ ...s, asOf: `2026-08-${i ? '30' : '31'}` })) }
  assert.equal(equityGrowth([mismatched], transfer, accounts).value, null, 'account endpoints must align')
  const current = { ...rows[1], month: '2026-09', asOf: '2026-09-22', statements: rows[1].statements.map((s) => ({ ...s, month: '2026-09', asOf: '2026-09-22', source: 'Automatic snapshot' as const })) }
  const mtd = equityGrowth([current], [], accounts, '', '2026-09-22')
  assert.equal(mtd.value, -500)
  assert.equal(mtd.to, '2026-09-22')
  assert.equal(mtd.estimated, true)
  assert.equal(equityGrowth([current], [], accounts, '', '2026-09-21').value, null)
  const evening = { ...current, asOf: '2026-09-23T00:30:00Z', statements: current.statements.map((s) => ({ ...s, asOf: '2026-09-23T00:30:00Z' })) }
  const eveningResult = equityGrowth([evening], [txn('Contribution', 9999, '2026-09-23')], accounts, '', '2026-09-22')
  assert.equal(eveningResult.value, -500, 'fresh evening sync is not a future balance')
  assert.equal(eveningResult.to, '2026-09-22')
  const acrossMidnight = { ...multi[0], asOf: '2026-08-31T23:59:00Z', statements: multi[0].statements.map((s, i) => ({ ...s, asOf: i ? '2026-09-01T00:01:00Z' : '2026-08-31T23:59:00Z' })) }
  const aligned = equityGrowth([acrossMidnight], transfer, accounts, '', '2026-08-31')
  assert.equal(aligned.value, 1000, 'UTC midnight during sync does not split account reporting dates')
  assert.equal(aligned.to, '2026-08-31')
  const realMismatch = equityGrowth([mismatched], transfer, accounts, '', '2026-09-22')
  assert.equal(realMismatch.value, null)
  assert.match(realMismatch.reason, /different reporting dates/)
  assert.match(realMismatch.reason, /a: 2026-08-31; b: 2026-08-30/)
  const trueFuture = equityGrowth([evening], [], accounts, '', '2026-09-21')
  assert.equal(trueFuture.value, null)
  assert.match(trueFuture.reason, /2026-09-22 is ahead of today’s brokerage date 2026-09-21/)
  const classifiedTransfers = transfer.map((t) => t.id === 'paycheck' ? t : { ...t, type: 'Transfer' as const })
  const repaired = calculate(balances, classifiedTransfers, 'all')
  assert.equal(repaired.value, 1000, 'explicit Transfer legs count as internal without reclassifying saved records')
  assert.equal(repaired.fundingNeedsReview, false)
  assert.equal(repaired.transferMatches.length, 1)
  assert.deepEqual(repaired.transferMatches[0], { incoming: classifiedTransfers[1], outgoing: classifiedTransfers[0] })
  const splitData={accounts,transactions:[{...classifiedTransfers[0]},{...classifiedTransfers[1],amount:3000},{...classifiedTransfers[1],id:'in-split',amount:2000},classifiedTransfers[2]]} as AppData
  assert.equal(saveFundingGroup(splitData,['out','in','in-split'],0,'split-history'),true)
  const splitResult=calculate(balances,splitData.transactions,'all')
  assert.equal(splitResult.transferGroups.length,1,'funding audit retains split groups rather than hiding them in pair-only data')
  assert.equal(splitResult.transferGroups[0].incoming.length,2)
  assert.equal(splitResult.internalDeposits,5000)
  assert.equal(splitResult.value,1000)
  const scopedSplit=calculate(balances,splitData.transactions,'b')
  assert.equal(scopedSplit.fundingNeedsReview,false,'global proof remains valid when selecting only the destination account')
  const pendingContribution=calculate(balances,transfer.map(t=>t.id==='in'?{...t,description:'TRANSFER awaiting counterpart'}:t),'all')
  assert.equal(pendingContribution.fundingNeedsReview,true,'a transfer-like contribution without reference proof still requires a decision')
  const noDoubleSubtract = statementHistory(balances, accounts, 'all').map((r) => ({ ...r, deposits: 3000, statements: r.statements.map((s) => ({ ...s, source: 'Automatic snapshot' as const, deposits: s.accountMask === '2222' ? 3000 : 0, withdrawals: 0 })) }))
  const snapshotTransfers = equityGrowth(noDoubleSubtract, classifiedTransfers, accounts, '', '2026-09-22')
  assert.equal(snapshotTransfers.value, 1000, 'snapshot already excludes Transfer cash from deposits; do not subtract it twice')
  assert.equal(snapshotTransfers.internalDeposits, 0)
  const bill = calculate(balances, transfer.map((t) => t.id === 'out' ? { ...t, type: 'Bill Payment' as const } : t), 'all')
  assert.equal(bill.internalDeposits, 0, 'bill payment matching a deposit amount is not transfer evidence')
  assert.equal(bill.value, null,'transfer-like deposit remains unresolved when its proposed partner is a bill')
  assert.equal(bill.provisionalValue,-4000)
  const ambiguous = calculate(balances, [...transfer, { ...transfer[1], id: 'another-deposit' }], 'all')
  assert.equal(ambiguous.value, null)
  assert.equal(ambiguous.transferMatches.length, 0, 'one withdrawal cannot choose arbitrarily between identical deposits')
  assert.match(ambiguous.funding.flatMap((f) => f.issues).join(' '), /Multiple equal cash movements/)
  const unmatched = calculate(balances, classifiedTransfers.filter((t) => t.id !== 'out'), 'all')
  assert.equal(unmatched.value, null)
  assert.match(unmatched.funding.flatMap((f) => f.issues).join(' '), /Unmatched transfers/)
  const unclassified = calculate([base[1]], [txn('Other', 1000, '2026-08-25')])
  assert.equal(unclassified.value, null)
  assert.match(unclassified.funding[0].issues.join(' '), /Unclassified activity/)
  // Explicit decisions disambiguate equal cash movements without hiding a
  // statement mismatch, and persist when sync replaces transaction IDs.
  const reviewData = { accounts, transactions: [...transfer.map((t) => ({ ...t })), { ...transfer[1], id: 'other-income', date: '2026-08-12' }] } as AppData
  const reviewBalances = balances.map((s) => s.accountMask === '2222' ? { ...s, deposits: 13000 } : s)
  assert.equal(calculate(reviewBalances, reviewData.transactions, 'all').value, null)
  assert.equal(saveFundingReview(reviewData, 'in', 'internal', 'out', 'pair-one'), true)
  assert.equal(calculate(reviewBalances, reviewData.transactions, 'all').fundingNeedsReview, true,'the additional transfer-like deposit still needs its own decision')
  assert.equal(calculate(reviewBalances, reviewData.transactions, 'all').internalDeposits, 5000)
  assert.equal(calculate(balances, reviewData.transactions, 'all').value, null, 'confirming a pair cannot dismiss a deposit mismatch')
  const durable = cleanTransactionOverrides(JSON.parse(JSON.stringify(reviewData.transactionOverrides)))
  const synced = reviewData.transactions.map(({ fundingReview: _review, ...t }) => ({ ...t, id: `synced-${t.id}` }))
  applyTransactionOverrides(synced, accounts, durable)
  assert.equal(calculate(reviewBalances, synced, 'all').internalDeposits, 5000)
  assert.equal(fundingTransfers(synced).pairs[0].incoming.id, 'synced-in')
  assert.equal(saveFundingReview(reviewData, 'in', 'external'), true)
  assert.equal(reviewData.transactions.find((t) => t.id === 'out')?.fundingReview?.kind, 'auto', 'changing one leg releases the old partner')
  assert.equal(fundingTransfers(reviewData.transactions).pairs[0].incoming.id, 'other-income')
  saveFundingReview(reviewData, 'other-income', 'external')
  assert.equal(fundingTransfers(reviewData.transactions).pairs.length, 0, 'outside decisions prevent accidental equal-amount matches')
  assert.equal(calculate(reviewBalances, reviewData.transactions, 'all').outsideContributions, 13000)
  saveFundingReview(reviewData, 'in', 'auto')
  assert.equal(fundingTransfers(reviewData.transactions).pairs[0].incoming.id, 'in', 'clearing a decision restores automatic matching')
  const beforeInvalid = JSON.stringify(reviewData)
  assert.equal(saveFundingReview(reviewData, 'in', 'internal', 'paycheck'), false, 'same-account and unequal pairs are rejected')
  assert.equal(JSON.stringify(reviewData), beforeInvalid)
  saveFundingReview(reviewData, 'in', 'internal', 'out', 'pair-two')
  const missingLeg = calculate(reviewBalances, reviewData.transactions.filter((t) => t.id !== 'out'), 'all')
  assert.equal(missingLeg.value, null)
  assert.match(missingLeg.funding.flatMap((f) => f.issues).join(' '), /saved transfer pair is missing or changed/)
  const editedLeg = reviewData.transactions.map((t) => t.id === 'out' ? { ...t, amount: -4999 } : t)
  assert.equal(fundingTransfers(editedLeg).pairs.length, 0)
  assert.equal(fundingTransfers(editedLeg).invalid.size, 2)
  const delayedLeg = reviewData.transactions.map((t) => t.id === 'in' ? { ...t, date: '2026-08-25' } : t)
  assert.equal(fundingTransfers(delayedLeg).pairs.length, 1, 'confirmed pairs can span more than the automatic four-day window')
  assert.deepEqual([...internalTransferIds(reviewData.transactions)].sort(), ['in', 'out'], 'other income reports honor the same review decisions')
  assert.deepEqual(cleanTransactionOverrides({ bad: { updatedAt: '2026-09-22', fundingReview: { kind: 'internal', pairId: '' } } }), {})
  // Fully invest $5,000 wages: assets go from $10,000 to $15,000. Pay
  // $2,000 bills + $100 interest on margin: debt $2,100, equity $12,900.
  const accumulation = calculate([{ ...statement('2026-08', 10000, 15000 - 2100, 5000), withdrawals: -2000, expenses: -100 }])
  assert.equal(accumulation.totalGrowth, 2900, 'wages count; margin-funded bills and interest remain deducted once')
  assert.equal(accumulation.value, -2100, 'secondary diagnostic removes wages but does not define accumulation success')
  assert.equal(accumulation.months[0].totalGrowth, 2900)
  const spendingOnly = calculate([{ ...statement('2026-08', 10000, 7900, 0), withdrawals: -2000, expenses: -100 }])
  assert.equal(spendingOnly.totalGrowth, -2100)
  const malformedFunding = calculate([{ ...statement('2026-08', 10000, 12900, NaN) }])
  assert.equal(malformedFunding.totalGrowth, 2900)
  assert.equal(malformedFunding.value, null)
  console.log('equity growth tests passed: funding, costs, transfers, scope, range, gaps and MTD coverage')
}

// Earnings use inclusive selected dates, independent of available value history.
const earnings = incomeAndRealizedGains([
  txn('Dividend', 100, '2026-06-01'), txn('Interest', 5, '2026-06-30'),
  { ...txn('Sell', 1000), pl: 40 }, { ...txn('Sell', 500), pl: -15, plEstimated: true },
  txn('Interest', -10), txn('Fee', -3), txn('Fee', 1), txn('Tax Withholding', -8),
  txn('Contribution', 20000), txn('Withdrawal', -5000), txn('Buy', -2000),
  txn('Dividend', 999, '2026-05-31'), txn('Dividend', 999, '2026-07-01'),
  txn('Sell', 100), { ...txn('Sell', 200), positionEffect: 'Opening' },
], '2026-06-01', '2026-06-30')
close(earnings.realized, 25)
close(earnings.gross, 130)
close(earnings.marginInterest, 10)
close(earnings.fees, 2)
close(earnings.net, 118)
assert.equal(earnings.missingPl, 1)
assert.equal(earnings.estimated, true)
close(incomeAndRealizedGains([], '', '2026-06-30').gross, 0)
close(incomeAndRealizedGains([txn('Dividend', 12, '2020-01-01')], '', '2026-06-30').gross, 12)

// Recorded months: margin borrowing and deposits are never investment gain.
{
  const acct: Account = { id: 'm', mask: '9414', broker: 'Schwab', name: 'M', fullName: 'M', type: 'Margin', isMargin: true, cash: 0, marginBalance: 0, equity: 0 }
  const month = (m: string, open: number, close: number, dep: number, wd: number, income: number, exp: number, loan: number) => ({ id: m, accountMask: '9414', month: m, openingEquity: open, closingEquity: close, deposits: dep, withdrawals: wd, dividendsInterest: income, expenses: exp, marketChange: close - open - dep - wd - income - exp, marginLoanBalance: loan, source: 'Schwab statement' as const, fileName: 's', importedAt: '2026-09-01' })
  // Raymond's May–Sep 2026: the price-series panel said +$44,225; statements say ~+$758.
  const rows = statementHistory([
    month('2026-05', 49164.41, 48750.81, 9018.93, -12519.42, 824.01, -168.95, 25122), month('2026-06', 48750.81, 48644.57, 9798.88, -9586.69, 754.93, -121.33, 14778),
    month('2026-07', 48644.57, 89313.57, 52636.10, -9458.38, 1029.82, -95.54, 16966), month('2026-08', 89313.57, 76560.75, 5177.58, -18358.35, 1784.24, -126.19, 61393),
    month('2026-09', 76560.75, 77196.37, 6437.03, -5871.28, 1727.09, 0, 70179),
  ], [acct], 'all')
  const r = recordedIncomePerformance(rows, [{ id: 'w', accountId: 'm', date: '2026-06-10', type: 'Withdrawal', amount: -3000, units: 0, description: '', tags: [] }])!
  assert.ok(Math.abs(r.investmentChange - 757.56) < 0.05, `got ${r.investmentChange}`)
  assert.equal(r.fromMonth, '2026-05')
  assert.ok(Math.abs(r.netIncome - (824.01 + 754.93 + 1029.82 + 1784.24 + 1727.09 - 168.95 - 121.33 - 95.54 - 126.19)) < 0.01)
  assert.equal(r.withdrawals, 3000, 'only money actually leaving (classified withdrawals), not internal transfers')
  assert.ok(Math.abs(r.beginning + r.deposits - r.statementWithdrawals + r.investmentChange - r.ending) < 0.01, 'reconciles to closing equity')
  console.log('recorded income performance tests passed')
}

// Transfers between your own accounts are not money leaving.
{
  const t = (id: string, accountId: string, date: string, type: TxnType, amount: number): Transaction => ({ id, accountId, date, type, amount, units: 0, description: '', tags: [] })
  const pool = [
    t('w1', 'a', '2026-04-10', 'Withdrawal', -50000), t('d1', 'b', '2026-04-11', 'Contribution', 50000), // internal move
    t('w2', 'a', '2026-04-15', 'Bill Payment', -1200), // real bill
    t('w3', 'a', '2026-04-20', 'Withdrawal', -300), t('d3', 'b', '2026-05-15', 'Contribution', 300), // too far apart
    t('w4', 'a', '2026-04-22', 'Withdrawal', -500), t('d4', 'a', '2026-04-22', 'Contribution', 500), // same account: not a transfer between accounts
  ]
  assert.equal(internalTransferIds(pool).size,0,'amount/date alone do not prove a transfer')
  const identified=pool.map(t=>t.id==='w1'||t.id==='d1'?{...t,description:'ACCOUNT TRANSFER REF CONFIRMED-123'}:t)
  const ids = internalTransferIds(identified)
  assert.deepEqual([...ids].sort(), ['d1', 'w1'])
  console.log('internal transfer matching tests passed')
}

// Tax withheld is added back to income and shown as its own outflow (Schwab's convention).
{
  const acct: Account = { id: 'm', mask: '9414', broker: 'Schwab', name: 'M', fullName: 'M', type: 'Margin', isMargin: true, cash: 0, marginBalance: 0, equity: 0 }
  // Raymond's Feb 2026: statement income $2,027.71 = $2,551.18 gross - $523.47 withheld.
  const rows = statementHistory([{ id: 'f', accountMask: '9414', month: '2026-02', openingEquity: 60223.50, closingEquity: 56011.39, deposits: 7546.66, withdrawals: -9458.62, dividendsInterest: 2027.71, expenses: -241.03, marketChange: -4086.83, marginLoanBalance: 40247.99, source: 'Schwab statement', fileName: 's', importedAt: '2026-03-01' }], [acct], 'all')
  const tax: Transaction = { id: 't', accountId: 'm', date: '2026-02-27', type: 'Tax Withholding', amount: -523.47, units: 0, description: '', tags: [] }
  const r = recordedIncomePerformance(rows, [tax])!
  assert.ok(Math.abs(r.income - 2551.18) < 0.01)
  assert.equal(r.taxWithheld, 523.47)
  assert.ok(Math.abs(r.investmentChange - (-2300.15 + 523.47)) < 0.01, 'withholding is not an investment loss')
  assert.ok(Math.abs(r.beginning + r.deposits - r.statementWithdrawals - r.taxWithheld + r.investmentChange - r.ending) < 0.01)
  console.log('tax withholding tests passed')
}

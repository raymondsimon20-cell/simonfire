import { fundingLedger } from './funding-cleanup'
import { brokerageDate, monthEndDate, previousMonth } from './balance-snapshots'
import { coverageGap, statementAccount, type StatementMonth } from './statement-history'
import type { Account, HistoricalBalance, StatementTransactions, Transaction } from './types'
import { fundingTransfers, isFundingJournal as journal, type FundingGroup, unresolvedFunding } from './funding-review'

export interface EquityGrowth {
  totalGrowth: number | null
  balanceEstimated: boolean
  // Secondary diagnostic: equity growth with outside contributions removed.
  value: number | null
  reason: string
  from: string
  to: string
  beginning: number
  ending: number
  deposits: number
  internalDeposits: number
  outsideContributions: number
  estimated: boolean
  balancesAvailable: boolean
  fundingNeedsReview: boolean
  provisionalValue: number | null
  funding: FundingAudit[]
  transferGroups: FundingGroup[]
  transferMatches: { incoming: Transaction; outgoing: Transaction }[]
  notes: string[]
  months: { month: string; deposits: number; internalDeposits: number; value: number; totalGrowth: number }[]
}

interface FundingAudit {
  accountId: string
  account: string
  month: string
  deposits: number
  ledgerDeposits: number
  withdrawals: number
  ledgerWithdrawals: number
  internalDeposits: number
  statementVerified?: boolean
  issues: string[]
  transactions: Transaction[]
}

// Accumulation progress is ending equity minus starting equity, including W-2
// contributions and all recorded spending. Equity already nets margin debt,
// withholding, fees, interest and unrealized changes. Removing outside funding
// is a separate diagnostic; funding gaps must not hide valid balance growth.
export function equityGrowth(rows: StatementMonth[], transactions: Transaction[], accounts: Account[], fromMonth = '', today = brokerageDate(), statements: StatementTransactions[] = []): EquityGrowth {
  const window = rows.filter((r) => r.month >= fromMonth && r.month <= today.slice(0, 7)).sort((a, b) => a.month.localeCompare(b.month))
  const first = window[0]
  const last = window.at(-1)
  // Date-only observations already express the brokerage day. Legacy records
  // can contain a UTC timestamp; convert those instead of truncating them.
  const endDate = (row: Pick<HistoricalBalance, 'asOf' | 'month'>) => !row.asOf ? monthEndDate(row.month)
    : /^\d{4}-\d{2}-\d{2}$/.test(row.asOf) ? row.asOf : brokerageDate(row.asOf)
  const result: EquityGrowth = { totalGrowth: null, balanceEstimated: false, value: null, reason: '', from: first ? `${first.month}-01` : '', to: last ? endDate(last) : '', beginning: first?.openingEquity ?? 0, ending: last?.closingEquity ?? 0, deposits: 0, internalDeposits: 0, outsideContributions: 0, estimated: false, balancesAvailable: false, fundingNeedsReview: false, provisionalValue: null, funding: [], transferGroups: [], transferMatches: [], notes: [], months: [] }
  const unavailable = (reason: string) => ({ ...result, reason })
  if (!first || !last) return unavailable('Import statements or sync balances to establish equity and funding for this period.')
  for (let i = 0; i < window.length; i++) {
    const row = window[i]
    if (!row.complete || row.openingEquity == null) return unavailable(`${row.month}: ${coverageGap(row) || 'Account balances are incomplete.'}`)
    if (![row.openingEquity, row.closingEquity].every(Number.isFinite)) return unavailable(`${row.month}: review the recorded balances.`)
    const dates = new Set(row.statements.map(endDate))
    if (dates.size > 1) return unavailable(`${row.month}: account balances cover different reporting dates (${row.statements.map((s) => `${statementAccount(s, accounts)?.name ?? `····${s.accountMask}`}: ${endDate(s)}`).join('; ')}). Sync all selected accounts together.`)
    if (endDate(row) > today) return unavailable(`${row.month}: the recorded balance date ${endDate(row)} is ahead of today’s brokerage date ${today}. Check your device clock and saved balance dates.`)
    const prior = window[i - 1]
    if (prior && (previousMonth(row.month) !== prior.month || endDate(prior) !== monthEndDate(prior.month))) return unavailable(`History is incomplete before ${row.month}. Import the intervening month-end statements.`)
    if (prior && Math.abs(row.openingEquity - prior.closingEquity) > .02) return unavailable(`${row.month}: opening equity does not match the previous close. Review account coverage and imported balances.`)
  }
  result.balancesAvailable = true
  result.totalGrowth = result.ending - result.beginning
  result.balanceEstimated = window.some((r) => r.statements.some((s) => s.source === 'Automatic snapshot'))
  if (window.some((r) => ![r.deposits, r.withdrawals].every(Number.isFinite) || r.deposits < 0)) return { ...result, fundingNeedsReview: true, reason: 'Recorded funding totals need review. Total equity growth is still available from balances.' }
  const selectedAccounts = new Set(window.flatMap((r) => r.statements.map((s) => statementAccount(s, accounts)?.id)).filter((id): id is string => !!id))
  const ledger = fundingLedger(window, transactions, accounts, statements)
  const txns = ledger.transactions.filter((t) => selectedAccounts.has(t.accountId) && t.date >= result.from && t.date <= result.to)
  // Match within the measured span: an in-flight transfer crossing an endpoint
  // cannot be removed safely from that endpoint's recorded equity.
  const globalTransfers=fundingTransfers(ledger.transactions)
  const selectedIds=new Set(txns.map(t=>t.id))
  const selectedGroups=globalTransfers.groups.filter(g=>[...g.incoming,...g.outgoing].every(t=>selectedIds.has(t.id)))
  const internal={...globalTransfers,groups:selectedGroups,ids:new Set(selectedGroups.flatMap(g=>[...g.incoming,...g.outgoing].map(t=>t.id))),pairs:selectedGroups.filter(g=>g.incoming.length===1&&g.outgoing.length===1).map(g=>({incoming:g.incoming[0],outgoing:g.outgoing[0]}))}
  result.transferMatches = internal.pairs
  result.transferGroups = internal.groups
  for (const row of window) {
    let internalDeposits = 0
    for (const statement of row.statements) {
      const account = statementAccount(statement, accounts)
      const monthly = txns.filter((t) => t.accountId === account?.id && t.date.slice(0, 7) === row.month)
      const statementVerified = ledger.verifiedMonths.has(`${account?.id}|${row.month}`)
      const automatic = statement.source === 'Automatic snapshot'
      // Snapshots sum Contribution rows only; statements can include transfers
      // in their deposit/withdrawal totals. Never subtract an internal transfer
      // a second time if it was already excluded from snapshot funding.
      const deposits = monthly.filter((t) => t.type === 'Contribution' || t.type === 'W-2' || (t.type === 'Loan' && t.amount > 0) || (!automatic && t.type === 'Transfer' && !journal(t) && t.amount > 0))
      const outflows = monthly.filter((t) => ['Withdrawal', 'Bill Payment'].includes(t.type) || (t.type === 'Loan' && t.amount < 0) || (!automatic && t.type === 'Transfer' && !journal(t) && t.amount < 0))
      const ledgerDeposits = deposits.reduce((n, t) => n + t.amount, 0)
      const ledgerWithdrawals = -outflows.reduce((n, t) => n + t.amount, 0)
      const proposed = deposits.filter((t) => internal.ids.has(t.id)).reduce((n, t) => n + t.amount, 0)
      const issues: string[] = []
      if ((row.flowsAvailable === false || statement.flowsAvailable === false) && !statementVerified) issues.push('Funding history was unavailable at capture. Sync or import statement transactions.')
      if ((selectedAccounts.size > 1 || statementVerified) && Math.abs(ledgerDeposits - statement.deposits) > .01) issues.push('Deposit transactions do not reconcile to the recorded total.')
      if ((selectedAccounts.size > 1 || statementVerified) && Math.abs(ledgerWithdrawals + statement.withdrawals) > .01) issues.push('Withdrawal transactions do not reconcile; internal transfer matching may be incomplete.')
      if (proposed > statement.deposits + .01) issues.push('Matched transfers exceed recorded deposits. Check transaction classifications and repeated records.')
      const matched = proposed <= statement.deposits + .01 ? proposed : 0
      if (monthly.some((t) => internal.invalid.has(t.id))) issues.push('A saved transfer pair is missing or changed. Include both accounts and dates, import the missing leg, or revise the saved decision.')
      if (monthly.some((t) => internal.ambiguous.has(t.id))) issues.push('Multiple equal cash movements could be transfer matches. Review these records.')
      if (monthly.some((t) => unresolvedFunding(t,globalTransfers.ids))) issues.push('Unmatched transfers need an outside-funding or internal-transfer classification.')
      if (monthly.some((t) => t.type === 'Other' && (t.amount !== 0 || t.units !== 0))) issues.push('Unclassified activity may change outside funding.')
      result.funding.push({ accountId: account?.id ?? statement.accountMask, account: account?.name ?? `····${statement.accountMask}`, month: row.month, statementVerified: ledger.verifiedMonths.has(`${account?.id}|${row.month}`), deposits: statement.deposits, ledgerDeposits, withdrawals: -statement.withdrawals, ledgerWithdrawals, internalDeposits: matched, issues, transactions: monthly.filter((t) => (['Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Transfer', 'Other'].includes(t.type) && !journal(t) && (t.amount !== 0 || t.units !== 0)) || t.fundingReview?.kind === 'internal') })
      internalDeposits += matched
    }
    result.deposits += row.deposits
    result.internalDeposits += internalDeposits
    result.months.push({ month: row.month, deposits: row.deposits, internalDeposits, value: row.closingEquity - row.openingEquity! - row.deposits + internalDeposits, totalGrowth: row.closingEquity - row.openingEquity! })
  }
  const snapshots = window.some((r) => r.statements.some((s) => s.source === 'Automatic snapshot'))
  result.outsideContributions = result.deposits - result.internalDeposits
  result.provisionalValue = result.ending - result.beginning - result.outsideContributions
  result.fundingNeedsReview = result.funding.some((f) => f.issues.length > 0)
  result.value = result.fundingNeedsReview ? null : result.provisionalValue
  result.reason = result.fundingNeedsReview ? 'Outside contributions are not reconciled yet. Review the account-by-month funding details below before interpreting this as growth or decline.' : ''
  result.estimated = snapshots || result.fundingNeedsReview || internal.groups.length > 0
  if (ledger.verifiedMonths.size) result.notes.push(`Verified statement transaction details support funding for ${ledger.verifiedMonths.size} account-months. Extra saved API activity is not counted again in those months.`)
  if (snapshots) result.notes.push('Includes saved API balances and recorded cash flows; statements take precedence when imported.')
  if (internal.groups.some(g=>g.automatic)) result.notes.push('Automatic internal transfers use a shared broker reference and mutually unique cash legs. Confirm or correct them in Transfer review.')
  return result
}

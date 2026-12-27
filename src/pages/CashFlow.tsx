import { useMemo, useState } from 'react'
import { usePersistentState } from '../lib/persistent-state'
import {
  Plus,
  Download,
  TrendingUp,
  TrendingDown,
  Percent,
  Landmark,
  ArrowDownToLine,
  RefreshCcw,
  Wallet,
  ArrowLeftRight,
} from 'lucide-react'
import { useInternalTransferIds, useScoped, useStore } from '../lib/store'
import { cashFlow, ledgerKpis } from '../lib/calc'
import { usd, pct, shortDate, dayMonth } from '../lib/format'
import { KpiCard, PageHeader, Button, Badge } from '../components/ui'
import { AddContributionModal } from '../components/AddContributionModal'
import { SignedBars } from '../components/Charts'
import { downloadCsv } from '../lib/csv'
import { LedgerReconciliation } from '../components/LedgerReconciliation'
import { TransferMatcher } from '../components/TransferMatcher'
import { TransactionDrawer } from '../components/TransactionDrawer'
import type { Transaction } from '../lib/types'
import clsx from 'clsx'

const RANGES: Record<string, { label: string; days?: number }> = {
  '7': { label: 'Last 7 days', days: 7 },
  '30': { label: 'Last 30 days', days: 30 },
  '90': { label: 'Last 90 days', days: 90 },
  '365': { label: 'Last 12 months', days: 365 },
  all: { label: 'All history' },
}
const now = new Date()
const TODAY = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
const shift = (iso: string, days: number) => {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() - days)
  return d.toISOString().slice(0, 10)
}

export default function CashFlow() {
  const { transactions, accounts, scope } = useScoped()
  const { dateRange, setDateRange, setScope } = useStore()
  const internalIds = useInternalTransferIds()
  const [category, setCategory] = usePersistentState('simonfire.cash-flow.category', 'all')
  const [modal, setModal] = useState(false)
  const [rowLimit, setRowLimit] = useState(100)
  const [selected, setSelected] = useState<Transaction | null>(null)
  const [reconciliationOpen, setReconciliationOpen] = useState(false)

  const from = RANGES[dateRange].days ? shift(TODAY, RANGES[dateRange].days! - 1) : transactions.reduce((min, transaction) => transaction.date < min ? transaction.date : min, TODAY)
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ''

  const scopedTxns = useMemo(
    () => transactions.filter((t) => category === 'all' || t.type === category),
    [transactions, category],
  )
  const cf = useMemo(() => cashFlow(scopedTxns, from, TODAY, internalIds), [scopedTxns, from, internalIds])

  const dailyData = useMemo(() => cf.daily.map((d) => ({ label: dayMonth(d.date), net: d.net })), [cf])

  const detailRows = useMemo(
    () =>
      scopedTxns
        .filter((t) => t.date >= from && t.date <= TODAY),
    [scopedTxns, from],
  )
  const funding = useMemo(() => ledgerKpis(detailRows, internalIds), [detailRows, internalIds])
  const trading = useMemo(() => ledgerKpis(detailRows.filter(t => t.type === 'Buy' || t.type === 'Sell'), internalIds).netCashMovement, [detailRows, internalIds])

  const exportCsv = () =>
    downloadCsv('cash-flow.csv', [
      ['Date', 'Description', 'Symbol', 'Category', 'Account', 'Amount'],
      ...detailRows.map((t) => [t.date, t.description, t.symbol ?? '', t.type, accName(t.accountId), t.amount.toFixed(2)]),
    ])

  return (
    <div>
      <PageHeader
        title="Cash Flow"
        subtitle="Income, expenses, funding, and trading activity"
        right={
          <>
            <Button variant="primary" onClick={() => setModal(true)}>
              <Plus size={15} /> Add Contribution
            </Button>
            <Button onClick={exportCsv}>
              <Download size={15} /> Export CSV
            </Button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex w-full min-w-0 items-center gap-2 text-xs text-muted sm:w-auto">
          Date range
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as typeof dateRange)}
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm text-ink outline-none"
          >
            {Object.entries(RANGES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-full min-w-0 items-center gap-2 text-xs text-muted sm:w-auto">
          Category
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm text-ink outline-none"
          >
            <option value="all">All Categories</option>
            {['Dividend', 'Interest', 'Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Fee', 'Tax Withholding', 'Corporate Action', 'Buy', 'Sell', 'Other'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-full min-w-0 items-center gap-2 text-xs text-muted sm:w-auto">
          Account
          <select aria-label="Cash flow account" value={scope} onChange={e => setScope(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm text-ink">
            <option value="all">All accounts</option>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Portfolio Income" value={usd(cf.totalIncome)} icon={<TrendingUp size={20} />} tile="green" info="Dividends, interest, and other income received in range. External funding and sale proceeds are separate." />
        <KpiCard label="Actual Expenses" value={usd(cf.totalExpenses)} icon={<TrendingDown size={20} />} tile="orange" info="Bills, fees, taxes, interest, and verified transfer fees. External funding withdrawals are separate from expenses." />
        <KpiCard label="Margin Cost" value={usd(cf.marginCost)} sub={`Est. ${pct((cf.marginCost / Math.max(cf.totalExpenses, 1)) * 100)} (limited data)`} icon={<Percent size={20} />} tile="orange" info="Estimated margin interest cost." />
        <KpiCard label="Contributions" value={usd(cf.contributions)} icon={<Landmark size={20} />} tile="blue" info="External deposits into your accounts." />
        <KpiCard label="Withdrawals" value={usd(cf.cashWithdrawals)} sub="External funding" icon={<ArrowDownToLine size={20} />} tile="orange" info="External cash movement, separate from operating expenses." />
        <KpiCard label="Trading" value={usd(trading, { sign: true })} sub="Net buy / sell cash" valueClass={trading >= 0 ? 'text-pos' : 'text-neg'} icon={<ArrowLeftRight size={20} />} tile="purple" info="Net cash from purchases and sales in range, using the ledger cash classification. This is cash movement, not realized profit or loss." />
        <KpiCard label="Capital Deployed" value={usd(cf.capitalDeployed)} icon={<RefreshCcw size={20} />} tile="purple" info="Cash used to buy positions." />
        <KpiCard
          label="Net Operating"
          value={usd(cf.netOperating, { sign: true })}
          valueClass={cf.netOperating >= 0 ? 'text-pos' : 'text-neg'}
          icon={<Wallet size={20} />}
          tile="green"
          info="Total income minus total expenses."
        />
      </div>

      <div className="card mt-3 p-4">
        <h2 className="mb-1 text-sm font-semibold">Daily Net Operating</h2>
        <div className="mb-4 text-xs text-faint">
          {shortDate(from)} – {shortDate(TODAY)}{RANGES[dateRange].days ? ` (${RANGES[dateRange].days} days)` : ''}
        </div>
        <SignedBars data={dailyData} xKey="label" yKey="net" height={240} />
      </div>

      <div className="card mt-3 overflow-x-auto p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3"><h2 className="text-sm font-semibold">Transaction Details</h2><span className="text-xs text-faint">{detailRows.length.toLocaleString()} records</span></div>
        <table aria-label="Cash flow transaction details" className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-y border-border-soft text-left text-xs text-muted">
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 font-medium">Description</th>
              <th className="px-3 py-2 font-medium">Symbol</th>
              <th className="px-3 py-2 font-medium">Category</th>
              <th className="px-3 py-2 font-medium">Account</th>
              <th className="px-3 py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {detailRows.slice(0, rowLimit).map((t) => (
              <tr key={t.id} onClick={() => setSelected(t)} tabIndex={0} aria-label={`View ${t.description} on ${shortDate(t.date)}`} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();setSelected(t)}}} className="h-[45px] cursor-pointer border-b border-border-soft hover:bg-surface-2/40 focus-visible:outline focus-visible:outline-brand">
                <td className="whitespace-nowrap px-3 py-2 text-muted">{shortDate(t.date)}</td>
                <td title={t.description} className="max-w-[280px] truncate px-3 py-2">{t.description}</td>
                <td className="px-3 py-2 font-semibold">{t.symbol ?? '—'}</td>
                <td className="px-3 py-2"><Badge>{t.type}</Badge></td>
                <td className="px-3 py-2 text-xs text-muted">{accName(t.accountId)}</td>
                <td className={clsx('num px-3 py-2 text-right font-medium', t.amount > 0 ? 'text-pos' : t.amount < 0 ? 'text-neg' : 'text-faint')}>
                  {t.amount === 0 ? usd(0) : usd(t.amount, { sign: true })}
                </td>
              </tr>
            ))}
            {detailRows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-faint">
                  No transactions in this range.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {detailRows.length > rowLimit && <p className="p-4 text-center text-xs text-faint">Showing {rowLimit} of {detailRows.length}. <button onClick={() => setRowLimit(rowLimit + 200)} className="font-semibold text-brand">Load more</button></p>}
      </div>

      <details className="card mt-4 p-0" open={reconciliationOpen} onToggle={e=>{if(e.target===e.currentTarget)setReconciliationOpen(e.currentTarget.open)}}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Funding &amp; reconciliation{funding.unresolvedCount>0&&<span className="ml-2 text-xs font-normal text-muted">{funding.unresolvedCount} pending</span>}</summary>
        {reconciliationOpen&&<div className="border-t border-border-soft p-4">
          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div><span className="text-muted">External funding</span><p className="num mt-1">{usd(funding.fundingIn, { sign: true })} in · {usd(-funding.fundingOut)} out</p></div>
            <div><span className="text-muted">Account transfers</span><p className="num mt-1">{usd(funding.internalNet, { sign: true })} net</p></div>
            <div><span className="text-muted">Awaiting classification</span><p className="num mt-1">{funding.unresolvedCount} records · {usd(funding.unresolvedCash, { sign: true })}</p></div>
          </div>
          <p className="mt-3 text-xs leading-5 text-faint">External funding stays separate from operating income and expenses. Confirmed household transfers cancel across accounts; their fees remain expenses. Pending amounts are excluded from confirmed totals. Reconciliation uses saved account balance observations and all activity in the date range, regardless of category.</p>
          <TransferMatcher onSelect={setSelected}/>
          <LedgerReconciliation from={from} to={TODAY} onSelect={setSelected}/>
        </div>}
      </details>
      <AddContributionModal open={modal} onClose={() => setModal(false)} />
      <TransactionDrawer txn={selected} onClose={() => setSelected(null)}/>
    </div>
  )
}

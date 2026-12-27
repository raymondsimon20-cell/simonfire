import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3, DollarSign, TrendingDown, Percent, Layers, Wallet, Clock,
  ArrowUpRight, Building2, ChevronRight, Briefcase,
} from 'lucide-react'
import { useStore, useScoped, useInternalTransferIds } from '../lib/store'
import { portfolioSummary, holdingsWithMetrics } from '../lib/calc'
import { usd, pct, intfmt, relTime, shortDate, qty, monthLabel, posNeg } from '../lib/format'
import { Badge, KpiCard, PageHeader } from '../components/ui'
import { PositionDrawer } from '../components/PositionDrawer'
import { TransactionDrawer } from '../components/TransactionDrawer'
import type { Account, Position, Transaction } from '../lib/types'
import clsx from 'clsx'
import { HoldingCell } from '../components/HoldingCell'
import { bucketOf, BUCKETS, BUCKET_COLOR } from '../lib/buckets'
import { PlanHealth } from '../components/PlanHealth'
import { SyncChanges } from '../components/SyncChanges'
import { DataReconciliation } from '../components/DataReconciliation'
import { dataIssues } from '../lib/data-issues'
import { dateRangeStart } from '../lib/date-range'
import { statementHistory, statementTwr, flowContext } from '../lib/statement-history'
import { computeTwr, coveredSeries, flowsByDate, seriesForScope, sliceFrom } from '../lib/twr'
import { isClosingSale } from '../lib/transaction-review'

type TopSort = 'symbol' | 'dayChange' | 'dayChangePct' | 'totalGain' | 'totalGainPct' | 'value' | 'weight'
const topColumns: { key: TopSort; label: string }[] = [
  { key: 'symbol', label: 'Holding' },
  { key: 'dayChange', label: 'Day Chg $' },
  { key: 'dayChangePct', label: 'Day Chg %' },
  { key: 'totalGain', label: 'Total Gain $' },
  { key: 'totalGainPct', label: 'Total Gain %' },
  { key: 'value', label: 'Value' },
  { key: 'weight', label: '% Portfolio' },
]

export default function Dashboard() {
  const { data, dateRange, setScope } = useStore()
  const { positions, accounts, transactions, lastSyncAt, scope } = useScoped()
  const internalIds = useInternalTransferIds()
  const navigate = useNavigate()
  const location = useLocation()
  const planDetails = useRef<HTMLDetailsElement>(null)
  const [planLoaded, setPlanLoaded] = useState(location.hash === '#plan-settings')
  const [reviewLoaded, setReviewLoaded] = useState(false)
  const [selectedPos, setSelectedPos] = useState<Position | null>(null)
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null)
  const [sort, setSort] = useState<TopSort>('value')
  const [dir, setDir] = useState<'asc' | 'desc'>('desc')

  // Keep links from other pages (and the plan's own next-step link) reachable.
  useEffect(() => {
    if (location.hash !== '#plan-settings' || !planDetails.current) return
    planDetails.current.open = true
    const frame = requestAnimationFrame(() => {
      const target = planDetails.current?.querySelector<HTMLElement>('#plan-settings')
      target?.scrollIntoView({ block: 'center' })
      target?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [location.hash, location.key])

  const summary = useMemo(() => portfolioSummary(positions, accounts, scope, transactions), [positions, accounts, scope, transactions])
  const holdings = useMemo(() => holdingsWithMetrics(positions, transactions), [positions, transactions])
  const holdingsValue = holdings.reduce((sum, row) => sum + row.m.value, 0)
  const holdingsCost = holdings.reduce((sum, row) => sum + row.m.costBasis, 0)
  const missingBasis = positions.filter((p) => p.costBasisUnavailable).length
  const returnStatus = useMemo(() => ({
    missingPl: transactions.filter((t) => isClosingSale(t) && t.pl == null).length,
    estimated: transactions.some((t) => t.type === 'Sell' && t.pl != null && t.plEstimated),
  }), [transactions])
  const reviewCount = useMemo(() => dataIssues(transactions).reduce((count, issue) => count + issue.count, 0), [transactions])

  // Choose the eight largest holdings first; sorting rearranges that same set.
  const topPositions = useMemo(() => {
    const largest = [...holdings].sort((a, b) => b.m.value - a.m.value).slice(0, 8)
    const value = (row: (typeof holdings)[number]) => sort === 'symbol' ? row.p.symbol : sort === 'weight' ? row.m.value : row.m[sort]
    return largest.sort((a, b) => {
      const av = value(a), bv = value(b)
      const result = typeof av === 'string' && typeof bv === 'string' ? av.localeCompare(bv) : Number(av) - Number(bv)
      return dir === 'asc' ? result : -result
    })
  }, [holdings, sort, dir])

  // Use the same recorded-month authority and price-history fallback as PlanHealth.
  // gainUsd comes from the same measured steps as TWR; it is not TWR × capital.
  const performance = useMemo(() => {
    const cutoff = dateRangeStart(dateRange)
    const recorded = statementHistory(data.historicalBalances ?? [], accounts, scope, data.balanceSnapshots, data.accountOpenMonths)
    const measured = statementTwr(recorded, cutoff.slice(0, 7), flowContext(transactions, internalIds))
    if (measured.ok) return {
      ok: true, twrPct: measured.twrPct, gainUsd: measured.gainUsd,
      period: `${monthLabel(measured.startMonth)} – ${monthLabel(measured.endMonth)}`,
      basis: measured.estimated ? 'Estimated · statements + saved balances' : 'Statements',
      partial: !!cutoff && measured.startMonth > cutoff.slice(0, 7),
    }
    const result = computeTwr(sliceFrom(coveredSeries(seriesForScope(data.twr, scope), transactions), cutoff), flowsByDate(transactions, internalIds))
    return {
      ok: result.ok, twrPct: result.twrPct, gainUsd: result.gainUsd,
      period: result.ok ? `${shortDate(result.startDate)} – ${shortDate(result.endDate)}` : 'Not enough covered history',
      basis: 'Price history estimate',
      partial: !!cutoff && result.startDate > cutoff,
    }
  }, [data.historicalBalances, data.balanceSnapshots, data.accountOpenMonths, data.twr, accounts, scope, transactions, internalIds, dateRange])

  const recentTxns = useMemo(() => transactions.slice(0, 8), [transactions])
  const sortTop = (key: TopSort) => {
    if (sort === key) setDir((value) => value === 'asc' ? 'desc' : 'asc')
    else { setSort(key); setDir(key === 'symbol' ? 'asc' : 'desc') }
  }
  const returnNote = missingBasis ? `Unavailable · ${missingBasis} holdings missing cost basis`
    : `${returnStatus.missingPl ? 'Partial · missing realized P&L' : returnStatus.estimated ? 'Estimated realized P&L' : 'Recorded history'} · includes income, realized P&L & fees`

  return (
    <div className="min-w-0">
      <PageHeader
        title="Portfolio Dashboard"
        subtitle="An overview of your balances, holdings and recent activity."
        right={<>
          <select aria-label="Dashboard account" value={scope} onChange={(e) => setScope(e.target.value)} className="max-w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink">
            <option value="all">All accounts</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.fullName}</option>)}
          </select>
          <Link to="/protection" className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-brand hover:bg-surface-2">Check protection →</Link>
        </>}
      />

      <section aria-labelledby="balance-sheet-title" className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
          <h2 id="balance-sheet-title" className="text-sm font-semibold">Portfolio balance sheet</h2>
          <span className="text-xs text-faint">{data.source === 'live' ? 'Schwab balances · calculated fallback where unavailable' : data.source === 'sample' ? 'Sample dataset' : 'Imported balances · calculated fallback where unavailable'}</span>
        </div>
        <div className="grid grid-cols-2 gap-4 p-4 lg:grid-cols-4">
          <Metric icon={<BarChart3 size={13} />} label="Gross Portfolio Value" value={usd(summary.gross)} />
          <Metric icon={<DollarSign size={13} />} label="Net Portfolio Value" value={usd(summary.net)} />
          <Metric icon={<TrendingDown size={13} />} label="Margin Used" value={usd(summary.marginUsed)} valueClass={summary.marginUsed > 0 ? 'text-neg' : undefined} />
          <Metric icon={<Percent size={13} />} label="Equity %" value={summary.gross ? pct(summary.equityPct * 100) : '—'} />
        </div>
        <dl className="grid gap-3 border-t border-border-soft px-4 py-3 text-xs sm:grid-cols-3">
          <div className="flex items-center gap-2"><dt className="text-muted">Positions</dt><dd className="num font-semibold">{intfmt(summary.uniquePositions)}</dd></div>
          <div className="flex flex-wrap items-center gap-2"><dt className="text-muted">Available Cash <span className="text-faint">(incl. unsettled)</span></dt><dd className="num font-semibold">{usd(summary.availableCash)}</dd></div>
          <div className="flex items-center gap-2"><dt className="text-muted">Last Sync</dt><dd className="font-medium" title={lastSyncAt}>{lastSyncAt ? relTime(lastSyncAt) : 'Unavailable'}</dd></div>
        </dl>
      </section>

      <section aria-label="Portfolio performance" className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <KpiCard label="Day Change" value={usd(summary.dayChange, { sign: true })} valueClass={posNeg(summary.dayChange)} sub={<>{holdingsValue - summary.dayChange ? pct(summary.dayChangePct * 100, { sign: true }) : '—'} · current holdings</>} />
          <KpiCard label="Total Gain" value={missingBasis ? '—' : usd(summary.totalGain, { sign: true })} valueClass={missingBasis ? 'text-faint' : posNeg(summary.totalGain)} sub={missingBasis ? `${missingBasis} holdings missing cost basis` : `${holdingsCost ? pct(summary.totalGainPct * 100, { sign: true }) : '—'} · unrealized / cost basis`} />
          <KpiCard label="Total Return" value={missingBasis ? '—' : usd(summary.totalReturn, { sign: true })} valueClass={missingBasis ? 'text-faint' : posNeg(summary.totalReturn)} sub={<>{!missingBasis && <span className="mr-1">{holdingsCost ? pct(summary.totalReturnPct * 100, { sign: true }) : '—'} / cost basis ·</span>}{returnNote}</>} />
        </div>
        <div className="card flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3">
          <div><div className="text-xs text-muted">Time-weighted return (TWR)</div><div className={clsx('num mt-1 font-semibold', performance.ok && posNeg(performance.twrPct))}>{performance.ok ? pct(performance.twrPct * 100, { sign: true }) : '—'}</div></div>
          <div><div className="text-xs text-muted">Investment gain / loss · same measured period</div><div className={clsx('num mt-1 font-semibold', performance.ok && posNeg(performance.gainUsd))}>{performance.ok ? usd(performance.gainUsd, { sign: true }) : '—'}</div></div>
          <div className="text-xs text-faint"><p>{performance.period}</p>{performance.ok && <p className="mt-1">{performance.partial ? 'Partial window · ' : 'Covered history · '}{performance.basis}</p>}</div>
        </div>
      </section>

      <section aria-labelledby="accounts-title" className="mt-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="accounts-title" className="text-base font-semibold">Your Accounts</h2>
          <Link to="/connections" className="flex items-center gap-1 text-xs font-medium text-brand hover:underline">Manage Connections <ArrowUpRight size={14} /></Link>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {accounts.filter((account) => scope === 'all' || account.id === scope).map((account) => (
            <AccountCard key={account.id} account={account} positions={data.positions} transactions={data.transactions} lastSyncAt={lastSyncAt} onOpen={() => navigate(`/account/${account.id}`)} />
          ))}
        </div>
      </section>

      <section aria-labelledby="top-positions-title" className="card mt-6 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div><h2 id="top-positions-title" className="text-base font-semibold">Top Positions</h2><p className="mt-1 text-xs text-faint">Largest holdings · prices {lastSyncAt ? relTime(lastSyncAt) : 'unavailable'}</p></div>
          <Link to="/positions" className="flex items-center gap-1 text-xs font-medium text-brand hover:underline">View All <ArrowUpRight size={14} /></Link>
        </div>
        <div role="region" aria-label="Top positions table, scroll horizontally for more columns" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <caption className="sr-only">Eight largest holdings in the selected account scope. Sort columns to rearrange these holdings. Portfolio total includes all scoped holdings.</caption>
            <thead><tr className="border-y border-border-soft text-left text-xs text-muted">
              {topColumns.map(({ key, label }) => <th key={key} scope="col" aria-sort={sort === key ? dir === 'asc' ? 'ascending' : 'descending' : undefined} className={clsx('whitespace-nowrap px-4 py-2.5 font-medium', key !== 'symbol' && 'text-right')}><button type="button" onClick={() => sortTop(key)} className={clsx('hover:text-ink', sort === key && 'text-brand')}>{label}{sort === key && <span aria-hidden="true"> {dir === 'asc' ? '↑' : '↓'}</span>}</button></th>)}
            </tr></thead>
            <tbody>
              <tr className="border-b border-border-soft bg-surface-2/40 font-semibold">
                <th scope="row" className="px-4 py-3 text-left">Portfolio Total</th>
                <Delta value={summary.dayChange} /><Delta value={holdingsValue - summary.dayChange ? summary.dayChangePct * 100 : null} percent />
                <Delta value={missingBasis ? null : summary.totalGain} /><Delta value={!missingBasis && holdingsCost ? summary.totalGainPct * 100 : null} percent />
                <td className="num whitespace-nowrap px-4 py-3 text-right">{usd(holdingsValue)}</td><td className="num px-4 py-3 text-right">{holdingsValue ? '100.00%' : '—'}</td>
              </tr>
              {topPositions.map(({ p, m }) => <tr key={p.id} onClick={() => setSelectedPos(p)} className="cursor-pointer border-b border-border-soft last:border-0 hover:bg-surface-2/40">
                <td className="px-4 py-2.5"><button type="button" onClick={() => setSelectedPos(p)} aria-label={`View ${p.symbol} in ${accounts.find((account) => account.id === p.accountId)?.name ?? p.accountId}`} className="text-left hover:text-brand"><HoldingCell p={p} /></button></td>
                <Delta value={p.isOption ? null : m.dayChange} /><Delta value={p.isOption ? null : m.dayChangePct * 100} percent />
                <Delta value={p.costBasisUnavailable ? null : m.totalGain} /><Delta value={p.isOption || p.costBasisUnavailable || !m.costBasis ? null : m.totalGainPct * 100} percent />
                <td className="num whitespace-nowrap px-4 py-2.5 text-right font-semibold">{usd(m.value)}</td><td className="num px-4 py-2.5 text-right text-muted">{holdingsValue ? pct(m.value / holdingsValue * 100) : '—'}</td>
              </tr>)}
              {!topPositions.length && <tr><td colSpan={7} className="px-4 py-8 text-center text-muted">No positions in this account.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="recent-transactions-title" className="card mt-4 overflow-hidden p-0">
        <div className="flex items-center justify-between px-4 py-3">
          <h2 id="recent-transactions-title" className="text-base font-semibold">Recent Transactions</h2>
          <Link to="/transactions" className="flex items-center gap-1 text-xs font-medium text-brand hover:underline">View All <ArrowUpRight size={14} /></Link>
        </div>
        <div role="region" aria-label="Recent transactions table, scroll horizontally for more columns" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <caption className="sr-only">Recent transactions. Unavailable fees and realized P&L are shown as dashes.</caption>
            <thead><tr className="border-y border-border-soft text-left text-xs text-muted">
              {['Date', 'Type', 'Symbol', 'Description', 'Amount', 'Units', 'Fee', 'P&L'].map((label, index) => <th key={label} scope="col" className={clsx('whitespace-nowrap px-4 py-2.5 font-medium', index >= 4 && 'text-right')}>{label}</th>)}
            </tr></thead>
            <tbody>
              {recentTxns.map((t) => <tr key={t.id} onClick={() => setSelectedTxn(t)} className="cursor-pointer border-b border-border-soft last:border-0 hover:bg-surface-2/40">
                <td className="whitespace-nowrap px-4 py-3 text-xs text-muted"><button type="button" onClick={() => setSelectedTxn(t)} aria-label={`View ${t.type} ${t.symbol ?? ''} on ${shortDate(t.date)}`} className="hover:text-brand">{shortDate(t.date)}</button></td>
                <td className="px-4 py-3"><Badge>{t.type}</Badge></td>
                <td className="whitespace-nowrap px-4 py-3 font-semibold">{t.symbol ?? '—'}{t.strike != null && <span className="num ml-1.5 text-[11px] font-normal text-faint">{usd(t.strike)}{t.exp ? ` · ${shortDate(t.exp)}` : ''}</span>}</td>
                <td title={t.description} className="max-w-[360px] truncate px-4 py-3 text-xs text-muted">{t.description}</td>
                <td className={clsx('num whitespace-nowrap px-4 py-3 text-right font-medium', t.amount === 0 ? 'text-faint' : posNeg(t.amount))}>{usd(t.amount, { sign: t.amount !== 0 })}</td>
                <td className="num whitespace-nowrap px-4 py-3 text-right text-muted">{qty(t.units)}</td>
                <td className="num whitespace-nowrap px-4 py-3 text-right text-muted">{t.fee == null ? '—' : usd(t.fee)}</td>
                <td className={clsx('num whitespace-nowrap px-4 py-3 text-right', t.pl != null && posNeg(t.pl))}>{t.pl == null ? '—' : usd(t.pl, { sign: true })}{t.pl != null && t.plEstimated && <span className="block text-[10px] text-faint">Estimated</span>}</td>
              </tr>)}
              {!recentTxns.length && <tr><td colSpan={8} className="px-4 py-8 text-center text-muted">No transactions yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <details ref={planDetails} className="card mt-4 scroll-mt-24 p-0" onToggle={event => { if (event.target === event.currentTarget && event.currentTarget.open) setPlanLoaded(true) }}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Plan health & income assumptions</summary>
        {(planLoaded || location.hash === '#plan-settings') && <div className="border-t border-border-soft p-3 [&>section]:mb-0"><PlanHealth /></div>}
      </details>
      <details className="card mt-3 p-0" onToggle={event => { if (event.target === event.currentTarget && event.currentTarget.open) setReviewLoaded(true) }}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Data review & sync changes <span className={clsx('ml-2 text-xs', reviewCount ? 'text-brand' : 'text-faint')}>{intfmt(reviewCount)} review flags</span></summary>
        {reviewLoaded && <div className="space-y-3 border-t border-border-soft p-3 [&>section]:mb-0"><DataReconciliation /><SyncChanges />{!reviewCount && !data.lastSyncChanges && <p className="text-xs text-muted">No transaction review flags or saved sync summary.</p>}</div>}
      </details>

      <PositionDrawer position={selectedPos} onClose={() => setSelectedPos(null)} />
      <TransactionDrawer txn={selectedTxn} onClose={() => setSelectedTxn(null)} />
    </div>
  )
}

function Delta({ value, percent = false }: { value: number | null; percent?: boolean }) {
  const known = value != null && Number.isFinite(value)
  return <td className={clsx('num whitespace-nowrap px-4 py-2.5 text-right', known ? posNeg(value) : 'text-faint')}>{known ? percent ? pct(value, { sign: true }) : usd(value, { sign: true }) : '—'}</td>
}

// Account balances retain the shared broker-authoritative summary calculation.
function AccountCard({
  account,
  positions,
  transactions,
  lastSyncAt,
  onOpen,
}: {
  account: Account
  positions: Position[]
  transactions: Transaction[]
  lastSyncAt: string
  onOpen: () => void
}) {
  const acctPositions = positions.filter((p) => p.accountId === account.id)
  const acctTxns = transactions.filter((t) => t.accountId === account.id)
  const summary = portfolioSummary(acctPositions, [account], account.id, acctTxns)
  const equityColor = summary.equityPct >= 0.999 ? 'text-ink' : 'text-[#f0a94a]'
  const allocation = BUCKETS.map((bucket) => ({ bucket, value: acctPositions.filter((p) => bucketOf(p) === bucket).reduce((sum, p) => sum + p.shares * p.lastPrice, 0) }))
  const allocationTotal = allocation.reduce((sum, b) => sum + b.value, 0)

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${account.fullName}`}
      className="card group w-full p-4 text-left transition-colors hover:border-border focus-visible:outline-2 focus-visible:outline-brand"
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-tile-blue text-[#5aa2ff]">
            <Building2 size={18} />
          </div>
          <div className="min-w-0">
            <div className="font-semibold leading-tight">{account.broker}</div>
            <div className="max-w-[190px] truncate text-xs text-faint">{account.fullName}</div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="rounded-md bg-tile-green px-1.5 py-0.5 text-[10px] font-medium text-pos">{account.broker}</span>
          {account.isMargin && (
            <span className="rounded-md bg-[#3a1a12] px-1.5 py-0.5 text-[10px] font-medium text-[#f0a94a]">Margin</span>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
        {account.isMargin ? (
          <>
            <Metric icon={<DollarSign size={12} />} label="Net Equity" value={usd(summary.net)} />
            <Metric icon={<Percent size={12} />} label="Equity %" value={pct(summary.equityPct * 100)} valueClass={equityColor} />
            <Metric icon={<BarChart3 size={12} />} label="Gross Portfolio Value" value={usd(summary.gross)} />
            <Metric icon={<TrendingDown size={12} />} label="Margin Used" value={usd(summary.marginUsed)} valueClass="text-neg" />
          </>
        ) : (
          <>
            <Metric icon={<DollarSign size={12} />} label="Total Value" value={usd(summary.gross)} />
            <Metric icon={<Percent size={12} />} label="Equity %" value={pct(summary.equityPct * 100)} valueClass={equityColor} />
            <Metric icon={<Layers size={12} />} label="Positions" value={intfmt(summary.uniquePositions)} />
          </>
        )}
      </div>

      <div className="mt-4 flex h-1.5 overflow-hidden rounded-full bg-white/[0.04]" title="Account allocation by portfolio bucket">
        {allocation.filter((b) => b.value > 0).map((b) => <span key={b.bucket} style={{ width: `${allocationTotal ? (b.value / allocationTotal) * 100 : 0}%`, backgroundColor: BUCKET_COLOR[b.bucket] }} />)}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border-soft pt-3.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint">
          {account.isMargin && (
            <span className="flex items-center gap-1">
              <Briefcase size={12} /> {intfmt(summary.uniquePositions)} pos
            </span>
          )}
          <span className="flex items-center gap-1">
            <Wallet size={12} /> {usd(summary.availableCash)}
          </span>
          <span className="flex items-center gap-1">
            <Clock size={12} className="text-pos" /> {relTime(lastSyncAt)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-faint">
          <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
        </div>
      </div>
    </button>
  )
}

function Metric({
  icon,
  label,
  value,
  valueClass,
}: {
  icon: React.ReactNode
  label: string
  value: string
  valueClass?: string
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-xs text-muted">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className={clsx('num mt-1 text-lg font-semibold', valueClass)}>{value}</div>
    </div>
  )
}

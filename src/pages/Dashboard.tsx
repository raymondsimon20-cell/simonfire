import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  DollarSign,
  TrendingDown,
  Percent,
  Layers,
  Wallet,
  Clock,
  ArrowUpRight,
  Building2,
  ChevronRight,
  RefreshCw,
  Briefcase,
} from 'lucide-react'
import { useStore, useScoped } from '../lib/store'
import { portfolioSummary, positionMetrics } from '../lib/calc'
import { schwabStatus, schwabSync } from '../lib/api'
import { usd, pct, intfmt, relTime, posNeg, shortDate } from '../lib/format'
import { Badge } from '../components/ui'
import { PositionDrawer } from '../components/PositionDrawer'
import { TransactionDrawer } from '../components/TransactionDrawer'
import type { Account, Position, Transaction } from '../lib/types'
import clsx from 'clsx'
import { BucketBadge } from '../components/HoldingCell'
import { bucketOf } from '../lib/buckets'
import { BUCKETS, BUCKET_COLOR } from '../lib/buckets'
import { useToast } from '../components/Toast'
import { PlanHealth } from '../components/PlanHealth'
import { SyncChanges } from '../components/SyncChanges'
import { DataReconciliation } from '../components/DataReconciliation'

export default function Dashboard() {
  const { data, applyImport, syncAll } = useStore()
  const { positions, transactions, lastSyncAt, scope } = useScoped()
  const navigate = useNavigate()
  const [selectedPos, setSelectedPos] = useState<Position | null>(null)
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null)
  const [syncing, setSyncing] = useState(false)
  const { push } = useToast()

  const syncNow = async () => {
    if(syncing)return
    setSyncing(true)
    try {
      const st = await schwabStatus()
      if (st.connected) {
        const r = await schwabSync()
        if (r.ok && r.payload) { applyImport(r.payload, 'replace', 'live'); push('Account synchronized', 'success') }
        else { push('Sync failed', 'error', r.error || 'Your data was not changed'); return }
      } else if(data.source==='sample') {
        syncAll(); push('Sample prices refreshed', 'info')
      } else {
        push('Reconnect Schwab to sync', 'error', 'Your saved portfolio is unchanged. Open Connections to reconnect.')
      }
    } catch {
      push('Sync unavailable', 'error', 'Your saved portfolio is unchanged. Please try again.')
    } finally {
      setSyncing(false)
    }
  }

  // Top positions (by market value) across the current scope.
  const topPositions = useMemo(() => {
    const rows = positions.map((p) => ({ p, m: positionMetrics(p, transactions) }))
    rows.sort((a, b) => b.m.value - a.m.value)
    return rows.slice(0, 8)
  }, [positions, transactions])

  const totals = useMemo(() => {
    const m = positions.map((position) => positionMetrics(position))
    const value = m.reduce((a, x) => a + x.value, 0)
    const day = m.reduce((a, x) => a + x.dayChange, 0)
    const gain = m.reduce((a, x) => a + x.totalGain, 0)
    const cost = m.reduce((a, x) => a + x.costBasis, 0)
    const prev = value - day
    return {
      value,
      day,
      dayPct: prev ? day / prev : 0,
      gain,
      gainPct: cost ? gain / cost : 0,
    }
  }, [positions])

  const recentTxns = useMemo(() => transactions.slice(0, 8), [transactions])

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-medium uppercase tracking-[.15em] text-brand">Today</p><h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Your portfolio, at a glance</h1><p className="mt-2 text-sm text-muted">Your balances, income and next steps in one place.</p></div><div className="flex flex-wrap gap-2"><Link to="/transactions" className="rounded-xl border border-border px-3 py-2 text-xs font-medium hover:bg-surface-2">Review activity</Link><Link to="/protection" className="rounded-xl border border-brand/25 bg-brand/5 px-3 py-2 text-xs font-medium text-brand hover:bg-brand/10">Check protection →</Link></div></div>
      <PlanHealth />
      <SyncChanges />
      <DataReconciliation />

      {/* Your Accounts ------------------------------------------------------ */}
      <div className="mt-10 mb-4 flex items-center justify-between">
        <h2 className="text-xl font-semibold">Your Accounts</h2>
        <Link to="/connections" className="flex items-center gap-1 text-sm font-medium text-brand hover:underline">
          Manage Connections <ArrowUpRight size={15} />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {data.accounts.filter(a=>scope==='all'||a.id===scope).map((a) => (
          <AccountCard
            key={a.id}
            account={a}
            positions={data.positions}
            transactions={data.transactions}
            lastSyncAt={data.lastSyncAt}
            syncing={syncing}
            onSync={syncNow}
            onOpen={() => {
              navigate(`/account/${a.id}`)
            }}
          />
        ))}
      </div>

      {/* Top Positions + Recent Transactions -------------------------------- */}
      <div className="mt-8 grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Top Positions */}
        <div className="card overflow-hidden p-0">
          <div className="flex items-center justify-between px-5 py-4">
            <h3 className="text-lg font-semibold">Top Positions</h3>
            <div className="flex items-center gap-4">
              <span className="hidden items-center gap-1.5 text-xs text-faint sm:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-pos" /> Prices as of {relTime(lastSyncAt)}
              </span>
              <Link to="/positions" className="flex items-center gap-1 text-sm font-medium text-brand hover:underline">
                View All <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-sm">
              <thead>
                <tr className="border-y border-border-soft text-left text-xs text-muted">
                  <th className="whitespace-nowrap px-5 py-2.5 font-medium">Holding</th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Day Change</th>
                  <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">Total Gain</th>
                  <th className="whitespace-nowrap px-5 py-2.5 text-right font-medium">Value</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border-soft bg-surface-2/40 font-semibold">
                  <td className="px-5 py-3">Portfolio Total</td>
                  <ChangeCell amount={totals.day} pctValue={totals.dayPct * 100} />
                  <ChangeCell amount={totals.gain} pctValue={totals.gainPct * 100} />
                  <td className="num whitespace-nowrap px-5 py-3 text-right">{usd(totals.value)}</td>
                </tr>
                {topPositions.map(({ p, m }) => (
                  <tr
                    key={p.id}
                    onClick={() => setSelectedPos(p)}
                    className="cursor-pointer border-b border-border-soft last:border-0 hover:bg-surface-2/40"
                  >
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2 font-semibold"><span>{p.symbol}</span><BucketBadge bucket={bucketOf(p)} /></span>
                    </td>
                    <ChangeCell amount={m.dayChange} pctValue={m.dayChangePct * 100} />
                    <ChangeCell amount={m.totalGain} pctValue={m.totalGainPct * 100} />
                    <td className="num whitespace-nowrap px-5 py-3 text-right font-semibold">{usd(m.value)}</td>
                  </tr>
                ))}
                {topPositions.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-sm text-muted">
                      No positions in this account.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Transactions */}
        <div className="card overflow-hidden p-0">
          <div className="flex items-center justify-between px-5 py-4">
            <h3 className="text-lg font-semibold">Recent Transactions</h3>
            <Link to="/transactions" className="flex items-center gap-1 text-sm font-medium text-brand hover:underline">
              View All <ArrowUpRight size={14} />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-sm">
              <thead>
                <tr className="border-y border-border-soft text-left text-xs text-muted">
                  <th className="px-5 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Symbol</th>
                  <th className="px-4 py-2.5 font-medium">Description</th>
                  <th className="px-5 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {recentTxns.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTxn(t)}
                    className="cursor-pointer border-b border-border-soft last:border-0 hover:bg-surface-2/40"
                  >
                    <td className="whitespace-nowrap px-5 py-3 text-xs text-muted">{shortDate(t.date)}</td>
                    <td className="px-4 py-3"><Badge>{t.type}</Badge></td>
                    <td className="px-4 py-3 font-semibold">{t.symbol ?? '—'}{t.strike ? <span className="num ml-1.5 text-[11px] font-normal text-faint">{usd(t.strike)}{t.exp ? ` · ${shortDate(t.exp)}` : ''}</span> : null}</td>
                    <td className="w-full max-w-0 truncate px-4 py-3 text-xs text-muted">{t.description}</td>
                    <td className={clsx('num whitespace-nowrap px-5 py-3 text-right font-medium', t.amount > 0 ? 'text-pos' : t.amount < 0 ? 'text-neg' : 'text-faint')}>{t.amount === 0 ? usd(0) : usd(t.amount, { sign: true })}</td>
                  </tr>
                ))}
                {recentTxns.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-sm text-muted">
                      No transactions yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <PositionDrawer position={selectedPos} onClose={() => setSelectedPos(null)} />
      <TransactionDrawer txn={selectedTxn} onClose={() => setSelectedTxn(null)} />
    </div>
  )
}

// ---- Account card matching the paycheck2portfolio layout ----
function AccountCard({
  account,
  positions,
  transactions,
  lastSyncAt,
  syncing,
  onSync,
  onOpen,
}: {
  account: Account
  positions: Position[]
  transactions: Transaction[]
  lastSyncAt: string
  syncing: boolean
  onSync: () => void
  onOpen: () => void
}) {
  const acctPositions = positions.filter((p) => p.accountId === account.id)
  const acctTxns = transactions.filter((t) => t.accountId === account.id)
  const summary = portfolioSummary(acctPositions, [account], account.id, acctTxns)
  const equityColor = summary.equityPct >= 0.999 ? 'text-ink' : 'text-[#f0a94a]'
  const allocation = BUCKETS.map((bucket) => ({ bucket, value: acctPositions.filter((p) => bucketOf(p) === bucket).reduce((sum, p) => sum + p.shares * p.lastPrice, 0) }))
  const allocationTotal = allocation.reduce((sum, b) => sum + b.value, 0)

  return (
    <div
      onClick={onOpen}
      className="card group cursor-pointer p-5 transition-colors hover:border-border"
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-tile-blue text-[#5aa2ff]">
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

      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4">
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

      <div className="mt-5 flex h-1.5 overflow-hidden rounded-full bg-white/[0.04]" title="Account allocation by portfolio bucket">
        {allocation.filter((b) => b.value > 0).map((b) => <span key={b.bucket} style={{ width: `${allocationTotal ? (b.value / allocationTotal) * 100 : 0}%`, backgroundColor: BUCKET_COLOR[b.bucket] }} />)}
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-border-soft pt-3.5">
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
          <button
            onClick={(e) => {
              e.stopPropagation()
              onSync()
            }}
            title="Sync account"
            className="grid h-7 w-7 place-items-center rounded-md hover:bg-surface-2 hover:text-ink"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
          </button>
          <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
        </div>
      </div>
    </div>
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

// Dollar change with its percentage stacked underneath — keeps the half-width
// dashboard tables from needing a horizontal scroll.
function ChangeCell({ amount, pctValue }: { amount: number; pctValue: number }) {
  return (
    <td className={clsx('num whitespace-nowrap px-4 py-3 text-right leading-tight', posNeg(amount))}>
      {usd(amount, { sign: true })}
      <span className="block text-[11px] opacity-70">{pct(pctValue, { sign: true })}</span>
    </td>
  )
}

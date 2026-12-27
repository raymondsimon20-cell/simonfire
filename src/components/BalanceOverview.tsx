import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, Clock3, ShieldCheck, Sparkles, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { MonthlyBalanceSnapshot, SnapshotStatus } from '../lib/types'
import { shortDate, usd } from '../lib/format'
import { coverageGap, historySource, type StatementMonth } from '../lib/statement-history'
import { brokerageDate } from '../lib/balance-snapshots'

export function HistoryBadge({ row }: { row: StatementMonth }) {
  const automatic = row.statements.some((item) => item.source === 'Automatic snapshot')
  const partial = !row.complete || (row.monthEnd === false && row.month < brokerageDate().slice(0, 7))
  const gap = coverageGap(row)
  return <span title={gap || undefined} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-medium tracking-wide ${partial ? 'border-amber-300/20 bg-amber-300/5 text-amber-200' : automatic ? 'border-sky-300/20 bg-sky-300/5 text-sky-200' : 'border-[#c7a96b]/25 bg-[#c7a96b]/10 text-[#e1c887]'}`}>
    {automatic ? <Clock3 size={11}/> : <ShieldCheck size={11}/>}{partial ? row.missingAccounts.length && row.statements.length ? `${row.statements.length} of ${row.statements.length + row.missingAccounts.length} accounts` : 'Partial coverage' : historySource(row)}
  </span>
}

export function SnapshotStatusBar({ snapshots, status }: { snapshots: MonthlyBalanceSnapshot[]; status?: SnapshotStatus }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer) }, [])
  const latest = snapshots.map((row) => row.latest.capturedAt).sort().at(-1)
  const stale = latest && now - new Date(latest).getTime() > 36 * 3600_000
  const attention = status?.state === 'error' || status?.state === 'reconnect' || stale
  const title = status?.state === 'reconnect' ? 'Reconnect Schwab to resume snapshots' : attention ? 'Snapshot capture needs attention' : latest ? 'Automatic tracking' : 'Ready for automatic tracking'
  const detail = status?.state === 'reconnect' ? 'Saved history is retained.' : status?.state === 'error' ? 'The last capture failed. Saved history is retained.' : stale ? `Last saved ${shortDate(latest!)}. Sync to refresh.` : latest ? `Last saved ${shortDate(latest)} · nightly and on sync${status?.state === 'partial' ? ' · transaction review needed' : ''}` : 'Connect or sync Schwab to save your first balance.'
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-soft px-3 py-2">
    <div className="flex items-center gap-3"><span className={`h-1.5 w-1.5 rounded-full ${attention ? 'bg-amber-300' : latest ? 'bg-emerald-400 shadow-[0_0_10px_#34d39955]' : 'bg-slate-500'}`}/><div><p className="text-xs font-medium text-ink">{title}</p><p className="mt-0.5 text-[11px] text-faint">{detail}</p></div></div>
    <Link to="/connections" className="inline-flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-brand">{attention || !latest ? 'Manage connection' : 'Connection details'}<ArrowUpRight size={12}/></Link>
  </div>
}

export function BalanceOverview({ equity, label, date, profit, funding, estimated, note, badge }: {
  equity?: number; label: string; date: string; profit?: number; funding?: number; estimated?: boolean; note: string; badge?: ReactNode
}) {
  return <section className="card mb-4 overflow-hidden p-0" aria-label="Balance sheet">
    <div className="grid gap-4 p-4 sm:grid-cols-3 sm:gap-6 sm:p-5">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2"><span className="flex items-center gap-1.5 text-xs text-muted"><Wallet size={14}/>{label}</span>{badge}</div>
        <div className="num text-2xl font-semibold tracking-tight">{equity == null ? '—' : usd(equity)}</div>
        <p className="mt-1 text-[11px] text-faint">{date}</p>
      </div>
      <div className="border-t border-border-soft pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
        <div className="mb-2 flex items-center gap-1.5 text-xs text-muted"><Sparkles size={14}/>Investment result</div>
        <div className={`num text-2xl font-semibold tracking-tight ${profit == null ? 'text-faint' : profit >= 0 ? 'text-pos' : 'text-neg'}`}>{profit == null ? '—' : usd(profit, { sign: true })}</div>
        <p className="mt-1 text-[11px] text-faint">{estimated ? 'Estimated · ' : ''}After deposits & withdrawals</p>
      </div>
      <div className="border-t border-border-soft pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
        <div className="mb-2 text-xs text-muted">Net funding</div>
        <div className="num text-2xl font-semibold tracking-tight">{funding == null ? '—' : usd(funding, { sign: true })}</div>
        <p className="mt-1 text-[11px] text-faint">Deposits less withdrawals</p>
      </div>
    </div>
    <p className="border-t border-border-soft px-4 py-2.5 text-[11px] leading-5 text-muted sm:px-5">{note}</p>
  </section>
}

import { useSearchParams } from 'react-router-dom'
import { AiCategorization } from '../components/AiCategorization'
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Download, Search, ChevronRight, Trash2, BookmarkPlus } from 'lucide-react'
import { useScoped, useStore } from '../lib/store'
import { TXN_TYPES } from '../lib/seed'
import { usd, qty, intfmt, shortDate } from '../lib/format'
import { PageHeader, Button, Badge } from '../components/ui'
import { AddContributionModal } from '../components/AddContributionModal'
import { downloadCsv } from '../lib/csv'
import clsx from 'clsx'
import { TransactionDrawer } from '../components/TransactionDrawer'
import { TransferMatcher } from '../components/TransferMatcher'
import type { Transaction } from '../lib/types'
import { usePersistentState } from '../lib/persistent-state'
import { dateRangeStart, localISODate } from '../lib/date-range'
import { automaticReviewCutoff, isTransactionAutoReviewed, isTransactionReviewed, duplicateTransactionIds, isClosingSale } from '../lib/transaction-review'
import { SourceBadge } from '../components/SourceBadge'
import { useConfirmDialog } from '../components/ConfirmDialog'
import { useMediaQuery } from '../lib/use-media-query'

const RANGE_LABEL = { '30': 'last 30 days', '90': 'last 90 days', '365': 'last 12 months', all: '' }
// Looking for a data problem means looking through everything, not only the
// date range chosen for the rest of the app.
const PROBLEM_VIEWS = new Set(['duplicates', 'missing-symbol', 'missing-pl'])

export default function Transactions() {
  const isDesktop = useMediaQuery('(min-width:768px)')
  const { data, setTransactionsReviewed, deleteTransaction, archiveTransactions, dismissDuplicateFlags, restoreTransaction, dateRange, setDateRange, setSavedTransactionViews } = useStore()
  const { transactions, accounts } = useScoped()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState(false)
  const [type, setType] = usePersistentState('simonfire.transactions.type', 'all')
  const [symbol, setSymbol] = usePersistentState('simonfire.transactions.symbol', '')
  const [from, setFrom] = usePersistentState('simonfire.transactions.from', '')
  const [to, setTo] = usePersistentState('simonfire.transactions.to', '')
  const [showTotals, setShowTotals] = useState(false)
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [review, setReview] = usePersistentState('simonfire.transactions.review', 'all')
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTransaction = searchParams.get('transaction')
  const requestedQuery = searchParams.get('q')
  useEffect(() => { if (requestedQuery != null) setSymbol(requestedQuery) }, [requestedQuery, setSymbol])
  const drawerTransaction = transactions.find((t) => t.id === (requestedTransaction ?? selectedTransaction?.id)) ?? null
  const selectTransaction = (transaction: Transaction | null) => {
    setSelectedTransaction(transaction)
    if (requestedTransaction != null) setSearchParams((params) => { const next = new URLSearchParams(params); next.delete('transaction'); return next }, { replace: true })
  }
  const requestedReview = searchParams.get('review')
  useEffect(() => {
    if (requestedReview == null) return
    if (PROBLEM_VIEWS.has(requestedReview)) setReview(requestedReview)
    setType('all')
    setSymbol('')
    setFrom('')
    setTo('')
    setSearchParams((params) => { const next = new URLSearchParams(params); next.delete('review'); return next }, { replace: true })
  }, [requestedReview, setReview, setType, setSymbol, setFrom, setTo, setSearchParams])
  const savedViews = data.savedTransactionViews ?? []
  const setSavedViews = setSavedTransactionViews
  const deferredSymbol = useDeferredValue(symbol)
  const [activeView, setActiveView] = useState<number | null>(null)
  const dialogs = useConfirmDialog()

  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ''

  const duplicateIds = useMemo(() => duplicateTransactionIds(transactions), [transactions])
  const reviewedCount = useMemo(() => transactions.filter((t) => isTransactionReviewed(t)).length, [transactions])
  const missingPlCount = useMemo(() => transactions.filter((transaction) => isClosingSale(transaction) && transaction.pl == null).length, [transactions])
  const missingSymbolCount = useMemo(() => transactions.filter((transaction) => transaction.type === 'Dividend' && !transaction.symbol).length, [transactions])

  const filtered = useMemo(
    () => {
      const query = deferredSymbol.trim().toLowerCase()
      const start = from || (PROBLEM_VIEWS.has(review) ? '' : dateRangeStart(dateRange))
      const end = to || (PROBLEM_VIEWS.has(review) ? '' : localISODate())
      return transactions.filter((t) => {
        if (type !== 'all' && t.type !== type) return false
        if (review === 'reviewed' && !isTransactionReviewed(t)) return false
        if (review === 'needs-review' && isTransactionReviewed(t)) return false
        if (review === 'missing-pl' && !(isClosingSale(t) && t.pl == null)) return false
        if (review === 'missing-symbol' && !(t.type === 'Dividend' && !t.symbol)) return false
        if (review === 'duplicates' && !duplicateIds.has(t.id)) return false
        if (start && t.date < start) return false
        if (end && t.date > end) return false
        if (query && !(t.symbol ?? '').toLowerCase().includes(query) && !t.description.toLowerCase().includes(query)) return false
        return true
      })
    },
    [transactions, type, deferredSymbol, review, duplicateIds, from, to, dateRange],
  )

  const limitedByRange = !from && dateRange !== 'all' && !PROBLEM_VIEWS.has(review)
  const hasFilters = type !== 'all' || symbol !== '' || from !== '' || to !== '' || review !== 'all'
  const clearFilters = () => { setType('all'); setSymbol(''); setFrom(''); setTo(''); setReview('all'); setActiveView(null) }

  // Reset before rendering a changed filter result, so a previously expanded list
  // never mounts thousands of rows for a new search or account scope.
  const [visibility, setVisibility] = useState({ filtered, count: 200 })
  if (visibility.filtered !== filtered) setVisibility({ filtered, count: 200 })
  const visibleCount = visibility.filtered === filtered ? visibility.count : 200
  const visibleTransactions = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

  const filteredDuplicateIds = filtered.filter((t) => duplicateIds.has(t.id)).map((t) => t.id)
  const selectedVisible = filtered.filter((t) => selectedIds.has(t.id)).map((t) => t.id)
  const toggleSelected = useCallback((id: string) => setSelectedIds((old) => { const next = new Set(old); if (next.has(id)) next.delete(id); else next.add(id); return next }), [])
  const reviewSelected = (reviewed: boolean) => { setTransactionsReviewed(selectedVisible, reviewed); setSelectedIds(new Set()) }

  const hasFees = useMemo(() => filtered.some((t) => !!t.fee), [filtered])
  // Only show option columns when there is at least one option trade in view.
  const hasOptions = useMemo(() => filtered.some((t) => t.strike != null || t.exp != null), [filtered])

  const totalsByType = useMemo(() => {
    const m = new Map<string, { count: number; amount: number }>()
    for (const t of filtered) {
      const e = m.get(t.type) ?? { count: 0, amount: 0 }
      e.count++
      e.amount += t.amount
      m.set(t.type, e)
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count)
  }, [filtered])

  const exportCsv = () => {
    downloadCsv('transactions.csv', [
      ['Date', 'Type', 'Symbol', 'Strike', 'Exp', 'Account', 'Description', 'Amount', 'Units', 'Fee', 'P/L'],
      ...filtered.map((t) => [
        t.date,
        t.type,
        t.symbol ?? '',
        t.strike ?? '',
        t.exp ?? '',
        accName(t.accountId),
        t.description,
        t.amount.toFixed(2),
        t.units.toFixed(4),
        t.fee?.toFixed(2) ?? '',
        t.pl?.toFixed(2) ?? '',
      ]),
    ])
  }
  const archiveOne = async (id: string) => { if (await dialogs.confirm('Archive transaction', 'Archive this transaction? It remains available in Archived transactions below.', 'Archive')) deleteTransaction(id) }

  // Rows keep the same handlers between renders; the handlers read the latest state.
  const rowActions = useRef({ selectTransaction, archiveOne })
  useEffect(() => { rowActions.current = { selectTransaction, archiveOne } })
  const openRow = useCallback((t: Transaction) => rowActions.current.selectTransaction(t), [])
  const archiveRow = useCallback((id: string) => { void rowActions.current.archiveOne(id) }, [])

  return (
    <div>
      <PageHeader
        title="Transactions"
        subtitle="All transactions across your accounts"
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

      <div className="card mb-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative w-full min-w-52 sm:w-auto sm:flex-1">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              aria-label="Search transactions"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="Search symbol or description…"
              className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-3 text-sm outline-none"
            />
          </span>
          <select aria-label="Transaction type" value={type} onChange={(e) => setType(e.target.value)} className="min-w-0 flex-1 rounded-lg sm:flex-none border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none">
            <option value="all">All types</option>
            {TXN_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select aria-label="Transaction review" value={review} onChange={(event) => setReview(event.target.value)} className="min-w-0 flex-1 rounded-lg sm:flex-none border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none"><option value="all">All records ({transactions.length})</option><option value="needs-review">Needs review ({transactions.length - reviewedCount})</option><option value="reviewed">Reviewed ({reviewedCount})</option><option value="missing-symbol">Dividends missing tickers ({missingSymbolCount})</option><option value="missing-pl">Sales missing P/L ({missingPlCount})</option><option value="duplicates">Potential duplicates ({duplicateIds.size})</option></select>
          <span className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
            <input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm outline-none [color-scheme:dark]" />
            <span className="text-faint">–</span>
            <input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm outline-none [color-scheme:dark]" />
          </span>
        </div>
        <div className="mt-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
          <span aria-live="polite"><strong className="text-ink">{intfmt(filtered.length)}</strong> transaction{filtered.length === 1 ? '' : 's'}{limitedByRange && ` · ${RANGE_LABEL[dateRange]}`}</span>
          {limitedByRange && <button onClick={() => setDateRange('all')} className="font-semibold text-brand">Show all history</button>}
          {hasFilters && <button onClick={clearFilters} className="font-semibold text-brand">Clear filters</button>}
          <button onClick={() => setShowTotals((s) => !s)} aria-expanded={showTotals} className="flex items-center gap-1 hover:text-ink">Totals by type<ChevronRight size={13} className={clsx('transition-transform', showTotals && 'rotate-90')} /></button>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {savedViews.length > 0 && <select aria-label="Saved transaction views" value={activeView ?? ''} onChange={(event) => { const index = Number(event.target.value); const view = savedViews[index]; if (!view) { setActiveView(null); return } setActiveView(index); setType(view.type); setSymbol(view.symbol); setFrom(view.from); setTo(view.to); setReview(view.review) }} className="rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-xs text-ink"><option value="">Saved views</option>{savedViews.map((view, index) => <option key={`${view.name}-${index}`} value={index}>{view.name}</option>)}</select>}
            {activeView != null && <div className="flex items-center gap-2 text-[10px]"><button onClick={async () => { const name = await dialogs.prompt('Rename saved view', 'Choose a clearer name for this filter set.', 'View name', savedViews[activeView].name); if (name) setSavedViews(savedViews.map((view, index) => index === activeView ? { ...view, name } : view)) }} className="text-brand">Rename</button><button onClick={() => { if (activeView <= 0) return; const next = [...savedViews]; [next[activeView - 1], next[activeView]] = [next[activeView], next[activeView - 1]]; setSavedViews(next); setActiveView(activeView - 1) }} disabled={activeView === 0} className="text-muted disabled:opacity-30">↑</button><button onClick={() => { if (activeView >= savedViews.length - 1) return; const next = [...savedViews]; [next[activeView + 1], next[activeView]] = [next[activeView], next[activeView + 1]]; setSavedViews(next); setActiveView(activeView + 1) }} disabled={activeView === savedViews.length - 1} className="text-muted disabled:opacity-30">↓</button><button onClick={async () => { if (await dialogs.confirm('Delete saved view', `Delete “${savedViews[activeView].name}”?`, 'Delete')) { setSavedViews(savedViews.filter((_, index) => index !== activeView)); setActiveView(null) } }} className="text-neg">Delete</button></div>}
            {hasFilters && activeView == null && <button onClick={async () => { const name = await dialogs.prompt('Save transaction view', 'Save the current filters for quick access.', 'View name'); if (name) { setSavedViews([...savedViews, { name, type, symbol, from, to, review }]); setActiveView(savedViews.length) } }} className="flex items-center gap-1.5 hover:text-ink"><BookmarkPlus size={14}/> Save view</button>}
          </span>
        </div>
        {showTotals && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {totalsByType.map(([t, v]) => (
              <div key={t} className="rounded-xl border border-border-soft p-3">
                <Badge>{t}</Badge>
                <div className={clsx('num mt-2 text-sm font-semibold', v.amount >= 0 ? 'text-pos' : 'text-neg')}>
                  {usd(v.amount, { sign: true })}
                </div>
                <div className="text-xs text-faint">{v.count} txns</div>
              </div>
            ))}
          </div>
        )}
        {review === 'duplicates' && filteredDuplicateIds.length > 0 && <div className="mt-3 flex flex-wrap gap-2"><Button onClick={() => dismissDuplicateFlags(filteredDuplicateIds)}>Keep both · clear shown flags</Button><Button onClick={async () => { if (await dialogs.confirm('Archive duplicate records', `${filteredDuplicateIds.length} potential duplicate record${filteredDuplicateIds.length === 1 ? '' : 's'} will be archived. One copy remains and archived records can be restored.`, 'Archive duplicates')) archiveTransactions(filteredDuplicateIds) }}><Trash2 size={14}/> Archive shown duplicates</Button></div>}
      </div>

      <TransferMatcher onSelect={selectTransaction}/>
      <AiCategorization transactions={filtered} selectedIds={selectedVisible}/>
      <div className="mb-3 flex min-h-9 flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" aria-label="Select all filtered transactions" checked={filtered.length > 0 && selectedVisible.length === filtered.length} onChange={(e) => setSelectedIds(e.target.checked ? new Set(filtered.map((t) => t.id)) : new Set())}/> Select all {intfmt(filtered.length)}</label>
        {selectedVisible.length > 0
          ? <><span className="text-muted">{intfmt(selectedVisible.length)} selected</span><Button onClick={() => reviewSelected(true)}>Mark reviewed</Button><Button onClick={() => reviewSelected(false)}>Undo review</Button></>
          : <span className="text-faint" title="Data-quality warnings still apply. Undo review brings an older record back into the queue.">Records before {shortDate(automaticReviewCutoff())} count as reviewed.</span>}
      </div>
      {isDesktop ? <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-border-soft text-left text-xs text-muted">
              <th className="px-3 py-3"><span className="sr-only">Select</span></th><th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Review</th><th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Date</th>
              <th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Type</th>
              <th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Symbol</th>
              {hasOptions && <th className="px-2.5 py-3 min-[1400px]:px-4 text-right font-medium">Strike</th>}
              {hasOptions && <th className="px-2.5 py-3 min-[1400px]:px-4 text-right font-medium">Exp</th>}
              <th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Account</th>
              <th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Description</th>
              <th className="px-2.5 py-3 min-[1400px]:px-4 text-right font-medium">Amount</th>
              <th className="px-2.5 py-3 min-[1400px]:px-4 text-right font-medium">Units</th>
              {hasFees && <th className="px-2.5 py-3 min-[1400px]:px-4 text-right font-medium">Fee</th>}
              <th className="px-2.5 py-3 min-[1400px]:px-4 text-right font-medium">P/L</th>
              <th className="px-2 py-3" />
            </tr>
          </thead>
          <tbody>
            {visibleTransactions.map((t) => (
              <TransactionRow key={t.id} t={t} account={accName(t.accountId)} selected={selectedIds.has(t.id)} duplicate={duplicateIds.has(t.id)} hasOptions={hasOptions} hasFees={hasFees} onOpen={openRow} onToggle={toggleSelected} onArchive={archiveRow} />
            ))}
          </tbody>
        </table>
      </div> : <div className="space-y-2">{visibleTransactions.map((t) => <div key={t.id} className="card p-4"><label className="mb-3 flex items-center gap-2 text-xs"><input type="checkbox" aria-label={`Select transaction ${t.date} ${t.description}`} checked={selectedIds.has(t.id)} onChange={() => toggleSelected(t.id)}/><ReviewStatus t={t} /></label><button onClick={() => selectTransaction(t)} className="w-full text-left"><div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2"><strong>{t.symbol ?? t.type}</strong><SourceBadge source={t.dataSource === 'statement' ? 'statement' : t.dataSource === 'csv' ? 'csv' : t.dataSource === 'manual' ? 'manual' : 'api'}/></div><div className="mt-1 text-xs text-faint">{shortDate(t.date)} · {accName(t.accountId)}</div></div><span className={clsx('num text-sm font-semibold', t.amount >= 0 ? 'text-pos' : 'text-neg')}>{usd(t.amount, { sign: true })}</span></div><div className="mt-2 truncate text-xs text-muted">{t.description}</div>{isClosingSale(t) && <div className="mt-2 flex justify-between text-xs"><span className="text-faint">Realized P/L</span><span className={t.pl == null ? 'text-[#e1c887]' : t.pl >= 0 ? 'text-pos' : 'text-neg'}>{t.pl == null ? 'Needs cost basis' : usd(t.pl, { sign: true })}</span></div>}</button></div>)}</div>}

      <div className="mt-3 text-center text-xs text-faint" aria-live="polite">
        Showing {visibleTransactions.length} of {filtered.length} transactions.
        {filtered.length > visibleCount && <button onClick={() => setVisibility({ filtered, count: visibleCount + 200 })} className="ml-2 font-semibold text-brand">Load {Math.min(200, filtered.length - visibleCount)} more</button>}
      </div>
      {requestedTransaction && !drawerTransaction && <p role="status" className="mt-4 text-sm text-muted">This transaction is unavailable in the current account scope. It may belong to another account or have been archived or removed. Try choosing its account or All accounts.</p>}

      {(data.archivedTransactions?.length ?? 0) > 0 && <div className="card mt-4"><button onClick={() => setShowArchived((value) => !value)} className="flex w-full items-center justify-between text-sm font-semibold"><span>Archived transactions ({data.archivedTransactions!.length})</span><ChevronRight size={15} className={showArchived ? 'rotate-90' : ''}/></button>{showArchived && <div className="mt-3 divide-y divide-border-soft">{data.archivedTransactions!.map((transaction) => <div key={transaction.id} className="flex items-center gap-3 py-2 text-xs"><span className="text-faint">{transaction.date}</span><span className="min-w-0 flex-1 truncate">{transaction.description}</span><span className="num">{usd(transaction.amount)}</span><button onClick={() => restoreTransaction(transaction.id)} className="font-semibold text-brand">Restore</button></div>)}</div>}</div>}
      <AddContributionModal open={modal} onClose={() => setModal(false)} />
      <TransactionDrawer txn={drawerTransaction} onClose={() => selectTransaction(null)} />
    </div>
  )
}

function ReviewStatus({ t }: { t: Transaction }) {
  const reviewed = isTransactionReviewed(t)
  return <span className={reviewed ? 'text-pos' : 'text-faint'} title={t.review ? `Last reviewed ${new Date(t.review.reviewedAt).toLocaleString()}` : undefined}>{isTransactionAutoReviewed(t) ? 'Auto-reviewed' : reviewed ? 'Reviewed' : t.review ? 'Changed' : 'To review'}</span>
}

// Memoized so ticking one box or typing a filter does not redraw every row.
const TransactionRow = memo(function TransactionRow({ t, account, selected, duplicate, hasOptions, hasFees, onOpen, onToggle, onArchive }: {
  t: Transaction
  account: string
  selected: boolean
  duplicate: boolean
  hasOptions: boolean
  hasFees: boolean
  onOpen: (t: Transaction) => void
  onToggle: (id: string) => void
  onArchive: (id: string) => void
}) {
  return (
    <tr onClick={() => onOpen(t)} className="group cursor-pointer border-b border-border-soft hover:bg-surface-2/40">
      <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select transaction ${t.date} ${t.description}`} checked={selected} onChange={() => onToggle(t.id)}/></td>
      <td className="whitespace-nowrap px-2.5 py-3 min-[1400px]:px-4 text-xs"><ReviewStatus t={t} /></td>
      <td className="whitespace-nowrap px-2.5 py-3 min-[1400px]:px-4 text-muted">{shortDate(t.date)}</td>
      <td className="px-2.5 py-3 min-[1400px]:px-4"><Badge>{t.type}</Badge></td>
      <td className="px-2.5 py-3 min-[1400px]:px-4 font-semibold"><span className="flex items-center gap-1.5">{t.symbol ?? '—'}<SourceBadge source={t.dataSource === 'statement' ? 'statement' : t.dataSource === 'csv' ? 'csv' : t.dataSource === 'manual' ? 'manual' : 'api'}/></span></td>
      {hasOptions && <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right text-faint">{t.strike != null ? usd(t.strike) : '–'}</td>}
      {hasOptions && <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right text-faint">{t.exp ? shortDate(t.exp) : '–'}</td>}
      <td className="px-2.5 py-3 min-[1400px]:px-4 text-xs text-muted">{account}</td>
      <td className="max-w-[190px] min-[1400px]:max-w-[260px] truncate px-2.5 py-3 min-[1400px]:px-4 text-muted">{t.description}{duplicate && <span className="ml-2 rounded bg-[#c7a96b]/10 px-1.5 py-0.5 text-[10px] text-[#e1c887]" title="Same account, date, type, symbol, amount, units, and normalized description as an earlier record">Potential duplicate</span>}</td>
      <td className={clsx('num px-2.5 py-3 min-[1400px]:px-4 text-right font-medium', t.amount > 0 ? 'text-pos' : t.amount < 0 ? 'text-neg' : 'text-faint')}>
        {t.amount === 0 ? usd(0) : usd(t.amount, { sign: true })}
      </td>
      <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right">{t.units ? qty(t.units) : '-'}</td>
      {hasFees && <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right text-faint">{t.fee ? usd(t.fee) : '-'}</td>}
      <td className={clsx('num px-2.5 py-3 min-[1400px]:px-4 text-right', t.pl != null ? (t.pl >= 0 ? 'text-pos' : 'text-neg') : 'text-faint')}>
        {t.pl != null ? <span title={t.plEstimated ? 'Estimated from available trade history and average cost; not a tax-lot figure' : undefined}>{t.plEstimated ? '≈' : ''}{usd(t.pl, { sign: true })}</span> : '-'}
      </td>
      <td className="px-2 py-3">
        <button
          onClick={(event) => { event.stopPropagation(); onArchive(t.id) }}
          className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
          aria-label="Archive transaction"
          title="Archive"
        >
          <Trash2 size={14} className="text-faint hover:text-neg" />
        </button>
      </td>
    </tr>
  )
})

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  X,
  Calendar,
  Landmark,
  Building2,
  DollarSign,
  BarChart3,
  Wallet,
  TrendingUp,
  ExternalLink,
  ChevronDown,
  Check,
  Pencil,
} from 'lucide-react'
import type { Transaction, TxnType } from '../lib/types'
import { useStore } from '../lib/store'
import { portfolioSummary } from '../lib/calc'
import { usd, qty, shortDate, posNeg } from '../lib/format'
import { Badge } from './ui'
import clsx from 'clsx'
import { spendingExclusionKey } from '../lib/spending'
import { isTransactionAutoReviewed, isTransactionReviewed, isClosingSale } from '../lib/transaction-review'
import { FundingDecision } from './FundingDecision'
import { fundingTransfers, isFundingCash, isFundingJournal } from '../lib/funding-review'

function Tile({
  icon,
  label,
  value,
  valueClass,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  valueClass?: string
}) {
  return (
    <div className="rounded-xl border border-border-soft bg-surface-2/50 p-3.5">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        {icon}
        <span>{label}</span>
      </div>
      <div className={clsx('num mt-1.5 text-base font-semibold', valueClass)}>{value}</div>
    </div>
  )
}

const TYPE_OPTIONS: TxnType[] = [
  'Buy',
  'Sell',
  'Dividend',
  'Interest',
  'Contribution',
  'W-2',
  'Loan',
  'Withdrawal',
  'Bill Payment',
  'Transfer',
  'Fee',
  'Tax Withholding',
  'Corporate Action',
  'Other',
]

// Category edits are saved as overrides for this transaction only.
function CategoryEditor({ txn }: { txn: Transaction }) {
  const { updateTransaction } = useStore()
  const [open, setOpen] = useState(false)
  const [localType, setLocalType] = useState<TxnType>(txn.type)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => setLocalType(txn.type), [txn.id, txn.type])
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])
  return (
    <div className="relative inline-block" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-md hover:opacity-90"
        title="Change category"
      >
        <Badge>{localType}</Badge>
        <Pencil size={12} className="text-faint" />
        <ChevronDown size={13} className="text-faint" />
      </button>
      {open && (
        <div className="absolute left-0 z-[110] mt-1.5 w-48 overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
          <div className="border-b border-border-soft px-3 py-2 text-xs font-medium text-faint">
            Change this transaction · saved for future syncs
          </div>
          {TYPE_OPTIONS.map((t) => (
            <button
              key={t}
              onClick={() => {
                setLocalType(t)
                updateTransaction(txn.id, { type: t })
                setOpen(false)
              }}
              className={clsx(
                'flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-2',
                t === localType ? 'text-ink' : 'text-muted',
              )}
            >
              {t}
              {t === localType && <Check size={14} className="text-brand" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function SymbolEditor({ txn }: { txn: Transaction }) {
  const { data, assignTransactionSymbol } = useStore()
  const choices = useMemo(() => [...new Set([
    ...data.positions.filter((position) => !position.isOption).map((position) => position.symbol),
    ...data.transactions.map((transaction) => transaction.symbol).filter((symbol): symbol is string => !!symbol),
  ])].sort(), [data.positions, data.transactions])
  const [value, setValue] = useState(txn.symbol ?? '')
  useEffect(() => setValue(txn.symbol ?? ''), [txn.id, txn.symbol])
  return <label className="mt-3 block text-xs text-muted"><span>Dividend symbol</span><div className="mt-1 flex gap-2"><input list="dividend-symbols" value={value} onChange={(event) => setValue(event.target.value.toUpperCase())} placeholder="Ticker" className="min-w-0 flex-1 rounded-xl border border-border bg-surface-2 px-3 py-2.5 font-mono text-sm text-ink outline-none"/><datalist id="dividend-symbols">{choices.map((symbol) => <option key={symbol} value={symbol}/>)}</datalist><button onClick={() => value && assignTransactionSymbol(txn.id, value)} disabled={!value || value === txn.symbol} className="rounded-xl border border-border px-3 text-xs font-medium text-brand disabled:opacity-40">Save</button></div><span className="mt-1 block text-faint">Saved for matching payments on future syncs and other devices.</span></label>
}

function RealizedPlEditor({ txn }: { txn: Transaction }) {
  const { updateTransaction } = useStore()
  const [value, setValue] = useState(txn.pl?.toFixed(2) ?? '')
  useEffect(() => setValue(txn.pl?.toFixed(2) ?? ''), [txn.id, txn.pl])
  const valid = value.trim() !== '' && Number.isFinite(Number(value))
  return <div className="mt-4 rounded-xl border border-border-soft bg-surface-2/40 p-3"><label className="text-xs text-muted"><span>Realized P/L</span><div className="mt-1 flex gap-2"><span className="flex min-w-0 flex-1 items-center rounded-lg border border-border bg-surface-2 px-3"><span className="text-faint">$</span><input type="number" step="0.01" value={value} onChange={(event) => setValue(event.target.value)} placeholder="Enter Schwab realized gain or loss" className="num min-w-0 flex-1 bg-transparent px-1 py-2 text-sm text-ink outline-none"/></span><button onClick={() => valid && updateTransaction(txn.id, { pl: Number(value), plEstimated: false, plSource: 'manual' })} disabled={!valid} className="rounded-lg border border-border px-3 text-xs font-semibold text-brand disabled:opacity-40">Save</button>{txn.plSource === 'manual' && <button onClick={() => updateTransaction(txn.id, { pl: undefined, plEstimated: undefined, plSource: undefined })} className="rounded-lg border border-border px-3 text-xs text-muted">Clear</button>}</div></label><div className="mt-2 text-[10px] text-faint">Enter the realized gain or loss shown by Schwab, including its sign. Manual values persist after sync and across devices. Clearing restores any estimate the app can reconstruct.</div>{txn.pl != null && <div className="mt-2 text-[10px] font-medium text-pos">Current source: {txn.plSource === 'statement' ? 'Schwab statement' : txn.plSource === 'csv' ? 'Schwab CSV' : txn.plSource === 'manual' ? 'Manual Schwab value' : txn.plEstimated ? 'App estimate' : 'Broker/imported value'}</div>}</div>
}

export function TransactionDrawer({
  txn: selectedTxn,
  onClose,
}: {
  txn: Transaction | null
  onClose: () => void
}) {
  const { data, toggleSpendingExclusion, setTransactionsReviewed } = useStore()
  const txn = selectedTxn ? data.transactions.find((t) => t.id === selectedTxn.id) ?? selectedTxn : null
  const navigate = useNavigate()

  useEffect(() => {
    if (!txn) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [txn, onClose])

  const detail = useMemo(() => {
    if (!txn) return null
    const account = data.accounts.find((a) => a.id === txn.accountId)
    const summary = portfolioSummary(data.positions, data.accounts, txn.accountId, data.transactions)
    const holding = txn.symbol
      ? data.positions.find((p) => p.accountId === txn.accountId && p.symbol === txn.symbol)
      : undefined
    const qty = holding?.shares ?? 0
    const value = holding ? holding.shares * holding.lastPrice : 0
    return { account, summary, qty, value }
  }, [txn, data])

  const open = !!txn && !!detail
  const spendingEligible = !!txn && txn.amount < 0 && ['Withdrawal', 'Bill Payment', 'Interest', 'Fee'].includes(txn.type)
  const exclusionKey = txn ? spendingExclusionKey(txn) : ''
  const excludedFromSpending = !!exclusionKey && (data.spendingExclusions ?? []).includes(exclusionKey)
  const fundingEligible=!!txn&&(isFundingCash(txn)||isFundingJournal(txn))&&txn.amount!==0&&txn.units===0
  const transfer=useMemo(()=>txn?fundingTransfers(data.transactions).groups.find(g=>[...g.incoming,...g.outgoing].some(t=>t.id===txn.id)):undefined,[data.transactions,txn])

  return createPortal(
    <>
      <div
        className={clsx(
          'fixed inset-0 z-[90] bg-black/60 transition-opacity',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={onClose}
      />
      <aside
        className={clsx(
          'fixed right-0 top-0 z-[100] flex h-full w-full max-w-[440px] flex-col overflow-y-auto border-l border-border bg-surface shadow-2xl transition-transform duration-300',
          open ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        {txn && detail && (
          <div className="p-6">
            <div className="flex items-start justify-between gap-4">
              <h2 className="text-lg font-bold leading-snug">{txn.description}</h2>
              <button onClick={onClose} className="text-faint hover:text-ink">
                <X size={22} />
              </button>
            </div>

            <div className="my-4 rounded-xl border border-border-soft p-3 text-xs">
              <div className="flex items-center justify-between gap-3"><span className={isTransactionReviewed(txn) ? 'text-pos' : 'text-muted'}>{isTransactionAutoReviewed(txn) ? 'Older than four months · treated as reviewed' : isTransactionReviewed(txn) ? 'Reviewed' : txn.review ? 'Changed since you reviewed it' : 'Not marked as reviewed'}</span><button className="font-semibold text-brand" onClick={() => setTransactionsReviewed([txn.id], !isTransactionReviewed(txn))}>{isTransactionReviewed(txn) ? 'Undo review' : 'Mark reviewed'}</button></div>
              {txn.review && <div className="mt-2 text-faint">Last reviewed {new Date(txn.review.reviewedAt).toLocaleString()}</div>}
              <div className="mt-2 text-faint">Optional. Marking a record as reviewed does not change any calculation.</div>
            </div>
            <div className="mb-3 mt-7 text-sm font-semibold text-muted">Transaction Details</div>
            <div className="grid grid-cols-2 gap-3">
              <Tile icon={<Calendar size={13} />} label={txn.statement && !txn.brokerTransactionId ? "Recorded Date" : "Trade Date"} value={shortDate(txn.date)} />
              <Tile icon={<Calendar size={13} />} label="Settlement Date" value={shortDate(txn.statement?.date ?? txn.date)} />
              <Tile icon={<Landmark size={13} />} label="Account" value={detail.account?.name ?? '—'} />
              <Tile icon={<Building2 size={13} />} label="Institution" value={detail.account?.broker ?? '—'} />
            </div>
            <div className="mt-3">
              <CategoryEditor txn={txn} />
              <div className="mt-2 flex items-center gap-2 text-xs text-faint">
                <span className="h-1.5 w-1.5 rounded-full bg-[#c7a96b]" />
                {txn.classificationSource === 'rule' ? 'Classified by your saved rule · persists after sync' : txn.classificationSource === 'automatic' ? 'Automatically classified from Schwab details' : txn.classificationSource === 'manual' ? 'Manually classified' : 'Category supplied by Schwab · review if needed'}
              </div>
              {txn.type === 'Dividend' && <SymbolEditor txn={txn} />}
              {spendingEligible && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-border-soft bg-surface-2/40 p-3"><input type="checkbox" checked={excludedFromSpending} onChange={() => toggleSpendingExclusion(exclusionKey)} className="mt-0.5 accent-[#c7a96b]"/><span><span className="block text-xs font-medium">Exclude from spending average</span><span className="mt-0.5 block text-[10px] text-faint">Use this for one-time withdrawals or transfers that should not count as recurring spending. This choice persists after sync and across devices.</span></span></label>}
            </div>

            <div className="mb-3 mt-7 text-sm font-semibold text-muted">Financials</div>
            <div className="space-y-3">
              <Tile
                icon={<DollarSign size={13} />}
                label="Cash Impact"
                value={txn.amount === 0 ? usd(0) : usd(txn.amount, { sign: true })}
                valueClass={txn.amount > 0 ? 'text-pos' : txn.amount < 0 ? 'text-neg' : ''}
              />
              {txn.symbol && <Tile icon={<BarChart3 size={13} />} label="Symbol" value={txn.symbol} />}
              {txn.units !== 0 && <Tile icon={<BarChart3 size={13} />} label="Units" value={qty(txn.units)} />}
            </div>
            {isClosingSale(txn) && <RealizedPlEditor txn={txn} />}
            {fundingEligible&&<div className="mt-4">{transfer&&<div className="mb-3 rounded-lg border border-border-soft p-3 text-xs text-muted"><strong className="text-ink">Confirmed account transfer</strong><p className="mt-1">{[...new Set(transfer.outgoing.map(t=>data.accounts.find(a=>a.id===t.accountId)?.name??t.accountId))].join(' + ')} → {[...new Set(transfer.incoming.map(t=>data.accounts.find(a=>a.id===t.accountId)?.name??t.accountId))].join(' + ')}</p><p className="mt-1">This account: {usd(txn.amount,{sign:true})} · all legs combined: {usd(-transfer.fee,{sign:true})}{transfer.fee?' (transfer fee)':''}</p></div>}<FundingDecision key={txn.id} transaction={txn}/></div>}
            {txn.statement && <div className="mt-4 rounded-lg border border-border-soft p-3 text-xs text-muted"><strong className="text-ink">Schwab PDF statement</strong><div className="mt-1">{txn.statement.fileName} · page {txn.statement.page}, row {txn.statement.row}</div><div className="mt-1">Settlement/process date: {txn.statement.date}</div></div>}

            <div className="mb-3 mt-7 text-sm font-semibold text-muted">Latest account snapshot · {shortDate(data.lastSyncAt.slice(0,10))}</div>
            <p className="mb-3 text-xs leading-5 text-faint">Latest synced values for this account. Historical cash and margin reconciliation is available in the ledger when saved balance observations cover the period.</p>
            <div className="grid grid-cols-2 gap-3">
              <Tile icon={<BarChart3 size={13} />} label="Current Portfolio Value" value={usd(detail.summary.gross, { cents: false })} />
              <Tile icon={<Wallet size={13} />} label="Net Equity" value={usd(detail.summary.net, { cents: false })} />
              <Tile icon={<DollarSign size={13} />} label="Cash Balance" value={usd(detail.account?.cash ?? 0)} />
              {txn.symbol && <Tile icon={<BarChart3 size={13} />} label={`${txn.symbol} Qty`} value={qty(detail.qty)} />}
              {txn.symbol && (
                <div className="col-span-2">
                  <Tile icon={<TrendingUp size={13} />} label={`${txn.symbol} Value`} value={usd(detail.value)} valueClass={posNeg(detail.value)} />
                </div>
              )}
            </div>

            <button
              onClick={() => {
                onClose()
                navigate('/transactions')
              }}
              className="mt-7 flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface-2 py-3 text-sm font-medium hover:bg-[#1c2740]"
            >
              <ExternalLink size={15} /> View in Transactions
            </button>
          </div>
        )}
      </aside>
    </>,
    document.body,
  )
}

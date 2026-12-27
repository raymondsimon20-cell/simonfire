import { Fragment, useMemo, useState } from 'react'
import { Search, ArrowUpRight, ArrowDownRight, RefreshCcw, ArrowLeftRight, ChevronDown, Plus, X, Tags, Trash2, ListChecks, Check, Download } from 'lucide-react'
import { useInternalTransferIds, useScoped, useStore } from '../lib/store'
import { ledgerKpis, groupByMonth } from '../lib/calc'
import { usd, qty, shortDate, monthLabel } from '../lib/format'
import { KpiCard, PageHeader, Badge, Button } from '../components/ui'
import { TransactionDrawer } from '../components/TransactionDrawer'
import type { Transaction, TxnType } from '../lib/types'
import { normalizeTransactionPattern } from '../lib/transaction-classification'
import { useToast } from '../components/Toast'
import { LedgerIncome } from '../components/LedgerIncome'
import { brokerageDate } from '../lib/balance-snapshots'
import { LedgerReconciliation } from '../components/LedgerReconciliation'
import { TransferMatcher } from '../components/TransferMatcher'
import {filterLedgerRows,ledgerMovement,ledgerCashKind,ledgerCategory} from '../lib/ledger-view'
import {usePersistentState} from '../lib/persistent-state'
import {useMediaQuery} from '../lib/use-media-query'
import {downloadCsv} from '../lib/csv'
import clsx from 'clsx'

const OPEN_MONTHS = 1 // latest month expanded by default
const PAGE = 100 // rows shown per month before "Show more"
const CATEGORIES = ['Dividend', 'Interest', 'Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Transfer', 'Fee', 'Tax Withholding', 'Corporate Action', 'Buy', 'Sell', 'Other']

export default function Ledger() {
  const { transactions, accounts, scope } = useScoped()
  const {setScope}=useStore()
  const internalIds=useInternalTransferIds()
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[category,setCategory]=useState('all'),[symbol,setSymbol]=useState(''),[search,setSearch]=useState('')
  const [internalPreference,setShowInternal]=usePersistentState('simonfire.ledger.show-internal',false)
  const showInternal=internalPreference===true
  const [collapsed,setCollapsed]=useState<Record<string,boolean>>({}),[rowLimit,setRowLimit]=useState<Record<string,number>>({})
  const [selected,setSelected]=useState<Transaction|null>(null),[toolsOpen,setToolsOpen]=useState(false)
  const [reconciliationOpen,setReconciliationOpen]=useState(false)
  const desktop=useMediaQuery('(min-width: 768px)')
  const columns=8
  const accName=(id:string)=>accounts.find(a=>a.id===id)?.name??id
  const view=useMemo(()=>filterLedgerRows(transactions,{from,to,category,symbol,search,showInternal},internalIds),[transactions,from,to,category,symbol,search,showInternal,internalIds])
  const kpis=useMemo(()=>ledgerKpis(view.matches,internalIds),[view.matches,internalIds])
  const groups=useMemo(()=>groupByMonth(view.matches,internalIds,new Set(view.rows.map(t=>t.id))),[view.matches,view.rows,internalIds])
  const filtering=Boolean(from||to||category!=='all'||symbol||search)
  const isOpen=(ym:string,index:number)=>collapsed[ym]==null?index<OPEN_MONTHS||filtering:!collapsed[ym]
  const toggleMonth=(ym:string,open:boolean)=>setCollapsed(old=>({...old,[ym]:open}))
  const clear=()=>{setFrom('');setTo('');setCategory('all');setSymbol('');setSearch('');setScope('all')}
  const exportRows=()=>downloadCsv('ledger.csv',[
    ['Date','Account','Category','Symbol','Description','Raw cash impact','Units','Tags','Movement','Cash classification','Review decision','Transfer group'],
    ...view.rows.map(t=>[t.date,accName(t.accountId),t.type,t.symbol??'',t.description,t.amount,t.units,t.tags.join('; '),ledgerMovement(t,internalIds)??'',ledgerCashKind(t,internalIds),t.fundingReview?.kind??'',t.fundingReview?.kind==='internal'?t.fundingReview.pairId:'']),
  ])
  const more=(ym:string,count:number)=>{
    const limit=rowLimit[ym]??PAGE
    return count>limit?<Button onClick={()=>setRowLimit(old=>({...old,[ym]:limit+PAGE}))}>Show {Math.min(PAGE,count-limit)} more · {limit} of {count}</Button>:null
  }
  const monthTotals=(g:typeof groups[number])=><span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs"><span className="text-pos">In {usd(g.inflows,{sign:true})}</span><span className="text-neg">Out {usd(-g.expenses-g.deployed-g.fundingOut)}</span>{g.internalNet!==0&&<span className="text-muted">Account transfers {usd(g.internalNet,{sign:true})}</span>}{g.hiddenCount>0&&<span className="text-faint">{g.hiddenCount} internal hidden</span>}<span className={clsx('font-semibold',g.net>=0?'text-pos':'text-neg')}>Net {usd(g.net,{sign:true})}</span></span>
  return <div>
    <PageHeader title="Ledger" subtitle="Cash activity, clearly grouped by month" right={<Button onClick={exportRows} disabled={!view.rows.length}><Download size={15}/>Export CSV</Button>}/>
    <LedgerIncome compact month={(to||from||brokerageDate()).slice(0,7)}/>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <label className="flex w-full min-w-0 items-center gap-2 text-xs text-muted sm:w-auto">Account<select aria-label="Ledger account" value={scope} onChange={e=>setScope(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 p-2 text-sm text-ink"><option value="all">All accounts</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <div className="flex w-full min-w-0 items-center gap-2 text-xs text-muted sm:w-auto"><span>Date</span><input aria-label="Ledger start date" type="date" value={from} onChange={e=>setFrom(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-xs text-ink [color-scheme:dark]"/><span>–</span><input aria-label="Ledger end date" type="date" value={to} onChange={e=>setTo(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-xs text-ink [color-scheme:dark]"/></div>
      <select aria-label="Ledger category" value={category} onChange={e=>setCategory(e.target.value)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink"><option value="all">All categories</option>{CATEGORIES.map(c=><option key={c}>{c}</option>)}</select>
      <span className="relative min-w-0"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"/><input aria-label="Ledger symbol" value={symbol} onChange={e=>setSymbol(e.target.value)} placeholder="Symbol" className="w-28 rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-3 text-sm"/></span>
      <span className="relative min-w-40 flex-1"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"/><input aria-label="Search ledger transactions" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Description, symbol, amount or tag…" className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-3 text-sm"/></span>
      {(filtering||scope!=='all')&&<Button onClick={clear}>Clear all</Button>}
      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted"><input type="checkbox" role="switch" checked={showInternal} onChange={e=>setShowInternal(e.target.checked)} className="accent-brand"/>Show internal movements<span className="text-faint">({view.internalCount.toLocaleString()} {showInternal?'shown':'hidden'})</span></label>
    </div>
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted" aria-live="polite">
      <span>{view.rows.length.toLocaleString()} transactions</span>
      {kpis.unresolvedCount>0&&<a href="#ledger-reconciliation" onClick={()=>setReconciliationOpen(true)} className="ml-auto font-medium text-brand">{kpis.unresolvedCount.toLocaleString()} pending classification</a>}
      {scope!=='all'&&<button onClick={()=>setScope('all')} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-1">{accName(scope)}<X size={11}/></button>}
      {category!=='all'&&<button onClick={()=>setCategory('all')} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-1">{category}<X size={11}/></button>}
      {(from||to)&&<button onClick={()=>{setFrom('');setTo('')}} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-1">{from||'Start'} – {to||'Today'}<X size={11}/></button>}
      {symbol&&<button onClick={()=>setSymbol('')} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-1">{symbol}<X size={11}/></button>}
      {search&&<button onClick={()=>setSearch('')} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-1">Search: {search}<X size={11}/></button>}
    </div>
    {from&&to&&from>to&&<p role="alert" className="mb-3 text-xs text-brand">Choose an end date on or after the start date.</p>}
    <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard label="Total inflows" value={usd(kpis.totalInflows,{sign:true})} valueClass="text-pos" sub={`${kpis.inflowCount.toLocaleString()} transactions`} icon={<ArrowUpRight size={20}/>} tile="green" info="Money received, including deposits, income and sale proceeds. Internal movements and unresolved transfers are excluded."/>
      <KpiCard label="Total expenses" value={usd(-kpis.totalExpenses)} valueClass="text-neg" sub={`${kpis.expenseCount.toLocaleString()} transactions`} icon={<ArrowDownRight size={20}/>} tile="orange" info="Actual bills, fees, taxes, margin interest and verified transfer fees. External funding withdrawals are shown separately."/>
      <KpiCard label="Capital deployed" value={usd(-kpis.capitalDeployed)} valueClass="text-[#5aa2ff]" sub={`${kpis.capitalCount.toLocaleString()} ${kpis.capitalCount===1?'purchase':'purchases'}`} icon={<RefreshCcw size={20}/>} tile="blue" info="Cash used to buy securities; not an operating expense."/>
      <KpiCard label="Net cash movement" value={usd(kpis.netCashMovement,{sign:true})} valueClass={kpis.netCashMovement>=0?'text-pos':'text-neg'} sub={`${kpis.cashActivityCount.toLocaleString()} cash records · includes account transfers`} icon={<ArrowLeftRight size={20}/>} tile="purple" info="Inflows minus expenses, purchases and external funding withdrawals, plus net transfers between the accounts in view. Hiding rows never changes these totals."/>
    </div>
    {desktop ? <div className="card overflow-x-auto p-0">
      <table aria-label="Ledger transactions" className="w-full min-w-[920px] text-sm">
        <thead><tr className="border-b border-border-soft text-left text-xs text-muted">
          {['Date','Account','Category','Symbol','Description'].map(label=><th key={label} className="px-3 py-2.5 font-medium">{label}</th>)}
          <th className="px-3 py-2.5 text-right font-medium">Cash impact</th>
          <th className="px-3 py-2.5 text-right font-medium">Units</th>
          <th className="px-3 py-2.5 font-medium">Tags</th>
        </tr></thead>
        <tbody>{groups.map((g,index)=>{
          const open=isOpen(g.ym,index),limit=rowLimit[g.ym]??PAGE
          return <Fragment key={g.ym}>
            <tr className="border-b border-border-soft bg-surface-2/60">
              <td colSpan={3} className="px-3 py-2.5"><button aria-expanded={open} aria-label={`${open?'Collapse':'Expand'} ${monthLabel(g.ym)}`} onClick={()=>toggleMonth(g.ym,open)} className="flex items-center gap-2 font-semibold"><ChevronDown size={15} className={clsx(!open&&'-rotate-90')}/>{monthLabel(g.ym)}<span className="font-normal text-faint">({g.count})</span></button></td>
              <td colSpan={5} className="px-3 py-2.5">{monthTotals(g)}</td>
            </tr>
            {open&&g.rows.slice(0,limit).map(t=><LedgerRow key={t.id} t={t} account={accName(t.accountId)} movement={ledgerMovement(t,internalIds)} cashKind={ledgerCashKind(t,internalIds)} label={ledgerCategory(t,internalIds)} onOpen={setSelected}/>)}
            {open&&g.rows.length>limit&&<tr><td colSpan={columns} className="p-3 text-center">{more(g.ym,g.rows.length)}</td></tr>}
          </Fragment>
        })}
        {!groups.length&&<tr><td colSpan={columns} className="px-3 py-10 text-center text-muted">No transactions match these filters.{view.internalCount>0&&!showInternal?' Turn on Show internal movements to see the hidden records.':''}</td></tr>}
        </tbody>
      </table>
    </div> : <div className="space-y-3" aria-label="Ledger transactions">
      {groups.map((g,index)=>{
        const open=isOpen(g.ym,index),limit=rowLimit[g.ym]??PAGE
        return <section className="card overflow-hidden p-0" key={g.ym}>
          <button aria-expanded={open} aria-label={`${open?'Collapse':'Expand'} ${monthLabel(g.ym)}`} onClick={()=>toggleMonth(g.ym,open)} className="w-full space-y-2 bg-surface-2/60 p-3 text-left"><span className="flex items-center gap-2 text-sm font-semibold"><ChevronDown size={15} className={clsx(!open&&'-rotate-90')}/>{monthLabel(g.ym)}<span className="text-faint">({g.count})</span></span>{monthTotals(g)}</button>
          {open&&g.rows.slice(0,limit).map(t=>{
            const movement=ledgerMovement(t,internalIds)
            return <div key={t.id} className="border-t border-border-soft p-3">
              <button onClick={()=>setSelected(t)} className="block w-full space-y-2 text-left">
                <span className="flex items-start justify-between gap-3"><span className="text-xs text-muted">{shortDate(t.date)} · {ledgerCategory(t,internalIds)}</span><span className={clsx('num shrink-0 font-semibold',movement||ledgerCashKind(t,internalIds)==='unresolved'?'text-muted':t.amount>0?'text-pos':t.amount<0?'text-neg':'text-faint')}>{usd(t.amount,{sign:true})}</span></span>
                <span className="block text-sm leading-5">{t.description}</span>
                <span className="flex flex-wrap gap-2 text-xs text-faint">{t.symbol&&<strong className="text-ink">{t.symbol}</strong>}<span>{accName(t.accountId)}</span>{t.units!==0&&<span>{qty(t.units)} units</span>}</span>
              </button>
              <div className="mt-2"><LedgerTags t={t}/></div>
            </div>
          })}
          {open&&g.rows.length>limit&&<div className="p-3 text-center">{more(g.ym,g.rows.length)}</div>}
        </section>
      })}
      {!groups.length&&<div className="card py-10 text-center text-sm text-muted">No transactions match these filters.{view.internalCount>0&&!showInternal?' Turn on Show internal movements to see the hidden records.':''}</div>}
    </div>}
    {groups.length>OPEN_MONTHS&&!filtering&&<p className="mt-2 text-right text-xs text-faint">Older months are collapsed. Select a month to expand it.</p>}
    <details id="ledger-reconciliation" className="card mt-4 scroll-mt-24 p-0" open={reconciliationOpen} onToggle={e=>{if(e.target===e.currentTarget)setReconciliationOpen(e.currentTarget.open)}}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Reconciliation &amp; transfers{kpis.unresolvedCount>0&&<span className="ml-2 text-xs font-normal text-muted">{kpis.unresolvedCount} pending</span>}</summary>
      {reconciliationOpen&&<div className="border-t border-border-soft p-4">
        <div className="mb-3 grid gap-2 text-xs sm:grid-cols-3"><div className="rounded-lg border border-border-soft p-3"><span className="text-muted">External funding</span><p className="num mt-1">{usd(kpis.fundingIn,{sign:true})} in · {usd(-kpis.fundingOut)} out</p></div><div className="rounded-lg border border-border-soft p-3"><span className="text-muted">Transfers between accounts in view</span><p className="num mt-1">{usd(kpis.internalNet,{sign:true})} net · {usd(kpis.internalIn)} in / {usd(kpis.internalOut)} out</p></div><div className="rounded-lg border border-border-soft p-3"><span className="text-muted">Awaiting classification</span><p className="num mt-1">{kpis.unresolvedCount} records · {usd(kpis.unresolvedCash,{sign:true})} unconfirmed cash</p></div></div>
        <p className="mb-3 text-xs leading-5 text-faint">Cash↔margin journals are bookkeeping. Confirmed account transfers affect each account; both sides cancel when included together. External funding withdrawals are separate from expenses. {kpis.unresolvedCount>0?'Unresolved amounts remain visible and are excluded from confirmed totals until reviewed.':''}</p>
        <TransferMatcher onSelect={setSelected}/>
        <LedgerReconciliation from={from} to={to} onSelect={setSelected}/>
      </div>}
    </details>
    <details className="card mt-5 p-0" onToggle={e=>setToolsOpen(e.currentTarget.open)}><summary className="cursor-pointer p-4 text-sm font-semibold">Category tools & automatic rules</summary>{toolsOpen&&<div className="space-y-3 border-t border-border-soft p-4"><CategoryCleanup/><RulesPanel presetContains={search} matchCount={view.rows.length}/></div>}</details>
    <TransactionDrawer txn={selected} onClose={()=>setSelected(null)}/>
  </div>
}

// Collapse a description to a stable pattern by dropping account numbers, masks,
// and long digit runs, so "OVERDRAFT TO INVESTOR CHECKING 3142" and "…3143"
// group together.
const CLEANUP_CATS: TxnType[] = ['Dividend', 'Interest', 'Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Transfer', 'Fee', 'Tax Withholding', 'Corporate Action']

// Surfaces every transaction still sitting in the catch-all "Other" category,
// grouped by description pattern, and lets you categorize each group in one
// click — which creates a tag rule so it also sticks for future syncs.
function CategoryCleanup() {
  const { data, addRule } = useStore()
  const [open, setOpen] = useState(false)
  const [edits, setEdits] = useState<Record<string, { contains: string; type: string }>>({})
  const [direction, setDirection] = useState<'all' | 'positive' | 'negative' | 'zero'>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkType, setBulkType] = useState('')
  const { push } = useToast()

  const groups = useMemo(() => {
    const m = new Map<string, { key: string; pattern: string; direction: 'positive' | 'negative' | 'zero'; count: number; total: number }>()
    for (const t of data.transactions) {
      if (t.type !== 'Other') continue
      const pattern = normalizeTransactionPattern(t.description) || t.description.toUpperCase()
      const cashDirection = t.amount > 0 ? 'positive' : t.amount < 0 ? 'negative' : 'zero'
      const key = `${cashDirection}|${pattern}`
      const g = m.get(key) ?? { key, pattern, direction: cashDirection, count: 0, total: 0 }
      g.count++
      g.total += t.amount
      m.set(key, g)
    }
    return [...m.values()].sort((a, b) => b.count - a.count || Math.abs(b.total) - Math.abs(a.total))
  }, [data.transactions])

  const visibleGroups = direction === 'all' ? groups : groups.filter((g) => g.direction === direction)

  const totalOther = groups.reduce((s, g) => s + g.count, 0)

  const setEdit = (pattern: string, patch: Partial<{ contains: string; type: string }>) =>
    setEdits((prev) => {
      const base = prev[pattern] ?? { contains: pattern, type: '' }
      return { ...prev, [pattern]: { ...base, ...patch } }
    })

  const apply = (g: (typeof groups)[number], forcedType?: string, quiet = false) => {
    const e = edits[g.key] ?? { contains: g.pattern, type: '' }
    const contains = (e.contains || g.pattern).trim()
    const nextType = forcedType || e.type
    if (!contains || !nextType) return
    addRule({ contains, tag: '', setType: nextType as TxnType, amountDirection: g.direction, enabled: true })
    setEdits((prev) => {
      const n = { ...prev }
      delete n[g.key]
      return n
    })
    setSelected((prev) => {
      const n = new Set(prev)
      n.delete(g.key)
      return n
    })
    if (!quiet) push('Category rule saved', 'success', `${g.count} transaction${g.count === 1 ? '' : 's'} classified as ${nextType}`)
  }

  const applySelected = () => {
    if (!bulkType) return
    const chosen = groups.filter((g) => selected.has(g.key))
    const count = chosen.reduce((sum, g) => sum + g.count, 0)
    chosen.forEach((g) => apply(g, bulkType, true))
    push('Bulk classification saved', 'success', `${count} transactions · rules will persist after sync`)
    setBulkType('')
  }

  return (
    <div className="card mb-4 p-0">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-5 py-3.5 text-left">
        <ListChecks size={17} className={totalOther > 0 ? 'text-[#f0a94a]' : 'text-brand'} />
        <span className="font-semibold">Clean Up Categories</span>
        <span className={clsx('rounded-md px-1.5 py-0.5 text-xs', totalOther > 0 ? 'bg-[#2a2010] text-[#f0a94a]' : 'bg-surface-2 text-faint')}>
          {totalOther}
        </span>
        <span className="text-xs text-faint">
          {totalOther > 0 ? `uncategorized across ${groups.length} pattern${groups.length === 1 ? '' : 's'}` : 'everything categorized'}
        </span>
        <ChevronDown size={16} className={clsx('ml-auto text-faint transition-transform', !open && '-rotate-90')} />
      </button>

      {open && (
        <div className="border-t border-border-soft p-5">
          {groups.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted">
              <Check size={16} className="text-brand" /> Nothing sitting in “Other” — all transactions are categorized.
            </div>
          ) : (
            <>
              <p className="mb-4 text-xs text-faint">
                Groups are split by description and cash direction, so the same Schwab label can be treated differently when money comes in or goes out. Select several rows to label them together.
              </p>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {(['all', 'positive', 'negative', 'zero'] as const).map((d) => (
                  <button key={d} onClick={() => setDirection(d)} className={clsx('rounded-lg border px-3 py-1.5 text-xs capitalize', direction === d ? 'border-brand bg-brand/10 text-ink' : 'border-border text-muted hover:bg-surface-2')}>
                    {d === 'all' ? 'All' : d === 'positive' ? 'Inflows +' : d === 'negative' ? 'Outflows −' : 'Zero cash'}
                  </button>
                ))}
                <span className="ml-auto text-xs text-faint">{visibleGroups.length} groups</span>
              </div>
              {selected.size > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand/40 bg-brand/5 p-3">
                  <span className="text-sm font-medium">{selected.size} selected</span>
                  <select value={bulkType} onChange={(e) => setBulkType(e.target.value)} className="rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-ink outline-none">
                    <option value="">Set category…</option>
                    {CLEANUP_CATS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <Button variant="primary" onClick={applySelected}>Apply to selected</Button>
                  <button onClick={() => setSelected(new Set())} className="text-xs text-muted hover:text-ink">Clear</button>
                </div>
              )}
              <div className="space-y-2">
                {visibleGroups.map((g) => {
                  const e = edits[g.key] ?? { contains: g.pattern, type: '' }
                  return (
                    <div key={g.key} className={clsx('flex flex-wrap items-center gap-3 rounded-lg border bg-surface-2/40 px-3 py-2.5 text-sm', selected.has(g.key) ? 'border-brand/60' : 'border-border-soft')}>
                      <input type="checkbox" checked={selected.has(g.key)} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n })} className="h-4 w-4 rounded-full accent-[#3b82f6]" aria-label={`Select ${g.pattern}`} />
                      <span className="rounded-md bg-surface px-2 py-0.5 text-xs text-muted">{g.count}×</span>
                      <span className={clsx('num text-xs', g.total >= 0 ? 'text-pos' : 'text-neg')}>{usd(g.total, { sign: true })}</span>
                      <input
                        value={e.contains}
                        onChange={(ev) => setEdit(g.key, { contains: ev.target.value })}
                        className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-brand"
                      />
                      <span className="text-faint">→</span>
                      <select
                        value={e.type}
                        onChange={(ev) => setEdit(g.key, { type: ev.target.value })}
                        className="rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-ink outline-none"
                      >
                        <option value="">Set category…</option>
                        {CLEANUP_CATS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <Button variant="primary" onClick={() => apply(g)}>Apply</Button>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function RulesPanel({ presetContains, matchCount }: { presetContains: string; matchCount: number }) {
  const { data, addRule, updateRule, removeRule } = useStore()
  const rules = data.tagRules ?? []
  const [open, setOpen] = useState(false)
  const [contains, setContains] = useState('')
  const [tag, setTag] = useState('')
  const [setType, setSetType] = useState('')

  const add = () => {
    const c = contains.trim()
    const t = tag.trim()
    if (!c || (!t && !setType)) return
    addRule({ contains: c, tag: t, setType: (setType || undefined) as TxnType | undefined, enabled: true })
    setContains('')
    setTag('')
    setSetType('')
  }

  return (
    <div className="card mb-4 p-0">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-5 py-3.5 text-left">
        <Tags size={17} className="text-brand" />
        <span className="font-semibold">Tag Rules</span>
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-faint">{rules.length}</span>
        <span className="text-xs text-faint">auto-apply to existing &amp; future transactions</span>
        <ChevronDown size={16} className={clsx('ml-auto text-faint transition-transform', !open && '-rotate-90')} />
      </button>

      {open && (
        <div className="border-t border-border-soft p-5">
          {/* Add rule */}
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-muted">
              <div className="mb-1">Description contains</div>
              <input
                value={contains}
                onChange={(e) => setContains(e.target.value)}
                placeholder="e.g. BEST EGG"
                className="w-48 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              />
            </label>
            <label className="text-xs text-muted">
              <div className="mb-1">Apply tag</div>
              <input
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="e.g. Loan payment"
                className="w-40 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              />
            </label>
            <label className="text-xs text-muted">
              <div className="mb-1">Set category (optional)</div>
              <select value={setType} onChange={(e) => setSetType(e.target.value)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none">
                <option value="">— leave as is —</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <Button variant="primary" onClick={add}><Plus size={15} /> Add rule</Button>
            {presetContains.trim() && (
              <button
                onClick={() => setContains(presetContains.trim())}
                className="text-xs text-brand hover:underline"
                title={`Use your current search (${matchCount} matching now)`}
              >
                Use search “{presetContains.trim()}” ({matchCount})
              </button>
            )}
          </div>

          {/* Existing rules */}
          {rules.length > 0 && (
            <div className="mt-4 space-y-2">
              {rules.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border-soft bg-surface-2/40 px-3 py-2 text-sm">
                  <input type="checkbox" checked={r.enabled} onChange={(e) => updateRule(r.id, { enabled: e.target.checked })} className="h-4 w-4 accent-[#3fd88a]" />
                  <span className="text-muted">contains</span>
                  <span className="rounded-md bg-surface px-2 py-0.5 font-mono text-xs">{r.contains}</span>
                  <span className="text-faint">→</span>
                  {r.tag && <span className="rounded-md bg-[#123024] px-2 py-0.5 text-xs font-medium text-[#3fd88a]">{r.tag}</span>}
                  {r.setType && <span className="text-xs text-muted">set <Badge>{r.setType}</Badge></span>}
                  {r.amountDirection && <span className="rounded-md bg-surface px-2 py-0.5 text-xs capitalize text-faint">{r.amountDirection} amounts only</span>}
                  <button onClick={() => removeRule(r.id)} className="ml-auto text-faint hover:text-neg"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-faint">
            Rules match on the transaction description (case-insensitive) and apply automatically on every sync. Rules created in category cleanup also preserve the selected cash direction.
          </p>
        </div>
      )}
    </div>
  )
}

function LedgerRow({
  t,
  account,
  movement,
  cashKind,
  label,
  onOpen,
}: {
  t: Transaction
  account: string
  movement:ReturnType<typeof ledgerMovement>
  cashKind:ReturnType<typeof ledgerCashKind>
  label:string
  onOpen: (t: Transaction) => void
}) {
  return (
    <tr
      onClick={() => onOpen(t)}
      tabIndex={0} aria-label={`View ${t.description} on ${shortDate(t.date)}`} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpen(t)}}}
      className="h-[45px] cursor-pointer border-b border-border-soft hover:bg-surface-2/40 focus-visible:outline focus-visible:outline-brand"
    >
      <td className="whitespace-nowrap px-3 py-1.5 text-muted">{shortDate(t.date)}</td>
      <td className="whitespace-nowrap px-3 py-1.5 text-xs text-muted">{account}</td>
      <td className="px-3 py-1.5"><Badge>{label}</Badge></td>
      <td className="px-3 py-1.5 font-semibold">{t.symbol ?? '—'}</td>
      <td title={t.description} className="min-w-56 max-w-md px-3 py-1.5 text-muted"><div className="flex items-center gap-2"><span className="truncate">{t.description}</span>{(movement||cashKind==='unresolved')&&<span className="shrink-0 text-[11px] text-faint" title={cashKind==='unresolved'?'Pending classification · excluded from confirmed totals':movement==='Account transfer'?'Account cash movement · included in net cash total':'Bookkeeping · no economic cash impact'}>{cashKind==='unresolved'?'Pending':movement==='Account transfer'?'Account cash':'Bookkeeping'}</span>}</div></td>
      <td className={clsx('num whitespace-nowrap px-3 py-1.5 text-right font-medium', movement||cashKind==='unresolved' ? 'text-muted' : t.amount > 0 ? 'text-pos' : t.amount < 0 ? 'text-neg' : 'text-faint')}>
        {t.amount === 0 ? usd(0) : usd(t.amount, { sign: true })}
      </td>
      <td className="num px-3 py-1.5 text-right">{t.units ? qty(t.units) : '—'}</td>
      <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}>
        <LedgerTags t={t}/>
      </td>
    </tr>
  )
}

function LedgerTags({t}:{t:Transaction}) {
  const {addTag,removeTag}=useStore()
  const [editing,setEditing]=useState(false)
  const [val,setVal]=useState('')
  const commit=()=>{
    if(val.trim())addTag(t.id,val.trim())
    setVal('')
    setEditing(false)
  }
  return <div className="flex flex-wrap items-center gap-1">
          {t.tags.map((tag) => (
            <span key={tag} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
              {tag}
              <button aria-label={`Remove tag ${tag}`} onClick={() => removeTag(t.id, tag)} className="grid min-h-7 min-w-7 place-items-center">
                <X size={11} className="hover:text-neg" />
              </button>
            </span>
          ))}
          {editing ? (
            <input
              autoFocus
              aria-label={`Tag for ${t.symbol??t.description}`}
              value={val}
              onChange={(e) => setVal(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {e.preventDefault();commit()}
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setVal('')
                  setEditing(false)
                }
              }}
              placeholder="Search or create…"
              className="w-32 rounded-md border border-brand bg-surface-2 px-2 py-1 text-xs outline-none"
            />
          ) : (
            <button
              aria-label={`Add tag to ${t.symbol??t.description}`}
              onClick={() => setEditing(true)}
              className="grid h-8 w-8 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-ink"
            >
              <Plus size={13} />
            </button>
          )}
        </div>
}

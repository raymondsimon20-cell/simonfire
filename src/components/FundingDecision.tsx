import { useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import { canGroupFunding, fundingTransfers, isFundingCash } from '../lib/funding-review'
import { shortDate, usd } from '../lib/format'
import type { Transaction } from '../lib/types'
import { Button } from './ui'

export function FundingDecision({transaction,onDone}:{transaction:Transaction;onDone?:()=>void}) {
  const {data,reviewFunding,reviewFundingGroup}=useStore()
  const [selected,setSelected]=useState<Set<string>>(new Set([transaction.id]))
  const [fee,setFee]=useState('0'),[search,setSearch]=useState(''),[allDates,setAllDates]=useState(false)
  const matched=useMemo(()=>fundingTransfers(data.transactions),[data.transactions])
  const txn=data.transactions.find(t=>t.id===transaction.id)??transaction
  const chosen=data.transactions.filter(t=>selected.has(t.id))
  const feeValue=fee.trim()?Number(fee):NaN
  const valid=canGroupFunding(chosen,feeValue)
  const difference=chosen.reduce((s,t)=>s+t.amount,0)+(Number.isFinite(feeValue)?feeValue:0)
  const accountName=(id:string)=>data.accounts.find(a=>a.id===id)?.name??id
  const candidates=data.transactions.filter(t=>t.id!==txn.id&&isFundingCash(t)&&!matched.ids.has(t.id)&&(!t.fundingReview||t.fundingReview.kind==='auto'||matched.invalid.has(t.id))&&(selected.has(t.id)||allDates||Math.abs(Date.parse(t.date)-Date.parse(txn.date))<=45*86400000)&&(!search||`${t.description} ${accountName(t.accountId)} ${t.amount.toFixed(2)}`.toLowerCase().includes(search.trim().toLowerCase()))).sort((a,b)=>Math.abs(Date.parse(a.date)-Date.parse(txn.date))-Math.abs(Date.parse(b.date)-Date.parse(txn.date)))
  const decide=(kind:'auto'|'external'|'bookkeeping',purpose?:'funding'|'spending')=>{reviewFunding(txn.id,kind,undefined,purpose);onDone?.()}
  return <div className="min-w-0 space-y-3 rounded-xl border border-border-soft bg-surface-2/30 p-3 text-xs">
    <div><strong>What happened to this money?</strong><p className="mt-1 leading-5 text-muted">{shortDate(txn.date)} · {accountName(txn.accountId)} · {usd(txn.amount,{sign:true})}</p></div>
    {matched.invalid.has(txn.id)&&<p role="status" className="text-brand">The saved transfer no longer balances or its partner is missing. Clear it or select all correct legs again.</p>}
    <div className="flex flex-wrap gap-2"><Button onClick={()=>decide('external','funding')}>{txn.amount<0?'External funding withdrawal':'Outside deposit'}</Button>{txn.amount<0&&<Button onClick={()=>decide('external','spending')}>Actual expense / bill</Button>}<Button onClick={()=>decide('bookkeeping')}>Bookkeeping only</Button>{txn.fundingReview&&txn.fundingReview.kind!=='auto'&&<Button onClick={()=>decide('auto')}>Clear decision</Button>}</div>
    <p className="text-[11px] leading-5 text-faint">External funding changes cash without being labeled spending. Choose an actual expense only when this record represents the payment itself. Bookkeeping has no economic cash impact.</p>
    <details><summary className="cursor-pointer font-semibold text-brand">Match an account transfer · including split payments</summary>
      <div className="mt-3 space-y-3">
        <p className="leading-5 text-muted">Select every outgoing and incoming leg. Their amounts must balance across different accounts. A fee must be entered explicitly from the broker’s record and requires a single outgoing leg.</p>
        <input aria-label="Search transfer partners" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Account, description or amount…" className="w-full rounded-lg border border-border bg-surface px-3 py-2"/>
        <label className="flex items-center gap-2 text-muted"><input type="checkbox" checked={allDates} onChange={e=>setAllDates(e.target.checked)} className="accent-brand"/>Show all dates (normally within 45 days)</label>
        <div className="max-h-64 space-y-1 overflow-auto">{candidates.slice(0,100).map(t=><label key={t.id} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border-soft p-2"><input type="checkbox" checked={selected.has(t.id)} onChange={e=>setSelected(prev=>{const next=new Set(prev);if(e.target.checked)next.add(t.id);else next.delete(t.id);return next})} className="mt-1 accent-brand"/><span className="min-w-0 flex-1"><span className="block font-medium">{accountName(t.accountId)} · {shortDate(t.date)}</span><span className="block break-words text-faint">{t.description}</span></span><strong className="num shrink-0">{usd(t.amount,{sign:true})}</strong></label>)}{!candidates.length&&<p className="py-3 text-muted">No available partner found. Import or sync the other account, or widen the dates.</p>}{candidates.length>100&&<p className="text-faint">Showing 100 matches. Narrow the search to find a specific record.</p>}</div>
        <label className="flex flex-wrap items-center gap-2">Verified transfer fee $<input aria-label="Verified transfer fee" type="number" min={0} step={.01} value={fee} onChange={e=>setFee(e.target.value)} className="num w-24 rounded-lg border border-border bg-surface p-2"/></label>
        <div className="flex flex-wrap items-center gap-3"><span className={valid?'text-pos':'text-brand'}>{chosen.length} legs selected · difference {usd(difference)}</span><Button variant="primary" disabled={!valid} onClick={()=>{reviewFundingGroup([...selected],feeValue);onDone?.()}}>Confirm transfer group</Button></div>
      </div>
    </details>
  </div>
}

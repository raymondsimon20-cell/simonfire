import { useMemo, useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { fundingTransfers, transferSuggestions, unmatchedTransfers } from '../lib/funding-review'
import { shortDate, usd } from '../lib/format'
import { useStore } from '../lib/store'
import type { Transaction } from '../lib/types'
import { Button } from './ui'
import { FundingDecision } from './FundingDecision'

export function TransferMatcher({onSelect}:{onSelect:(t:Transaction)=>void}) {
  const {data,scope,reviewFunding}=useStore()
  const [open,setOpen]=useState(false),[editing,setEditing]=useState<string|null>(null),[limit,setLimit]=useState(15)
  const accountName=(id:string)=>data.accounts.find(a=>a.id===id)?.name??id
  const analysis=useMemo(()=>{
    const matched=fundingTransfers(data.transactions),suggestions=transferSuggestions(data.transactions)
    const ids=new Set([...unmatchedTransfers(data.transactions,new Set()).map(t=>t.id),...suggestions.flatMap(s=>[s.outgoing.id,...s.candidates.map(t=>t.id)])])
    const pending=data.transactions.filter(t=>ids.has(t.id)&&(scope==='all'||t.accountId===scope)).sort((a,b)=>b.date.localeCompare(a.date))
    const invalidCount=pending.filter(t=>matched.invalid.has(t.id)).length
    return {...matched,pending,invalidCount,groups:matched.groups.filter(g=>scope==='all'||[...g.incoming,...g.outgoing].some(t=>t.accountId===scope))}
  },[data.transactions,scope])
  return <details className="card my-4 min-w-0 p-0" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 p-4"><ArrowLeftRight size={17} className="text-brand"/><div className="min-w-0"><h2 className="text-sm font-semibold">Transfer review</h2><p className="mt-1 text-xs text-muted">{analysis.groups.length} confirmed groups · {analysis.pending.length} records to review{analysis.invalidCount>0?` · ${analysis.invalidCount} saved legs need repair`:''}</p></div></summary>
    {open&&<div className="space-y-4 border-t border-border-soft p-4"><p className="text-xs leading-5 text-muted">Equal amounts and nearby dates are suggestions. Automatic matches require a shared broker reference. Confirmed account transfers affect each account’s cash; both legs cancel across accounts. Fees remain expenses.</p>
      {analysis.pending.slice(0,limit).map(t=><div key={t.id} className="min-w-0 rounded-xl border border-border-soft p-3 text-xs"><div className="flex flex-wrap items-start gap-3"><button onClick={()=>onSelect(t)} className="min-w-0 flex-1 text-left"><strong>{accountName(t.accountId)} · {shortDate(t.date)}</strong><span className="mt-1 block break-words text-muted">{t.description}</span></button><strong className="num">{usd(t.amount,{sign:true})}</strong><Button onClick={()=>setEditing(editing===t.id?null:t.id)}>{editing===t.id?'Close':'Review'}</Button></div>{analysis.invalid.has(t.id)&&<p className="mt-2 text-brand">Saved group is incomplete or no longer balances.</p>}{editing===t.id&&<div className="mt-3"><FundingDecision key={t.id} transaction={t} onDone={()=>setEditing(null)}/></div>}</div>)}
      {analysis.pending.length>limit&&<Button onClick={()=>setLimit(v=>v+25)}>Show {Math.min(25,analysis.pending.length-limit)} more</Button>}
      {!analysis.pending.length&&<p role="status" className="text-xs text-pos">No unresolved transfer records in this view.</p>}
      <details className="text-xs"><summary className="cursor-pointer font-semibold text-muted">Confirmed transfers · {analysis.groups.length}</summary><div className="mt-3 space-y-2">{analysis.groups.slice(0,100).map(g=><div key={g.id} className="rounded-lg border border-border-soft p-3"><p className="font-semibold">{[...new Set(g.outgoing.map(t=>accountName(t.accountId)))].join(' + ')} → {[...new Set(g.incoming.map(t=>accountName(t.accountId)))].join(' + ')}</p><p className="mt-1 text-muted">{usd(g.incoming.reduce((s,t)=>s+t.amount,0))} · {g.incoming.length+g.outgoing.length} legs · {g.automatic?'broker reference matched':'confirmed by you'}{g.fee?` · fee ${usd(g.fee)}`:''}</p><div className="mt-2 flex flex-wrap gap-2">{[...g.outgoing,...g.incoming].map(t=><button key={t.id} onClick={()=>onSelect(t)} className="rounded-md bg-surface-2 px-2 py-1 text-muted">{shortDate(t.date)} · {usd(t.amount,{sign:true})}</button>)}<button className="ml-auto text-brand underline" onClick={()=>g.automatic?[...g.outgoing,...g.incoming].forEach(t=>reviewFunding(t.id,'external')):reviewFunding(g.outgoing[0].id,'auto')}>{g.automatic?'Not an internal transfer':'Unmatch group'}</button></div></div>)}</div></details>
    </div>}
  </details>
}

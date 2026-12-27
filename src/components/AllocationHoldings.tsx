import { useMemo, useState } from 'react'
import { Search, ExternalLink } from 'lucide-react'
import { BUCKETS, BUCKET_COLOR, bucketClassification, type Bucket } from '../lib/buckets'
import { BUCKET_GUIDE, HOLDING_REFERENCE, HOLDINGS_GUIDE_URL, holdingReference } from '../lib/holding-reference'
import { useMediaQuery } from '../lib/use-media-query'
import { usd, pct } from '../lib/format'
import type { Account, Position, Transaction } from '../lib/types'
import clsx from 'clsx'
import {useStore} from '../lib/store'
import {ISSUER_INCOME_TERMS,holdingElectionStatus,observedIncomeCadence} from '../lib/holding-reference'
import {AllocationReferenceEvidence} from './AllocationReferenceEvidence'
import {normTicker} from '../lib/plan'
import {validateEvidence,type AllocationEvidence} from '../lib/allocation-evidence'

export function AllocationHoldings({positions,accounts,onSetBucket,cacheScope='sample:all',transactions=[],evidence=[]}:{cacheScope?:string;transactions?:Transaction[];evidence?:AllocationEvidence[];positions:Position[];accounts:Account[];onSetBucket:(accountId:string,symbol:string,bucket:Bucket)=>void}) {
  const {data,setHoldingReferenceElection}=useStore()
  const elections=data.holdingReferenceElections??{}
  const [editing,setEditing]=useState<Position|null>(null)
  const electionKey=(p:Position)=>`${cacheScope.split(':')[0]}:${p.accountId}:${normTicker(p.symbol)}`
  const [referenceNow]=useState(()=>Date.now())
  const [mode,setMode]=useState<'holdings'|'guide'>('holdings')
  const [search,setSearch]=useState(''),[bucket,setBucket]=useState<Bucket|'all'>('all')
  const [reviewOnly,setReviewOnly]=useState(false),[basis,setBasis]=useState<'portfolio'|'bucket'>('portfolio')
  const desktop=useMediaQuery('(min-width: 768px)')
  const rows=useMemo(()=>positions.filter(p=>!p.isOption&&p.shares>0).map(position=>({position,...bucketClassification(position),reference:holdingReference(position.symbol)})),[positions])
  const total=rows.reduce((s,r)=>s+r.position.shares*r.position.lastPrice,0)
  const bucketValues=Object.fromEntries(BUCKETS.map(b=>[b,rows.filter(r=>r.bucket===b).reduce((s,r)=>s+r.position.shares*r.position.lastPrice,0)])) as Record<Bucket,number>
  const needsReview=rows.filter(r=>r.confidence!=='high').length
  const needle=search.trim().toLowerCase()
  const matches=(b:Bucket,text:string)=>(bucket==='all'||bucket===b)&&(!needle||text.toLowerCase().includes(needle))
  const filtered=rows.filter(r=>(!reviewOnly||r.confidence!=='high')&&matches(r.bucket,`${r.position.symbol} ${r.position.name} ${r.reference?.role??r.reason} ${accounts.find(a=>a.id===r.position.accountId)?.name??''}`)).sort((a,b)=>a.position.symbol.localeCompare(b.position.symbol)||a.position.accountId.localeCompare(b.position.accountId))
  const catalog=HOLDING_REFERENCE.filter(r=>matches(r.bucket,`${r.symbol} ${r.name} ${r.role}`))
  const assignment=(r:typeof rows[number])=><div className="flex flex-wrap items-center gap-2"><select aria-label={`Bucket for ${r.position.symbol} in ${r.position.accountId}`} value={r.confidence==='low'?'':r.bucket} onChange={e=>onSetBucket(r.position.accountId,r.position.symbol,e.target.value as Bucket)} className="max-w-full rounded-lg border border-border bg-surface-2 p-2 text-xs">{r.confidence==='low'&&<option value="" disabled>Choose a bucket…</option>}{BUCKETS.map(b=><option key={b}>{b}</option>)}</select>{r.confidence==='medium'&&<button aria-label={`Confirm ${r.bucket} for ${r.position.symbol}`} onClick={()=>onSetBucket(r.position.accountId,r.position.symbol,r.bucket)} className="text-xs font-semibold text-brand">Confirm</button>}</div>
  const context=(r:typeof rows[number])=><><p className="text-xs leading-5 text-muted">{r.reference?.role??BUCKET_GUIDE[r.bucket].role}</p><p className={clsx('mt-1 text-[11px]',r.confidence==='high'?'text-faint':'text-brand')}>{r.method}{r.confidence!=='high'?' · needs confirmation':''}</p>{r.riskFlags.length>0&&<p className="mt-1 text-xs text-brand">{r.riskFlags.join(' · ')}</p>}<details className="mt-1 text-[11px] text-faint"><summary className="cursor-pointer">Why this bucket</summary><p className="mt-1 leading-5">{r.reason}</p>{r.reference&&<a className="mt-1 inline-flex items-center gap-1 text-brand" href={r.reference.source??HOLDINGS_GUIDE_URL} target="_blank" rel="noreferrer">Reference source <ExternalLink size={10}/></a>}</details></>
  const incomeContext=(symbol:string,position?:Position)=>{
    const issuer=ISSUER_INCOME_TERMS[normTicker(symbol)]
    const election=position?elections[electionKey(position)]?.value:undefined
    const payments=position?transactions.filter(t=>t.accountId===position.accountId&&normTicker(t.symbol??'')===normTicker(symbol)&&t.type==='Dividend'&&t.amount>0).map(t=>t.date).filter(date=>date<=new Date(referenceNow).toISOString().slice(0,10)):[]
    const lastPayment=[...payments].sort().at(-1)
    const staleCadence=!!lastPayment&&referenceNow-Date.parse(lastPayment)>90*86400000
    const cadence=observedIncomeCadence([...new Set(payments)].sort().slice(-12))
    let rate:AllocationEvidence|undefined
    try{const record=evidence.find(r=>normTicker(r.symbol)===normTicker(symbol)&&r.metric==='incomeYield');if(record)rate=validateEvidence(record,referenceNow)}catch{/* Invalid evidence stays unavailable. */}
    const issuerTerms=issuer?.dripTerms&&<><p>{issuer.dripTerms}</p><a href={issuer.dripSource} target="_blank" rel="noreferrer" className="text-brand">Plan dated {issuer.termsDate} · checked {issuer.checkedAt}</a></>
    const content=<div className="mt-3 space-y-1 border-t border-border-soft pt-2 text-[11px] leading-5 text-faint">
      <p>Income cadence: {cadence?`${cadence} observed through ${lastPayment}${staleCadence?' · stale observation':''}`:issuer?.cadence??'Unavailable; add documented evidence'}</p>
      {election?.cadence&&<p>User cadence note: {election.cadence} · {election.asOf}</p>}
      {issuer&&<a href={issuer.source} target="_blank" rel="noreferrer" className="block text-brand">Issuer cadence policy · checked {issuer.checkedAt}</a>}
      <p>Distribution rate: {rate?`${(rate.value*100).toFixed(2)}% · ${rate.asOf} · ${referenceNow-Date.parse(rate.asOf)>45*86400000?'stale':rate.provenance==='user'?'user evidence':'provider sourced'}`:'Unavailable; add issuer evidence in Rebalance Insights'}</p>
      <p>{position?holdingElectionStatus(election,referenceNow):'DRIP election: account-specific; unavailable in guide'}</p>
      {election?.terms&&<p>User terms: {election.terms}</p>}{election&&<p className="break-words">Evidence: {election.source}</p>}
      {issuerTerms&&(position?<div><p className="text-brand">Issuer DRIP terms (not your election)</p>{issuerTerms}</div>:<details><summary className="cursor-pointer text-brand">Issuer DRIP terms (not your election)</summary>{issuerTerms}</details>)}
      {position&&<button onClick={()=>setEditing(position)} className="font-semibold text-brand">Record / update account evidence</button>}
    </div>
    return position?<details className="mt-1 text-[11px] leading-5 text-faint"><summary className="cursor-pointer text-brand">Income & account evidence</summary>{content}</details>:content
  }
  const value=(r:typeof rows[number])=>r.position.shares*r.position.lastPrice
  const weight=(r:typeof rows[number])=>{const denominator=basis==='portfolio'?total:bucketValues[r.bucket];return denominator>0?value(r)/denominator*100:0}
  return <div className="card min-w-0 p-4">
    {editing&&<AllocationReferenceEvidence key={electionKey(editing)} accountId={editing.accountId} symbol={editing.symbol} previous={elections[electionKey(editing)]?.value} onClose={()=>setEditing(null)} onSave={record=>setHoldingReferenceElection(cacheScope.split(':')[0],record)}/>}
    <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">Holdings reference</h2><p className="mt-1 text-xs text-muted">Review bucket assignments, account elections and issuer sources.</p></div><span className={clsx('rounded-md px-2 py-1 text-xs',needsReview?'bg-brand/10 text-brand':'bg-pos/10 text-pos')}>{needsReview?`${needsReview} to confirm`:'All assignments recognized'}</span></div>
    <div className="mt-3 flex flex-wrap gap-2">{([['holdings','My holdings'],['guide','Bucket guide']] as const).map(([key,label])=><button key={key} aria-pressed={mode===key} onClick={()=>setMode(key)} className={clsx('rounded-lg border px-3 py-2 text-xs',mode===key?'border-brand/40 bg-brand/10 text-brand':'border-border text-muted')}>{label}</button>)}<a href={HOLDINGS_GUIDE_URL} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-muted">Open example guide <ExternalLink size={12}/></a></div>
    <div className="my-3 flex flex-wrap items-center gap-2"><label className="relative min-w-40 flex-1"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint"/><input aria-label="Search allocation holdings" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Ticker, name or role…" className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-3 text-sm"/></label><select aria-label="Filter allocation bucket" value={bucket} onChange={e=>setBucket(e.target.value as Bucket|'all')} className="rounded-lg border border-border bg-surface-2 p-2 text-xs"><option value="all">All buckets</option>{BUCKETS.map(b=><option key={b}>{b}</option>)}</select>
    {mode==='holdings'&&<><select aria-label="Holding percentage basis" value={basis} onChange={e=>setBasis(e.target.value as typeof basis)} className="rounded-lg border border-border bg-surface-2 p-2 text-xs"><option value="portfolio">% Portfolio</option><option value="bucket">% Bucket</option></select><label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={reviewOnly} onChange={e=>setReviewOnly(e.target.checked)} className="accent-brand"/>Needs confirmation</label></>}</div>
    {mode==='guide'?<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{catalog.map(r=><div key={r.symbol} className="min-w-0 rounded-lg border border-border-soft p-3"><div className="flex gap-2"><strong>{r.symbol}</strong><span className="ml-auto text-xs" style={{color:BUCKET_COLOR[r.bucket]}}>{r.bucket}</span></div><p className="mt-1 text-xs text-muted">{r.name}</p><p className="mt-2 text-xs leading-5 text-faint">{r.role}</p>{!!r.riskFlags?.length&&<p className="mt-1 text-xs text-brand">{r.riskFlags.join(' · ')}</p>}{incomeContext(r.symbol)}</div>)}</div>{!catalog.length&&<p className="py-8 text-center text-sm text-muted">No reference holdings match.</p>}<p className="mt-4 text-xs leading-5 text-faint">Strategy categories from your example, with selected issuer checks. This is a classification guide, not a list of recommended purchases. Live prices, income estimates, DRIP elections and Schwab margin requirements come from their own sources.</p></>:<>
    {desktop?<div className="max-h-[600px] overflow-auto"><table className="w-full min-w-[740px] text-sm"><thead className="sticky top-0 bg-surface text-left text-xs text-muted"><tr><th className="py-3 pr-3">Holding / account</th><th className="px-3 py-3 text-right">Value / {basis==='portfolio'?'portfolio':'bucket'} %</th><th className="px-3 py-3">Bucket</th><th className="py-3 pl-3">Role & assignment</th></tr></thead><tbody>{filtered.map(r=><tr key={r.position.id} className="border-t border-border-soft"><td className="py-3 pr-3"><strong>{r.position.symbol}</strong><p className="mt-1 max-w-56 text-xs text-muted">{r.position.name}</p><p className="text-[11px] text-faint">{accounts.find(a=>a.id===r.position.accountId)?.name??r.position.accountId}</p></td><td className="num whitespace-nowrap px-3 py-3 text-right">{usd(value(r),{cents:false})}<p className="text-xs text-muted">{pct(weight(r))}</p></td><td className="px-3 py-3">{assignment(r)}</td><td className="py-3 pl-3">{context(r)}{incomeContext(r.position.symbol,r.position)}</td></tr>)}</tbody></table></div>:<div className="space-y-3">{filtered.map(r=><section key={r.position.id} className="min-w-0 rounded-lg border border-border-soft p-3"><div className="flex gap-3"><div className="min-w-0 flex-1"><strong>{r.position.symbol}</strong><p className="text-xs text-muted">{r.position.name}</p><p className="text-[11px] text-faint">{accounts.find(a=>a.id===r.position.accountId)?.name??r.position.accountId}</p></div><div className="num shrink-0 text-right text-sm">{usd(value(r),{cents:false})}<p className="text-xs text-muted">{pct(weight(r))}</p></div></div><div className="my-2">{assignment(r)}</div>{context(r)}{incomeContext(r.position.symbol,r.position)}</section>)}</div>}
    {!filtered.length&&<p className="py-8 text-center text-sm text-muted">No holdings match these filters.</p>}<p className="mt-4 text-xs leading-5 text-faint">Saved choices take priority and survive sync. A bucket describes a portfolio role; it does not certify safety, returns or broker margin treatment. Cash, short positions and options are outside these allocation weights.</p></>}
  </div>
}

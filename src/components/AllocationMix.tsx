import { Lock, Unlock } from 'lucide-react'
import { BUCKETS, BUCKET_COLOR, type Bucket, type BucketStat } from '../lib/buckets'
import { BUCKET_GUIDE } from '../lib/holding-reference'
import { usd, pct } from '../lib/format'
import clsx from 'clsx'

export function AllocationMix({buckets,target,locked,onChange,onLock,onInspect}:{
  buckets:Record<Bucket,BucketStat>;target:Record<string,number>;locked:Set<Bucket>
  onChange:(bucket:Bucket,value:number)=>void;onLock:(bucket:Bucket)=>void;onInspect:()=>void
}) {
  const targetTotal=BUCKETS.reduce((sum,b)=>sum+(target[b]??0),0)
  const mix=(label:string,weights:Record<Bucket,number>)=><div className="min-w-0 rounded-xl border border-border-soft bg-surface-2/30 p-4">
    <div className="mb-3 flex items-center justify-between text-xs text-muted"><span>{label}</span>{label==='Target mix'&&<span>{targetTotal.toFixed(1)}% assigned</span>}</div>
    <div className="flex h-5 overflow-hidden rounded-md bg-surface-2" role="img" aria-label={`${label}: ${BUCKETS.map(b=>`${b} ${pct(weights[b])}`).join(', ')}`}>
      {BUCKETS.map(b=><span key={b} style={{width:`${Math.max(0,weights[b])}%`,background:BUCKET_COLOR[b]}}/>)}
    </div>
    <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">{BUCKETS.map(b=><span key={b} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{background:BUCKET_COLOR[b]}}/><span className="text-muted">{b}</span><strong className="num ml-auto">{pct(weights[b])}</strong></span>)}</div>
  </div>
  return <>
    <div className="mb-5 grid gap-3 md:grid-cols-2">
      {mix('Current mix',Object.fromEntries(BUCKETS.map(b=>[b,buckets[b].weight*100])) as Record<Bucket,number>)}
      {mix('Target mix',Object.fromEntries(BUCKETS.map(b=>[b,target[b]??0])) as Record<Bucket,number>)}
    </div>
    <div className="grid gap-3 lg:grid-cols-2">{BUCKETS.map(b=>{
      const stat=buckets[b],drift=(target[b]??0)-stat.weight*100
      return <section key={b} className="min-w-0 rounded-xl border border-border-soft bg-surface-2/30 p-4">
        <div className="flex items-start gap-2"><span className="mt-1 h-3 w-3 shrink-0 rounded-sm" style={{background:BUCKET_COLOR[b]}}/><div className="min-w-0"><h4 className="font-semibold">{b}</h4><p className="text-xs text-muted">{BUCKET_GUIDE[b].role}</p></div><span className={clsx('ml-auto shrink-0 rounded-md px-2 py-1 text-xs',Math.abs(drift)<.5?'bg-white/[.04] text-faint':drift>0?'bg-pos/10 text-pos':'bg-neg/10 text-neg')}>{Math.abs(drift)<.5?'On target':`${drift>0?'Add':'Reduce'} ${Math.abs(drift).toFixed(1)} pp`}</span></div>
        <p className="mt-3 min-h-10 text-xs leading-5 text-faint">{BUCKET_GUIDE[b].description}</p>
        <div className="my-3 flex flex-wrap items-center justify-between gap-2 text-xs"><span className="text-muted">{usd(stat.value,{cents:false})} · {stat.count} holdings</span><span>Now <strong className="num">{pct(stat.weight*100)}</strong></span></div>
        <div className="flex min-w-0 items-center gap-3">
          <button aria-label={`${locked.has(b)?'Unlock':'Lock'} ${b} target`} aria-pressed={locked.has(b)} onClick={()=>onLock(b)} className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-lg border',locked.has(b)?'border-brand/40 text-brand':'border-border text-faint')}>{locked.has(b)?<Lock size={14}/>:<Unlock size={14}/>}</button>
          <input aria-label={`${b} target slider`} type="range" min={0} max={100} step={.1} value={target[b]??0} onChange={e=>onChange(b,Number(e.target.value))} disabled={locked.has(b)} className="min-w-0 flex-1" style={{accentColor:BUCKET_COLOR[b]}}/>
          <label className="flex shrink-0 items-center rounded-lg border border-border bg-surface px-2 text-xs"><input aria-label={`${b} target percent`} type="number" min={0} max={100} step={.1} value={target[b]??0} onChange={e=>{const value=Number(e.target.value);if(Number.isFinite(value))onChange(b,value)}} disabled={locked.has(b)} className="num w-14 bg-transparent py-2 text-right text-sm outline-none"/><span className="ml-1 text-faint">%</span></label>
        </div>
      </section>
    })}</div>
    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-faint"><span>Targets describe your desired mix. Use the buy plan to see what the next contribution can change.</span><button onClick={onInspect} className="ml-auto font-semibold text-brand">Review holding assignments →</button></div>
  </>
}

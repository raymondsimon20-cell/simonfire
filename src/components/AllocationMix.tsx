import type { ReactNode } from 'react'
import { Lock, Unlock } from 'lucide-react'
import { BUCKETS, BUCKET_COLOR, type Bucket, type BucketStat } from '../lib/buckets'
import { BUCKET_GUIDE } from '../lib/holding-reference'
import { usd, pct } from '../lib/format'
import clsx from 'clsx'

export function AllocationMix({ buckets, target, locked, onChange, onLock, onInspect, controls }: {
  buckets: Record<Bucket, BucketStat>; target: Record<string, number>; locked: Set<Bucket>
  onChange: (bucket: Bucket, value: number) => void; onLock: (bucket: Bucket) => void; onInspect: () => void
  controls?: ReactNode
}) {
  const targetTotal = BUCKETS.reduce((sum, b) => sum + (target[b] ?? 0), 0)
  const total = BUCKETS.reduce((sum, b) => sum + buckets[b].value, 0)
  const mix = (label: string, weights: Record<Bucket, number>, isTarget = false) => {
    // Normalize only the drawing when targets exceed 100%; labels retain the entered values.
    const denominator = Math.max(100, BUCKETS.reduce((sum, b) => sum + Math.max(0, weights[b]), 0))
    return <section className="card min-w-0 p-4">
      <h2 className="text-sm font-semibold">{label}</h2>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-4 sm:flex-nowrap">
        <div className="relative h-36 w-36 shrink-0">
          <svg viewBox="0 0 180 180" role="img" aria-label={`${label}: ${BUCKETS.map(b => `${b} ${pct(weights[b])}`).join(', ')}`} className="h-full w-full -rotate-90">
            <circle cx="90" cy="90" r="72" fill="none" stroke="currentColor" strokeWidth="20" className="text-surface-2" />
            {BUCKETS.map((b, index) => {
              const weight = Math.max(0, weights[b]) / denominator * 100
              const offset = BUCKETS.slice(0, index).reduce((sum, bucket) => sum + Math.max(0, weights[bucket]) / denominator * 100, 0)
              return <circle key={b} cx="90" cy="90" r="72" pathLength="100" fill="none" stroke={BUCKET_COLOR[b]} strokeWidth="20" strokeDasharray={`${weight} ${100 - weight}`} strokeDashoffset={-offset} />
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <strong className="num text-lg">{isTarget ? `${targetTotal.toFixed(1)}%` : usd(total, { cents: false })}</strong>
            <span className="mt-1 text-[11px] text-faint">{isTarget ? 'assigned' : 'holdings value'}</span>
          </div>
        </div>
        <dl className="min-w-36 flex-1 space-y-3 text-xs">{BUCKETS.map(b => <div key={b} className="flex items-center gap-2">
          <dt className="flex items-center gap-2 text-muted"><span className="h-2 w-2 rounded-sm" style={{ background: BUCKET_COLOR[b] }} />{b}</dt>
          <dd className="num ml-auto font-medium">{pct(weights[b])}</dd>
        </div>)}</dl>
      </div>
    </section>
  }
  return <div className="space-y-4">
    <div className="grid gap-4 md:grid-cols-2">
      {mix('Current allocation', Object.fromEntries(BUCKETS.map(b => [b, buckets[b].weight * 100])) as Record<Bucket, number>)}
      {mix('Target allocation', Object.fromEntries(BUCKETS.map(b => [b, target[b] ?? 0])) as Record<Bucket, number>, true)}
    </div>
    <section className="card min-w-0 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="mr-auto text-sm font-semibold">Bucket allocation</h2>{controls}</div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[580px] text-sm">
          <thead className="text-xs text-muted"><tr className="border-b border-border-soft text-right"><th scope="col" className="py-2 text-left font-medium">Bucket</th><th scope="col" className="px-3 py-2 font-medium">Now %</th><th scope="col" className="px-3 py-2 font-medium">Target %</th><th scope="col" className="py-2 font-medium">Change</th></tr></thead>
          <tbody>{BUCKETS.map(b => {
            const stat = buckets[b], drift = (target[b] ?? 0) - stat.weight * 100
            return <tr key={b} className="border-b border-border-soft last:border-0">
              <th scope="row" className="w-1/2 py-3 pr-4 text-left font-normal">
                <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-sm" style={{ background: BUCKET_COLOR[b] }} /><strong className="font-medium">{b}</strong><span className="ml-auto text-[11px] text-faint">{stat.count} holdings · {usd(stat.value, { cents: false })}</span></div>
                <input aria-label={`${b} target slider`} type="range" min={0} max={100} step={.1} value={target[b] ?? 0} onChange={e => onChange(b, Number(e.target.value))} disabled={locked.has(b)} className="mt-2 block h-2 w-full" style={{ accentColor: BUCKET_COLOR[b] }} />
              </th>
              <td className="num whitespace-nowrap px-3 text-right text-muted">{pct(stat.weight * 100)}</td>
              <td className="px-3"><div className="flex items-center justify-end gap-2">
                <label className="flex items-center rounded-lg border border-border bg-surface-2 px-2 text-xs"><input aria-label={`${b} target percent`} type="number" min={0} max={100} step={.1} value={target[b] ?? 0} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value)) onChange(b, value) }} disabled={locked.has(b)} className="num w-14 bg-transparent py-2 text-right text-sm outline-none" /><span className="ml-1 text-faint">%</span></label>
                <button aria-label={`${locked.has(b) ? 'Unlock' : 'Lock'} ${b} target`} aria-pressed={locked.has(b)} onClick={() => onLock(b)} className={clsx('grid h-8 w-8 shrink-0 place-items-center rounded-lg border', locked.has(b) ? 'border-brand/40 text-brand' : 'border-border text-faint')}>{locked.has(b) ? <Lock size={14} /> : <Unlock size={14} />}</button>
              </div></td>
              <td className={clsx('num whitespace-nowrap text-right text-xs', Math.abs(drift) < .5 ? 'text-faint' : drift > 0 ? 'text-pos' : 'text-neg')}>{Math.abs(drift) < .5 ? 'On target' : `${drift > 0 ? '+' : '−'}${Math.abs(drift).toFixed(1)} pp`}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs"><details className="min-w-0 flex-1 text-faint"><summary className="cursor-pointer">Bucket roles & target guidance</summary><div className="mt-2 space-y-2 leading-5">{BUCKETS.map(b => <p key={b}><strong style={{ color: BUCKET_COLOR[b] }}>{b}: </strong>{BUCKET_GUIDE[b].role}. {BUCKET_GUIDE[b].description}</p>)}<p>Targets describe your desired mix. The calculator shows what your next contribution can change.</p></div></details><button onClick={onInspect} className="font-medium text-brand">Review holding assignments →</button></div>
    </section>
  </div>
}

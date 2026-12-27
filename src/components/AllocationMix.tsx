import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, Lock, Unlock } from 'lucide-react'
import { BUCKETS, BUCKET_COLOR, type Bucket, type BucketStat } from '../lib/buckets'
import { resolveAllocationHoldingWeights, type AllocationHolding } from '../lib/allocation-engine'
import { BUCKET_GUIDE } from '../lib/holding-reference'
import { normTicker } from '../lib/plan'
import { usd, pct } from '../lib/format'
import clsx from 'clsx'

// Keep unfinished numbers local; the parent is authoritative after blur,
// including when it rejects a target that would overfill the bucket.
function TargetInput({ value, placeholder, label, disabled, clearable = false, onCommit }: {
  value: number | undefined; placeholder?: string; label: string; disabled?: boolean; clearable?: boolean
  onCommit: (value: number | undefined) => string | void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const errorId = useId()
  const invalidNumber = `Enter 0–100${clearable ? ', or clear for Auto.' : '.'}`
  return <div className="min-w-0">
    <label className={clsx('flex items-center rounded-lg border bg-surface-2 px-2 text-xs focus-within:ring-2 focus-within:ring-brand/60', error ? 'border-neg' : 'border-border', disabled && 'opacity-50')}>
      <input aria-label={label} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} type="number" inputMode="decimal" min={0} max={100} step="any"
        value={draft ?? (value == null ? '' : Number(value.toFixed(6)))} placeholder={placeholder} disabled={disabled}
        onChange={e => { setDraft(e.target.value); setError(null) }}
        onBlur={e => {
          if (draft == null) return
          if (e.currentTarget.validity.badInput) { setError(invalidNumber); return }
          const text = e.target.value.trim(), next = text === '' ? undefined : Number(text)
          if ((next == null && !clearable) || (next != null && (!Number.isFinite(next) || next < 0 || next > 100))) { setError(invalidNumber); return }
          setDraft(null)
          const message = next !== value ? onCommit(next) : undefined
          setError(typeof message === 'string' && message ? message : null)
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
          if (e.key === 'Escape') { e.preventDefault(); setDraft(null); setError(null) }
        }}
        className="num w-16 min-w-0 bg-transparent py-2 text-right text-sm outline-none disabled:cursor-not-allowed" />
      <span className="ml-1 text-faint">%</span>
    </label>
    {error && <p id={errorId} role="alert" className="mt-1 max-w-40 text-[11px] text-neg">{error}</p>}
  </div>
}

export function AllocationMix({ buckets, target, locked, onChange, onLock, onInspect, controls, holdings, holdingTargets, onHoldingTarget }: {
  buckets: Record<Bucket, BucketStat>; target: Record<string, number>; locked: Set<Bucket>
  onChange: (bucket: Bucket, value: number) => void; onLock: (bucket: Bucket) => void; onInspect: () => void
  controls?: ReactNode
  holdings?: Record<Bucket, AllocationHolding[]>
  holdingTargets?: Partial<Record<Bucket, Record<string, number>>>
  onHoldingTarget?: (bucket: Bucket, symbol: string, value: number | undefined) => string | void
}) {
  const [basis, setBasis] = useState<'bucket' | 'portfolio'>('bucket')
  const [expanded, setExpanded] = useState<Set<Bucket>>(new Set())
  const id = useId()
  const targetTotal = BUCKETS.reduce((sum, b) => sum + (target[b] ?? 0), 0)
  const complete = Math.abs(targetTotal - 100) < .05
  const total = BUCKETS.reduce((sum, b) => sum + buckets[b].value, 0)
  const mix = (label: string, weights: Record<Bucket, number>, isTarget = false) => {
    // Normalize only the drawing above 100%; keep the entered labels.
    const denominator = Math.max(100, BUCKETS.reduce((sum, b) => sum + Math.max(0, weights[b]), 0))
    return <section className="card flex min-w-0 flex-col p-4">
      <h2 className="text-sm font-semibold">{label}</h2>
      <p className="mt-1 text-xs text-faint">{isTarget ? 'Your desired portfolio mix' : `${usd(total, { cents: false })} in holdings`}</p>
      <div className="relative mx-auto my-5 h-48 w-48 shrink-0">
        <svg viewBox="0 0 180 180" role="img" aria-label={`${label}: ${BUCKETS.map(b => `${b} ${pct(weights[b])}`).join(', ')}`} className="h-full w-full -rotate-90">
          <circle cx="90" cy="90" r="72" fill="none" stroke="currentColor" strokeWidth="20" className="text-surface-2" />
          {BUCKETS.map((b, index) => {
            const weight = Math.max(0, weights[b]) / denominator * 100
            const offset = BUCKETS.slice(0, index).reduce((sum, bucket) => sum + Math.max(0, weights[bucket]) / denominator * 100, 0)
            return <circle key={b} cx="90" cy="90" r="72" pathLength="100" fill="none" stroke={BUCKET_COLOR[b]} strokeWidth="20" strokeDasharray={`${weight} ${100 - weight}`} strokeDashoffset={-offset} />
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <strong className="num text-2xl">{isTarget ? complete ? '100%' : `${targetTotal.toFixed(1)}%` : BUCKETS.length}</strong>
          <span className={clsx('mt-1 text-xs', isTarget && complete ? 'text-pos' : 'text-faint')}>{isTarget ? complete ? 'complete' : 'assigned' : 'buckets'}</span>
        </div>
      </div>
      <dl className="mx-auto grid w-full max-w-sm grid-cols-2 gap-x-5 gap-y-3 text-xs">{BUCKETS.map(b => <div key={b} className="flex min-w-0 flex-wrap items-center gap-1.5">
        <dt className="flex items-center gap-1.5 text-muted"><span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: BUCKET_COLOR[b] }} />{b}</dt>
        <dd className="num ml-auto font-medium">{pct(weights[b], { digits: 1 })}</dd>
      </div>)}</dl>
    </section>
  }
  return <div className="min-w-0 space-y-4">
    <div className="grid min-w-0 gap-4 md:grid-cols-2">
      {mix('Current allocation', Object.fromEntries(BUCKETS.map(b => [b, buckets[b].weight * 100])) as Record<Bucket, number>)}
      {mix('Target allocation', Object.fromEntries(BUCKETS.map(b => [b, target[b] ?? 0])) as Record<Bucket, number>, true)}
    </div>
    <section className="card min-w-0 p-4">
      <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2"><h2 className="mr-auto text-sm font-semibold">Bucket allocation</h2>{controls}</div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs">
        <p className="text-faint">Expand a bucket to review holding targets.</p>
        <div role="group" aria-label="Holding percentage basis" className="inline-flex rounded-lg border border-border bg-surface-2 p-0.5">
          {(['bucket', 'portfolio'] as const).map(mode => <button key={mode} type="button" aria-pressed={basis === mode} onClick={() => setBasis(mode)} className={clsx('rounded-md px-2.5 py-1.5 focus-visible:outline-2 focus-visible:outline-brand', basis === mode ? 'bg-brand/15 text-brand' : 'text-muted')}>% {mode === 'bucket' ? 'Bucket' : 'Portfolio'}</button>)}
        </div>
      </div>
      <div className="min-w-0 space-y-2">{BUCKETS.map((b, index) => {
        const stat = buckets[b], bucketTarget = target[b] ?? 0, drift = bucketTarget - stat.weight * 100
        const open = expanded.has(b), panelId = `${id}-bucket-${index}`, buttonId = `${panelId}-toggle`
        const rows = holdings?.[b] ?? []
        const explicit = new Map(Object.entries(holdingTargets?.[b] ?? {}).map(([symbol, value]) => [normTicker(symbol), value]))
        // Use the calculator's resolver: unknown keys reserve weight and 0 is explicit.
        const resolved = resolveAllocationHoldingWeights(rows.map(row => row.symbol), holdingTargets?.[b])
        const scale = basis === 'bucket' ? 1 : bucketTarget / 100
        return <section key={b} className="min-w-0 rounded-xl border border-border-soft">
          <div className="grid min-w-0 gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <button id={buttonId} type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(b)) next.delete(b); else next.add(b); return next })} className="flex min-w-0 items-center gap-2 rounded-md text-left focus-visible:outline-2 focus-visible:outline-brand">
              <ChevronDown size={16} aria-hidden="true" className={clsx('shrink-0 text-faint transition-transform', !open && '-rotate-90')} />
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: BUCKET_COLOR[b] }} />
              <span className="min-w-0"><strong className="text-sm font-semibold">{b}</strong><span className="mt-0.5 block text-[11px] text-faint">{usd(stat.value, { cents: false })} · {stat.count} holdings</span></span>
            </button>
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 text-xs">
              <span className="num text-muted"><span className="mr-1 text-[11px] text-faint">Now</span>{pct(stat.weight * 100, { digits: 1 })}</span>
              <span aria-hidden="true" className="text-faint">→</span>
              <span className="text-[11px] text-faint">Target</span>
              <TargetInput label={`${b} target percent`} value={bucketTarget} disabled={locked.has(b)} onCommit={value => { if (value != null) onChange(b, value) }} />
              <button type="button" aria-label={`${locked.has(b) ? 'Unlock' : 'Lock'} ${b} target`} aria-pressed={locked.has(b)} onClick={() => onLock(b)} className={clsx('grid h-8 w-8 shrink-0 place-items-center rounded-lg border focus-visible:outline-2 focus-visible:outline-brand', locked.has(b) ? 'border-brand/40 text-brand' : 'border-border text-faint')}>{locked.has(b) ? <Lock size={14} /> : <Unlock size={14} />}</button>
            </div>
            <div className="flex min-w-0 items-center gap-3 sm:col-span-2">
              <input aria-label={`${b} target slider`} type="range" min={0} max={100} step={.1} value={bucketTarget} onChange={e => onChange(b, Number(e.target.value))} disabled={locked.has(b)} className="block h-2 min-w-0 flex-1" style={{ accentColor: BUCKET_COLOR[b] }} />
              <span className={clsx('num shrink-0 text-xs', Math.abs(drift) < .5 ? 'text-faint' : drift > 0 ? 'text-pos' : 'text-neg')}>{Math.abs(drift) < .5 ? 'On target' : `${drift > 0 ? '+' : '−'}${Math.abs(drift).toFixed(1)} pp`}</span>
            </div>
          </div>
          <div id={panelId} role="region" aria-labelledby={buttonId} hidden={!open} className="min-w-0 border-t border-border-soft p-3">
            {rows.length ? <>
              <p className="mb-3 text-[11px] leading-5 text-faint">{basis === 'bucket' ? 'Targets are percentages of this bucket.' : 'Targets are percentages of the portfolio, converted using the bucket target.'} Blank targets use Auto: the remaining bucket weight is shared equally. Enter 0 to exclude a holding from the target mix.</p>
              {basis === 'portfolio' && bucketTarget <= 0 && <p className="mb-2 text-xs text-muted">Set a positive bucket target or switch to % Bucket to edit holding targets.</p>}
              <div className="max-w-full overflow-x-auto" role="region" aria-label={`${b} holding targets`} tabIndex={0}>
                <table className="w-full min-w-[580px] text-right text-xs">
                  <thead className="text-faint"><tr className="border-b border-border-soft">{['Holding', 'Value', 'Yield', basis === 'bucket' ? '% Bucket' : '% Portfolio', 'Target', 'Diff'].map((label, i) => <th key={label} scope="col" className={clsx('px-2 py-2 font-medium', i === 0 && 'text-left')}>{label}</th>)}</tr></thead>
                  <tbody>{rows.map((row, rowIndex) => {
                    const symbol = normTicker(row.symbol), stored = explicit.get(symbol), effective = (resolved[symbol] ?? 0) * scale
                    const denominator = basis === 'bucket' ? stat.value : total
                    const now = denominator > 0 && Number.isFinite(row.value) ? row.value / denominator * 100 : null
                    const diff = now == null ? null : effective - now
                    const income = row.factorScore?.factors.income
                    const validIncome = income && income.status !== 'stale' && income.status !== 'unavailable' && Number.isFinite(income.score) && Number.isFinite(income.value)
                    const runRate = row.value > 0 && Number.isFinite(row.annualIncome) ? row.annualIncome / row.value * 100 : null
                    const incomeTitle = income ? `${income.status} · ${income.detail}${income.asOf ? ` · ${income.asOf}` : ''}${income.source ? ` · ${income.source}` : ''}` : 'Estimated income run rate from annual income / current value; not issuer yield evidence.'
                    return <tr key={`${symbol}-${rowIndex}`} className="border-b border-border-soft last:border-0">
                      <th scope="row" className="max-w-44 px-2 py-3 text-left font-normal"><strong className="font-semibold">{row.symbol}</strong><span className="mt-1 block truncate text-[11px] text-faint" title={row.name}>{row.name}</span></th>
                      <td className="num whitespace-nowrap px-2">{Number.isFinite(row.value) ? usd(row.value, { cents: false }) : '—'}</td>
                      <td className="num whitespace-nowrap px-2" title={incomeTitle}>{validIncome ? pct(income.value! * 100) : income?.status === 'stale' || runRate == null ? '—' : <>{pct(runRate)} <span className="text-[10px] text-faint">est.</span></>}</td>
                      <td className="num px-2 text-muted">{now == null ? '—' : pct(now)}</td>
                      <td className="px-2 py-2"><div className="ml-auto w-fit"><TargetInput key={`${basis}-${bucketTarget}`} label={`${b} ${row.symbol} target percent of ${basis}`} value={stored == null ? undefined : stored * scale} placeholder={effective.toFixed(1)} clearable disabled={!onHoldingTarget || (basis === 'portfolio' && bucketTarget <= 0)} onCommit={value => onHoldingTarget?.(b, symbol, value == null ? undefined : value / scale)} /><span className="mt-1 block text-[10px] text-faint">{stored == null ? 'Auto' : 'Custom'}</span></div></td>
                      <td className={clsx('num whitespace-nowrap px-2', diff == null || Math.abs(diff) < .05 ? 'text-faint' : diff > 0 ? 'text-pos' : 'text-neg')}>{diff == null ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)} pp`}</td>
                    </tr>
                  })}</tbody>
                </table>
              </div>
            </> : <p className="py-3 text-xs text-faint">{holdings ? 'No holdings in this bucket.' : 'Holding details are not available for this view.'}</p>}
          </div>
        </section>
      })}</div>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs"><details className="min-w-0 flex-1 text-faint"><summary className="cursor-pointer">Bucket roles & target guidance</summary><div className="mt-2 space-y-2 leading-5">{BUCKETS.map(b => <p key={b}><strong style={{ color: BUCKET_COLOR[b] }}>{b}: </strong>{BUCKET_GUIDE[b].role}. {BUCKET_GUIDE[b].description}</p>)}<p>Targets describe your desired mix. The calculator shows what your next contribution can change.</p></div></details><button type="button" onClick={onInspect} className="font-medium text-brand">Review holding assignments →</button></div>
    </section>
  </div>
}

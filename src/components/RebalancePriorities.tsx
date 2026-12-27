import { Fragment, type ReactNode, useId, useState } from 'react'
import { Activity, ChevronDown, Search } from 'lucide-react'
import { BUCKETS, BUCKET_COLOR, type Bucket } from '../lib/buckets'
import { allocationPriorityReason, compareAllocationPriority, hasPriorityTrend, type AllocationHolding, type AllocationOrder, type AllocationSizing } from '../lib/allocation-engine'
import { SIGNAL_STYLE, type HoldingInsight, type Signal } from '../lib/insights'
import { normTicker } from '../lib/plan'
import { usd, pct } from '../lib/format'
import clsx from 'clsx'
import { FACTORS, FACTOR_LABELS, normalizeFactorWeights, type FactorResult, type FactorWeights } from '../lib/allocation-evidence'

type Column = 'ticker' | 'bucket' | 'score' | 'signal' | 'sma' | 'return12m' | 'return24m' | 'income' | 'nav' | 'maintenance'
type Sort = Column | 'priority' | 'review'
const COLUMNS: { key: Column; label: string }[] = [
  { key: 'ticker', label: 'Ticker' }, { key: 'bucket', label: 'Bucket' }, { key: 'score', label: 'Score' },
  { key: 'signal', label: 'Signal' }, { key: 'sma', label: 'vs SMA' }, { key: 'return12m', label: '12mo' },
  { key: 'return24m', label: '24mo' }, { key: 'income', label: 'Yield' }, { key: 'nav', label: 'NAV discount' },
  { key: 'maintenance', label: 'Maintenance' },
]
const SIGNAL_RANK: Record<Signal, number> = { weak: 0, caution: 1, neutral: 2, healthy: 3, strong: 4 }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const factorValue = (factor: FactorResult | undefined) => factor && factor.status !== 'stale' && factor.status !== 'unavailable' && finite(factor.score) && finite(factor.value) ? factor.value : null
const factorDetail = (factor: FactorResult | undefined) => factor
  ? `${factor.status} · ${factor.detail}${factor.asOf ? ` · as of ${factor.asOf}` : ''}${factor.source ? ` · ${factor.source}` : ''}`
  : 'Unavailable · no valid dated evidence supplied.'

function EvidenceValue({ text, detail }: { text: string; detail: string }) {
  return <span tabIndex={0} title={detail} aria-label={`${text}. ${detail}`} className="num cursor-help rounded-sm decoration-dotted underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-brand">{text}</span>
}

export function RebalancePriorities({ holdings, orders, insights, sizing, applyScores, onApplyScores, weights, onWeight, average, onAverage, returnWindow, onReturnWindow, advancedControls }: {
  holdings: Record<Bucket, AllocationHolding[]>; orders: AllocationOrder[]; insights: HoldingInsight[]; sizing: AllocationSizing
  applyScores: boolean; onApplyScores: (value: boolean) => void; weights: Partial<Record<Bucket, FactorWeights>>; onWeight: (bucket: Bucket, value: FactorWeights) => void
  average: 50 | 100 | 200; onAverage: (n: 50 | 100 | 200) => void; returnWindow: 'return12m' | 'return24m'; onReturnWindow: (v: 'return12m' | 'return24m') => void
  advancedControls?: ReactNode
}) {
  const [search, setSearch] = useState(''), [bucket, setBucket] = useState<Bucket | 'all'>('all')
  const [sort, setSort] = useState<Sort>('priority'), [direction, setDirection] = useState<'asc' | 'desc'>('desc')
  const [showAll, setShowAll] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const id = useId()
  const eligible = (row: AllocationHolding) => hasPriorityTrend(row) && row.allocationAllowed !== false && row.price > 0 && Number.isFinite(row.price) && (row.priorityGap ?? 0) > 0
  const rows = BUCKETS.flatMap(b => holdings[b].map((row, index) => {
    const insight = insights.find(item => normTicker(item.symbol) === normTicker(row.symbol))
    const order = orders.find(item => item.bucket === b && normTicker(item.symbol) === normTicker(row.symbol))
    const sma = row.factorScore?.factors.sma
    const smaValue = factorValue(sma)
    const legacyVs = insight?.fresh ? average === 50 ? insight.vs50 : average === 100 ? insight.vs100 : insight.vs200 : null
    // The factor carries the exact selected SMA; do not revive stale factor data
    // from a separate insight. Legacy callers may supply fresh insights only.
    const vs = sma ? smaValue == null ? null : -smaValue : finite(legacyVs) ? legacyVs : null
    const signal = row.trendSignal && finite(row.trendScore) && row.trendConfidence !== 'low' && insight?.fresh !== false ? row.trendSignal : null
    return {
      ...row, bucket: b, key: `${b}|${normTicker(row.symbol)}|${index}`, insight, order, signal, vs,
      score: finite(row.priorityScore) && row.priorityScore >= 0 && row.priorityScore <= 100 ? row.priorityScore : null,
      smaDetail: sma ? factorDetail(sma) : insight ? `${insight.fresh ? 'Calculated from fresh history' : 'Stale history'} · ${insight.note}` : 'Unavailable · fresh selected SMA and price required.',
      metrics: {
        return12m: row.totalReturns?.return12m ?? (returnWindow === 'return12m' ? row.factorScore?.factors.totalReturn : undefined),
        return24m: row.totalReturns?.return24m ?? (returnWindow === 'return24m' ? row.factorScore?.factors.totalReturn : undefined),
        income: row.factorScore?.factors.income, nav: row.factorScore?.factors.nav, maintenance: row.factorScore?.factors.maintenance,
      },
    }
  }))
  type Row = typeof rows[number]
  const sortValue = (row: Row): number | string | null => {
    if (sort === 'ticker') return row.symbol
    if (sort === 'bucket') return row.bucket
    if (sort === 'score' || sort === 'priority') return row.score
    if (sort === 'review') return row.signal && finite(row.trendScore) ? row.trendScore : null
    if (sort === 'signal') return row.signal ? SIGNAL_RANK[row.signal] : null
    if (sort === 'sma') return row.vs
    return factorValue(row.metrics[sort])
  }
  const filtered = rows.filter(row => (bucket === 'all' || row.bucket === bucket) && `${row.symbol} ${row.name}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => {
    const left = sortValue(a), right = sortValue(b)
    // Unknowns stay last in BOTH directions, across the full filtered list.
    if (left == null || right == null) return left == null && right == null ? a.symbol.localeCompare(b.symbol) : left == null ? 1 : -1
    let comparison: number
    if (sort === 'priority') comparison = Number(eligible(b)) - Number(eligible(a)) || compareAllocationPriority(a, b)
    else if (sort === 'review') comparison = Number(eligible(a)) - Number(eligible(b)) || Number(left) - Number(right)
    else comparison = typeof left === 'string' && typeof right === 'string' ? left.localeCompare(right) : Number(left) - Number(right)
    const defaultDirection = sort === 'priority' ? 'desc' : 'asc'
    return comparison * (direction === defaultDirection ? 1 : -1) || a.symbol.localeCompare(b.symbol)
  })
  const selected = showAll ? filtered : filtered.slice(0, 8)
  const changeSort = (next: Sort) => {
    if (next === sort) setDirection(value => value === 'asc' ? 'desc' : 'asc')
    else { setSort(next); setDirection(['ticker', 'bucket', 'review'].includes(next) ? 'asc' : 'desc') }
  }
  const proposal = (row: Row) => row.order ? `${usd(row.order.spend)} proposed · ${row.order.shares} shares` : eligible(row) ? 'Eligible; no buy fits the final budget, size limit or rounding' : allocationPriorityReason(row, row.priorityGap ?? 0)
  const scoreBadge = (row: Row) => <span title="Priority ranking from 0 to 100; not a probability of profit." className={clsx('num inline-flex rounded-md px-2 py-1 text-xs font-semibold', eligible(row) ? 'bg-pos/10 text-pos' : 'bg-surface-2 text-muted')}>{row.score == null ? '—' : `${row.score}/100`}</span>
  const signalBadge = (row: Row) => <EvidenceValue text={row.signal ? SIGNAL_STYLE[row.signal].label : '—'} detail={row.insight?.note ?? (row.riskFlags?.join(' · ') || 'Fresh 50/100/200-day trend evidence required.')} />
  const metric = (row: Row, column: Exclude<Column, 'ticker' | 'bucket' | 'score' | 'signal'>) => {
    const value = column === 'sma' ? row.vs : factorValue(row.metrics[column])
    return <EvidenceValue text={value == null ? '—' : pct(value * 100, { digits: 1, sign: column === 'sma' || column === 'return12m' || column === 'return24m' || column === 'nav' })} detail={column === 'sma' ? row.smaDetail : `${column === 'nav' ? 'Positive = discount; negative = premium. ' : ''}${factorDetail(row.metrics[column])}`} />
  }
  const evidence = (row: Row) => <div className="min-w-0 space-y-2 break-words text-xs leading-5 text-faint">
    <p className={clsx('font-medium', row.order ? 'text-pos' : 'text-muted')}>{proposal(row)}</p>
    {row.factorScore && <><p>Evidence covers {row.factorScore.coverage.toFixed(1)}% of selected weights.</p><div className="grid min-w-0 gap-2 sm:grid-cols-2">{FACTORS.map(f => {
      const factor = row.factorScore!.factors[f]
      return <p key={f}><strong className="font-medium text-muted">{FACTOR_LABELS[f]}: {factor.status === 'stale' || factor.status === 'unavailable' || !finite(factor.score) ? '—' : `${factor.score.toFixed(1)}/100`}</strong><br />{factorDetail(factor)}</p>
    })}</div></>}
    <p>Trend strength {row.priorityFactors?.trend.toFixed(0) ?? '—'}/100 · Catch-up {row.priorityFactors?.catchUp.toFixed(0) ?? '—'}/100 · Room {usd(row.priorityGap ?? 0)}</p>
    <p>Price trend score: {row.trendScore ?? '—'} (−100 to +100). Priority is a separate 0–100 ranking, not a probability of profit.</p>
    <p>Estimated income run rate: {row.value > 0 && finite(row.annualIncome) ? pct(row.annualIncome / row.value * 100) : '—'}. Based on annual income / current value; not issuer yield evidence and does not replace the income factor.</p>
    <p>3mo price return: {row.insight?.fresh && finite(row.insight.momentum3m) ? pct(row.insight.momentum3m * 100) : '—'}. {row.insight?.note ?? 'Sync Schwab to load dated price-history evidence.'}</p>
    {row.riskFlags?.map(flag => <p key={flag}>{flag}</p>)}
  </div>

  return <section className="card min-w-0 p-4">
    <div className="flex flex-wrap items-center gap-3">
      <Activity size={18} className="text-brand" /><h2 className="text-sm font-semibold">Rebalance Insights</h2>
      <div role="group" aria-label="Insights moving average view" className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-0.5 text-xs sm:ml-auto"><span className="px-1.5 text-faint">SMA</span>{([50, 100, 200] as const).map(value => <button key={value} type="button" aria-label={`${value}-day SMA`} aria-pressed={average === value} onClick={() => onAverage(value)} className={clsx('rounded-md px-2 py-1.5 focus-visible:outline-2 focus-visible:outline-brand', average === value ? 'bg-brand/15 text-brand' : 'text-muted')}>{value}</button>)}</div>
      <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" role="switch" aria-label="Apply priority scores to rebalance" checked={sizing === 'priority' && applyScores} onChange={e => onApplyScores(e.target.checked)} className="accent-brand" />Apply to rebalance</label>
    </div>
    <p className="mt-2 text-xs text-muted">Six-factor buy priorities · missing or stale evidence earns no points.</p>
    <div className="mt-3 flex flex-wrap gap-2 text-xs"><span className="rounded-md bg-pos/10 px-2 py-1 text-pos">{rows.filter(eligible).length} eligible for priority buys</span><span className="rounded-md bg-surface-2 px-2 py-1 text-muted">{rows.filter(row => !eligible(row)).length} paused or at size limit</span><span className="rounded-md bg-brand/10 px-2 py-1 text-brand">{sizing === 'priority' ? applyScores ? 'Priority scores applied' : 'Scores off · healthy-trend filter on' : sizing === 'trend' ? 'Manual sizing · modest trend tilt' : 'Manual sizing · trend filters off'}</span></div>
    <div className="mt-3 flex flex-wrap items-center gap-3"><label className="flex items-center gap-2 text-xs text-muted">Total return scoring<select aria-label="Total return scoring period" value={returnWindow} onChange={e => onReturnWindow(e.target.value as typeof returnWindow)} className="rounded-lg border border-border bg-surface-2 p-2 text-xs"><option value="return12m">12 months</option><option value="return24m">24 months</option></select></label></div>
    <details className="mt-4 min-w-0 rounded-lg border border-border-soft p-3 text-xs">
      <summary className="cursor-pointer font-semibold text-muted">Scoring weights</summary>
      <div className="mt-3 grid min-w-0 gap-4 sm:grid-cols-2">{BUCKETS.map(b => {
        const weight = normalizeFactorWeights(weights[b] ?? {})
        return <section key={b} className="min-w-0 rounded-lg bg-surface-2/40 p-3"><strong style={{ color: BUCKET_COLOR[b] }}>{b}</strong>{FACTORS.map(f => <label key={f} className="mt-2 flex items-center gap-2"><span className="min-w-0 flex-1">{FACTOR_LABELS[f]}</span><input aria-label={`${b} ${FACTOR_LABELS[f]} weight`} type="number" min={0} max={100} step={1} value={Math.round(weight[f] * 10) / 10} onChange={e => onWeight(b, normalizeFactorWeights({ ...weight, [f]: Number(e.target.value) }))} className="num w-16 rounded border border-border bg-surface p-1 text-right" /><span>%</span></label>)}</section>
      })}</div>
      <p className="mt-3 leading-5 text-faint">Weights normalize to 100% per bucket and save with this portfolio view. Missing, stale or inapplicable evidence earns no points; its weight is not redistributed. Set NAV weight to 0 outside CEFs if desired. Scores never bypass the healthy-trend check, classification, funding or ticker limits. No discounted-entry exception is enabled.</p>
      <details className="mt-2 leading-5 text-faint"><summary className="cursor-pointer">Scoring rules</summary><p>SMA: 50 at the selected average; 20% below = 100, 20% above = 0. Total return: 50 at flat; ±50% (12mo) or ±100% (24mo) spans 100–0. Income: 0–30% distribution rate spans 0–100; distributions may include capital returned. CEF NAV: 50 at par, ±20% discount / premium spans 100–0. Maintenance: 100 × (1 − broker requirement). Catch-up: room to the holding target, using equal bucket shares by default and capped by the ticker limit. All factors clamp to 0–100. These are ranking rules, not forecasts.</p></details>
    </details>
    {advancedControls && <div className="mt-2 min-w-0">{advancedControls}</div>}
    <div className="my-4 flex min-w-0 flex-wrap items-center gap-2">
      <label className="relative min-w-0 basis-full sm:basis-40 sm:flex-1"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" /><input aria-label="Search rebalance insights" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a holding…" className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-2 text-xs" /></label>
      <select aria-label="Insights bucket" value={bucket} onChange={e => setBucket(e.target.value as Bucket | 'all')} className="min-w-0 rounded-lg border border-border bg-surface-2 p-2 text-xs"><option value="all">All buckets</option>{BUCKETS.map(b => <option key={b}>{b}</option>)}</select>
      <select aria-label="Insights sort" value={sort} onChange={e => changeSort(e.target.value as Sort)} className="min-w-0 max-w-full rounded-lg border border-border bg-surface-2 p-2 text-xs"><option value="priority">Buy priority first</option><option value="review">Needs review first</option>{COLUMNS.map(column => <option key={column.key} value={column.key}>{column.label}{column.key === 'sma' ? ` ${average}` : ''}</option>)}</select>
      <button type="button" aria-label={`Sort ${direction === 'asc' ? 'descending' : 'ascending'}`} onClick={() => setDirection(value => value === 'asc' ? 'desc' : 'asc')} className="rounded-lg border border-border px-2 py-2 text-xs text-muted">{direction === 'asc' ? '↑ Asc' : '↓ Desc'}</button>
    </div>
    <div className="hidden max-w-full overflow-x-auto lg:block" role="region" aria-label="Sortable rebalance insights" tabIndex={0}>
      <table className="w-full min-w-[960px] text-left text-xs">
        <caption className="sr-only">Rebalance priorities. Sort any column; expand a ticker for proposed buys and score evidence. Unknown values sort last.</caption>
        <thead className="text-faint"><tr className="border-b border-border">{COLUMNS.map(column => <th key={column.key} scope="col" aria-sort={sort === column.key ? direction === 'asc' ? 'ascending' : 'descending' : 'none'} className={clsx('px-2 py-2 font-medium', !['ticker', 'bucket', 'signal'].includes(column.key) && 'text-right')}><button type="button" onClick={() => changeSort(column.key)} aria-label={`Sort by ${column.label}`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm py-1 focus-visible:outline-2 focus-visible:outline-brand">{column.label}{column.key === 'sma' ? ` ${average}` : ''}<span aria-hidden="true" className={sort === column.key ? 'text-brand' : 'text-faint'}>{sort === column.key ? direction === 'asc' ? '↑' : '↓' : '↕'}</span></button></th>)}</tr></thead>
        <tbody>{selected.map(row => {
          const open = expanded.has(row.key), panelId = `${id}-${row.key}`
          return <Fragment key={row.key}>
            <tr className="border-b border-border-soft hover:bg-surface-2/40">
              <th scope="row" className="max-w-44 px-2 py-3 font-normal"><button type="button" aria-expanded={open} aria-controls={panelId} aria-label={`${row.symbol} score and evidence`} onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(row.key)) next.delete(row.key); else next.add(row.key); return next })} className="flex items-center gap-1.5 rounded-sm text-left font-semibold focus-visible:outline-2 focus-visible:outline-brand"><ChevronDown size={13} aria-hidden="true" className={clsx('shrink-0 text-faint', !open && '-rotate-90')} />{row.symbol}</button><span className="mt-1 block truncate pl-5 text-[10px] text-faint" title={row.name}>{row.name}</span></th>
              <td className="whitespace-nowrap px-2" style={{ color: BUCKET_COLOR[row.bucket] }}>{row.bucket}</td>
              <td className="px-2 text-right">{scoreBadge(row)}</td>
              <td className={clsx('px-2', row.signal ? SIGNAL_STYLE[row.signal].cls : 'text-faint')}>{signalBadge(row)}</td>
              {COLUMNS.slice(4).map(column => <td key={column.key} className="whitespace-nowrap px-2 text-right text-muted">{metric(row, column.key as Exclude<Column, 'ticker' | 'bucket' | 'score' | 'signal'>)}</td>)}
            </tr>
            <tr id={panelId} hidden={!open} className="border-b border-border-soft bg-surface-2/30"><td colSpan={COLUMNS.length} className="max-w-0 px-4 py-4"><p className="mb-2 text-xs font-semibold text-muted">{row.symbol} · Score & evidence</p>{evidence(row)}</td></tr>
          </Fragment>
        })}</tbody>
      </table>
    </div>
    <div className="grid min-w-0 gap-3 lg:hidden">{selected.map(row => <article key={row.key} className="min-w-0 rounded-lg border border-border-soft p-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2"><strong>{row.symbol}</strong><span className="text-xs" style={{ color: BUCKET_COLOR[row.bucket] }}>{row.bucket}</span><span className="ml-auto">{scoreBadge(row)}</span></div>
      <p className="mt-1 truncate text-xs text-faint" title={row.name}>{row.name}</p>
      <div className={clsx('mt-3 w-fit rounded px-1.5 py-0.5 text-xs', row.signal ? SIGNAL_STYLE[row.signal].cls : 'text-faint')}>{signalBadge(row)}</div>
      <dl className="my-3 grid min-w-0 grid-cols-2 gap-x-3 gap-y-3 text-xs">{COLUMNS.slice(4).map(column => <div key={column.key} className="min-w-0"><dt className="text-faint">{column.label}{column.key === 'sma' ? ` ${average}` : ''}</dt><dd className="mt-0.5 text-muted">{metric(row, column.key as Exclude<Column, 'ticker' | 'bucket' | 'score' | 'signal'>)}</dd></div>)}</dl>
      <p className={clsx('text-xs leading-5', row.order ? 'text-pos' : 'text-muted')}>{proposal(row)}</p>
      <details className="mt-2 min-w-0 text-xs"><summary className="cursor-pointer text-brand">Score & evidence<span className="sr-only"> for {row.symbol}</span></summary><div className="mt-3">{evidence(row)}</div></details>
    </article>)}</div>
    {!filtered.length && <p className="py-8 text-center text-sm text-muted">No holdings match these filters.</p>}
    {filtered.length > 8 && <button type="button" onClick={() => setShowAll(value => !value)} className="mt-4 text-xs font-semibold text-brand">{showAll ? 'Show top 8' : `Show all ${filtered.length} holdings`}</button>}
    <details className="mt-4 text-[11px] leading-5 text-faint"><summary className="cursor-pointer">How priorities affect the calculator</summary><p className="mt-2 text-xs leading-5 text-muted">Rank holdings with six weighted factors and explicit evidence coverage. Scores change the split inside each bucket. Turn scores off to share money by eligible holding gaps while keeping the healthy-trend filter. Bucket targets and account limits still control the budget.</p><p className="mt-2">The selected SMA and return period change the factor score. Trend safety still uses all three averages. Only dated issuer total-return evidence includes reinvested distributions; price returns exclude them. Scores provide a reviewable ranking, not a guarantee of future returns.</p></details>
  </section>
}

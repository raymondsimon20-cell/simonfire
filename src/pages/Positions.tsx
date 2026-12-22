import { positionSources } from '../lib/position-sources'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Search, DollarSign, Layers, TrendingUp, Trophy, AlertTriangle } from 'lucide-react'
import { useScoped, useStore } from '../lib/store'
import { holdingsWithMetrics, positionMetrics, investmentReturn } from '../lib/calc'
import { usd, pct, qty, intfmt, shortDate, posNeg, relTime, monthLabel } from '../lib/format'
import { KpiCard, PageHeader, Button, ChangeCell } from '../components/ui'
import { PositionDrawer } from '../components/PositionDrawer'
import { HoldingCell, displayPrice, displayShares } from '../components/HoldingCell'
import { downloadCsv } from '../lib/csv'
import type { Position } from '../lib/types'
import { bucketOf, BUCKETS, type Bucket } from '../lib/buckets'
import { useMediaQuery } from '../lib/use-media-query'
import { useToast } from '../components/Toast'
import clsx from 'clsx'
import { SourceBadge } from '../components/SourceBadge'

type SortKey =
  | 'symbol'
  | 'shares'
  | 'price'
  | 'dayChange'
  | 'dayChangePct'
  | 'totalGain'
  | 'totalGainPct'
  | 'totalReturn'
  | 'totalReturnPct'
  | 'value'
  | 'weight'

export default function Positions() {
  const isDesktop = useMediaQuery('(min-width:768px)')
  const { data } = useStore()
  const { positions, accounts, transactions } = useScoped()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedHolding = searchParams.get('holding')
  const requestedQuery = searchParams.get('q')
  const [query, setQuery] = useState(requestedQuery ?? '')
  const [previousQuery, setPreviousQuery] = useState(requestedQuery)
  if (previousQuery !== requestedQuery) {
    setPreviousQuery(requestedQuery)
    if (requestedQuery != null) setQuery(requestedQuery)
  }
  const [bucket, setBucket] = useState<'all' | Bucket>('all')
  const [sort, setSort] = useState<SortKey>('value')
  const [dir, setDir] = useState<'asc' | 'desc'>('desc')
  const [selected, setSelected] = useState<Position | null>(null)
  const [compact, setCompact] = useState(false)
  const { push } = useToast()
  const sources = useMemo(() => positionSources(accounts, positions, data.csvPositionAuthority ?? [], data.historicalBalances ?? []), [accounts, positions, data.csvPositionAuthority, data.historicalBalances])
  const drawerPosition = positions.find((p) => p.id === (requestedHolding ?? selected?.id)) ?? null
  const selectPosition = (position: Position | null) => {
    setSelected(position)
    if (requestedHolding != null) setSearchParams((params) => { const next = new URLSearchParams(params); next.delete('holding'); return next }, { replace: true })
  }

  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ''

  const enriched = useMemo(() => {
    const r = holdingsWithMetrics(positions, transactions)
    const total = r.reduce((s, x) => s + x.m.value, 0)
    return { withWeight: r.map((x) => ({ ...x, weight: total ? x.m.value / total : 0 })), total }
  }, [positions, transactions])

  const rows = useMemo(() => {
    const { withWeight, total } = enriched
    const normalizedQuery = query.trim().toLowerCase()
    const filtered = withWeight.filter((x) => {
      if (bucket !== 'all' && bucketOf(x.p) !== bucket) return false
      return !normalizedQuery || x.p.symbol.toLowerCase().includes(normalizedQuery) || x.p.name.toLowerCase().includes(normalizedQuery)
    })
    const val = (x: (typeof withWeight)[number]) => {
      switch (sort) {
        case 'symbol':
          return x.p.symbol
        case 'shares':
          return x.p.shares
        case 'price':
          return displayPrice(x.p)
        case 'dayChange':
          return x.m.dayChange
        case 'dayChangePct':
          return x.m.dayChangePct
        case 'totalGain':
          return x.m.totalGain
        case 'totalGainPct':
          return x.m.totalGainPct
        case 'totalReturn':
          return x.m.totalReturn
        case 'totalReturnPct':
          return x.m.totalReturnPct
        case 'weight':
          return x.weight
        default:
          return x.m.value
      }
    }
    filtered.sort((a, b) => {
      const av = val(a)
      const bv = val(b)
      if (typeof av === 'string' && typeof bv === 'string')
        return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av)
      return dir === 'asc' ? (av as number) - (bv as number) : (bv as number) - (av as number)
    })
    return { filtered, total }
  }, [enriched, query, bucket, sort, dir])

  const totals = useMemo(() => {
    const m = positions.map((position) => positionMetrics(position))
    return {
      value: m.reduce((s, x) => s + x.value, 0),
      dayChange: m.reduce((s, x) => s + x.dayChange, 0),
      totalGain: m.reduce((s, x) => s + x.totalGain, 0),
      totalReturn: investmentReturn(positions, transactions).investmentChange,
      cost: m.reduce((s, x) => s + x.costBasis, 0),
    }
  }, [positions, transactions])

  const top = useMemo(() => {
    let best: { symbol: string; value: number } | null = null
    for (const p of positions) {
      const v = p.shares * p.lastPrice
      if (!best || v > best.value) best = { symbol: p.symbol, value: v }
    }
    return best
  }, [positions])

  const toggle = (k: SortKey) => {
    if (sort === k) setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSort(k)
      setDir('desc')
    }
  }

  const exportCsv = () => {
    const header = [
      'Holding',
      'Account',
      'Bucket',
      'Shares',
      'Price',
      'Day Chg $',
      'Day Chg %',
      'Total Gain $',
      'Total Gain %',
      'Total Return $',
      'Total Return %',
      'Value',
      '% of Portfolio',
    ]
    const body = rows.filtered.map((x) => [
      x.p.symbol,
      accName(x.p.accountId),
      bucketOf(x.p),
      x.p.shares,
      x.p.lastPrice,
      x.m.dayChange.toFixed(2),
      (x.m.dayChangePct * 100).toFixed(2),
      x.m.totalGain.toFixed(2),
      (x.m.totalGainPct * 100).toFixed(2),
      x.m.totalReturn.toFixed(2),
      (x.m.totalReturnPct * 100).toFixed(2),
      x.m.value.toFixed(2),
      (x.weight * 100).toFixed(2),
    ])
    downloadCsv('positions.csv', [header, ...body])
    push('Positions exported', 'success', `${rows.filtered.length} rows saved to CSV`)
  }

  return (
    <div>
      <PageHeader
        title="Positions"
        subtitle={`As of ${shortDate(data.lastSyncAt.slice(0, 10))}`}
        right={
          <>
            <span className="hidden items-center gap-1.5 text-xs text-faint sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3fd88a]" /> Prices as of {relTime(data.lastSyncAt)}
            </span>
            <Button onClick={exportCsv}>
              <Download size={15} /> Export CSV
            </Button>
          </>
        }
      />

      {(sources.csvCount > 0 || sources.latestStatement) && <details className="mb-4 rounded-xl border border-border-soft px-4 py-3 text-xs text-muted"><summary className="cursor-pointer">Data sources{sources.latestStatement ? ` · latest PDF month: ${monthLabel(sources.latestStatement)}` : ''}{sources.statementCostCount ? ` · ${sources.statementCostCount} PDF cost-basis snapshots` : ''}{sources.csvCount ? ` · ${sources.csvCount} CSV cost-basis snapshots` : ''}</summary><div className="mt-2 space-y-2 leading-5"><p>{data.source === 'live' ? 'Current quantities and prices come from Schwab sync.' : 'Quantities and prices come from the saved portfolio dataset.'} PDF imports supply monthly balances, verified transaction history and dated holding/cost-basis snapshots. Statement cost basis applies only to matching quantities; newer CSV cost-basis imports take precedence.</p>{sources.csvCount > 0 && <p>Cost basis for {sources.csvCount} current holding(s) uses CSV snapshots, the oldest imported {shortDate(sources.oldestCsv!.slice(0, 10))}. An old import date alone does not establish that cost basis is wrong. Review it after trades, transfers, assignments or broker adjustments; Update existing account lets you apply a current Positions CSV without duplicating records.</p>}</div></details>}
      {sources.quantityChanges > 0 && <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-[#e1c887]/25 px-4 py-3 text-xs text-muted"><AlertTriangle size={16} className="shrink-0 text-[#e1c887]"/><p>{sources.quantityChanges} holding(s) have quantities that differ from their CSV cost-basis snapshots. Check broker cost basis before relying on gains.</p></div>}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard label="Total Value" value={usd(totals.value)} icon={<DollarSign size={20} />} tile="green" />
        <KpiCard label="Positions" value={intfmt(positions.length)} icon={<Layers size={20} />} tile="blue" />
        <KpiCard
          label="Unique Symbols"
          value={intfmt(new Set(positions.map((p) => p.symbol)).size)}
          icon={<TrendingUp size={20} />}
          tile="purple"
        />
        <KpiCard
          label="Top Position"
          value={top?.symbol ?? '—'}
          sub={top ? usd(top.value) : ''}
          icon={<Trophy size={20} />}
          tile="orange"
        />
      </div>

      <div className="card mt-4 flex flex-wrap items-center gap-3 p-4">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search holdings"
            placeholder="Search symbol or name…"
            className="w-56 rounded-lg border border-border bg-surface-2 py-2 pl-9 pr-3 text-sm outline-none focus:border-brand"
          />
        </div>
        <select value={bucket} onChange={(e) => setBucket(e.target.value as 'all' | Bucket)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none focus:border-brand">
          <option value="all">All buckets</option>
          {BUCKETS.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <div className="text-xs text-faint">
          {rows.filtered.length} of {positions.length} holdings
        </div>
        <button onClick={() => setCompact((v) => !v)} className="ml-auto rounded-lg border border-border px-3 py-2 text-xs text-muted hover:text-ink">{compact ? 'Comfortable rows' : 'Compact rows'}</button>
      </div>

      {isDesktop ? <div className="card mt-4 overflow-x-auto p-0">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-border-soft text-left text-xs text-muted">
              <Th sorts={[['symbol', 'Holding']]} sort={sort} dir={dir} onSort={toggle} />
              <th className="px-2.5 py-3 min-[1400px]:px-4 font-medium">Account</th>
              <Th sorts={[['shares', 'Shares']]} sort={sort} dir={dir} onSort={toggle} right />
              <Th sorts={[['price', 'Price']]} sort={sort} dir={dir} onSort={toggle} right />
              <Th sorts={[['value', 'Value'], ['weight', '%']]} sort={sort} dir={dir} onSort={toggle} right />
              <Th sorts={[['dayChange', 'Today'], ['dayChangePct', '%']]} sort={sort} dir={dir} onSort={toggle} right />
              <Th sorts={[['totalGain', 'Gain'], ['totalGainPct', '%']]} sort={sort} dir={dir} onSort={toggle} right />
              <Th sorts={[['totalReturn', 'Return with dividends'], ['totalReturnPct', '%']]} sort={sort} dir={dir} onSort={toggle} right />
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border-soft bg-surface-2/40 font-semibold">
              <td className="px-2.5 py-3 min-[1400px]:px-4" colSpan={4}>Portfolio Total</td>
              <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right leading-tight">{usd(totals.value)}<span className="block text-[11px] font-normal text-muted">100%</span></td>
              <ChangeCell amount={totals.dayChange} pctValue={(totals.dayChange / (totals.value - totals.dayChange)) * 100} />
              <ChangeCell amount={totals.totalGain} pctValue={(totals.totalGain / totals.cost) * 100} />
              <ChangeCell amount={totals.totalReturn} pctValue={(totals.totalReturn / totals.cost) * 100} />
            </tr>
            {rows.filtered.map(({ p, m, weight }) => (
              <tr
                key={p.id}
                onClick={() => selectPosition(p)}
                className={clsx('cursor-pointer border-b border-border-soft hover:bg-surface-2/40', compact && '[&>td]:py-1.5')}
              >
                <td className="px-2.5 py-3 min-[1400px]:px-4"><HoldingCell p={p} /></td>
                <td className="px-2.5 py-3 min-[1400px]:px-4 text-xs text-muted">{accName(p.accountId)}</td>
                <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right">{qty(displayShares(p))}</td>
                <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right">{usd(displayPrice(p))}</td>
                <td className="num px-2.5 py-3 min-[1400px]:px-4 text-right font-semibold leading-tight">{usd(m.value)}<span className="block text-[11px] font-normal text-muted">{pct(weight * 100)}</span></td>
                <ChangeCell amount={p.isOption ? null : m.dayChange} pctValue={p.isOption ? null : m.dayChangePct * 100} />
                <ChangeCell amount={m.totalGain} pctValue={p.isOption ? null : m.totalGainPct * 100} />
                <ChangeCell amount={p.isOption ? null : m.totalReturn} pctValue={p.isOption ? null : m.totalReturnPct * 100} />
              </tr>
            ))}
            {!rows.filtered.length && <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-muted">No holdings match this search.</td></tr>}
          </tbody>
        </table>
      </div> : <div className="mt-4 space-y-2">{rows.filtered.map(({ p, m, weight }) => <button key={p.id} onClick={() => selectPosition(p)} className="card w-full p-4 text-left"><div className="flex items-start justify-between gap-3"><div><HoldingCell p={p}/><div className="mt-1 text-xs text-faint">{accName(p.accountId)} · {qty(displayShares(p))} shares</div></div><div className="text-right"><div className="num font-semibold">{usd(m.value)}</div><div className="text-xs text-faint">{pct(weight * 100)} of portfolio</div></div></div><div className="mt-3 grid grid-cols-2 gap-2 border-t border-border-soft pt-3 text-xs"><div><span className="text-faint">Price </span><SourceBadge source="api"/><div className="num mt-1">{usd(displayPrice(p))}</div></div><div className="text-right"><span className="text-faint">Total gain </span><SourceBadge source={p.dataSource === 'csv' ? 'csv' : 'api'}/><div className={clsx('num mt-1', posNeg(m.totalGain))}>{usd(m.totalGain, { sign: true })}</div></div></div></button>)}</div>}

      {requestedHolding && !drawerPosition && <p role="status" className="mt-4 text-sm text-muted">This holding is unavailable in the current account scope. It may belong to another account or have been removed. Try choosing its account or All accounts.</p>}
      <PositionDrawer position={drawerPosition} onClose={() => selectPosition(null)} />
    </div>
  )
}

// One column can hold a dollar figure and its percentage; each label sorts on
// its own, so stacking them does not remove a way to sort.
function Th({ sorts, sort, dir, onSort, right }: {
  sorts: [SortKey, string][]
  sort: SortKey
  dir: 'asc' | 'desc'
  onSort: (key: SortKey) => void
  right?: boolean
}) {
  const active = sorts.some(([key]) => key === sort)
  return (
    <th aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined} className={clsx('whitespace-nowrap px-2.5 py-3 min-[1400px]:px-4 font-medium', right && 'text-right')}>
      <span className="inline-flex items-center gap-2">
        {sorts.map(([key, label]) => (
          <button key={key} type="button" onClick={() => onSort(key)} title={`Sort by ${label === '%' ? `${sorts[0][1]} %` : label}`} className={clsx('inline-flex items-center gap-1 hover:text-ink', sort === key && 'text-brand')}>
            {label}{sort === key && <span aria-hidden="true">{dir === 'asc' ? '↑' : '↓'}</span>}
          </button>
        ))}
      </span>
    </th>
  )
}

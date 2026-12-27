import { positionSources } from '../lib/position-sources'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download, Search, DollarSign, Layers, TrendingUp, Trophy, AlertTriangle } from 'lucide-react'
import { useScoped, useStore } from '../lib/store'
import { holdingsWithMetrics, positionMetrics, investmentReturn } from '../lib/calc'
import { usd, pct, qty, intfmt, shortDate, posNeg, relTime, monthLabel } from '../lib/format'
import { KpiCard, PageHeader, Button } from '../components/ui'
import { PositionDrawer } from '../components/PositionDrawer'
import { HoldingCell, displayPrice, displayShares } from '../components/HoldingCell'
import { downloadCsv } from '../lib/csv'
import type { Position } from '../lib/types'
import { bucketOf, BUCKETS, type Bucket } from '../lib/buckets'
import { useToast } from '../components/Toast'
import clsx from 'clsx'
import { holdingElectionStatus, type HoldingElection } from '../lib/holding-reference'
import { normTicker } from '../lib/plan'
import { isClosingSale } from '../lib/transaction-review'
import { useMediaQuery } from '../lib/use-media-query'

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
  const [mobileTable, setMobileTable] = useState(false)
  const { data, setScope } = useStore()
  const { positions, accounts, transactions, scope } = useScoped()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedHolding = searchParams.get('holding')
  const requestedQuery = searchParams.get('q')
  const [query, setQuery] = useState(requestedQuery ?? '')
  const [previousQuery, setPreviousQuery] = useState(requestedQuery)
  if (previousQuery !== requestedQuery) {
    setPreviousQuery(requestedQuery)
    if (requestedQuery != null) setQuery(requestedQuery)
  }
  const [symbol, setSymbol] = useState('all')
  const [referenceNow] = useState(() => Date.now())
  const [bucket, setBucket] = useState<'all' | Bucket>('all')
  const [sort, setSort] = useState<SortKey>('value')
  const [dir, setDir] = useState<'asc' | 'desc'>('desc')
  const [selected, setSelected] = useState<Position | null>(null)
  const [compact, setCompact] = useState(true)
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
      if (symbol !== 'all' && x.p.symbol !== symbol) return false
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
  }, [enriched, query, symbol, bucket, sort, dir])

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

  const missingBasis = positions.filter((p) => p.costBasisUnavailable).length
  const returnStatus = useMemo(() => ({
    missingPl: transactions.filter((t) => isClosingSale(t) && t.pl == null).length,
    estimated: transactions.some((t) => t.type === 'Sell' && t.pl != null && t.plEstimated),
  }), [transactions])
  const symbols = useMemo(() => [...new Set(positions.map((p) => p.symbol))].sort(), [positions])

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
      x.p.isOption ? '' : x.m.dayChange.toFixed(2),
      x.p.isOption ? '' : (x.m.dayChangePct * 100).toFixed(2),
      x.p.costBasisUnavailable ? '' : x.m.totalGain.toFixed(2),
      x.p.isOption || x.p.costBasisUnavailable || !x.m.costBasis ? '' : (x.m.totalGainPct * 100).toFixed(2),
      x.p.isOption || x.p.costBasisUnavailable ? '' : x.m.totalReturn.toFixed(2),
      x.p.isOption || x.p.costBasisUnavailable || !x.m.costBasis ? '' : (x.m.totalReturnPct * 100).toFixed(2),
      x.m.value.toFixed(2),
      (x.weight * 100).toFixed(2),
    ])
    downloadCsv('positions.csv', [header, ...body])
    push('Positions exported', 'success', `${rows.filtered.length} rows saved to CSV`)
  }

  return (
    <div className="min-w-0">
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

      {(sources.csvCount > 0 || sources.latestStatement) && <details className="mt-4 rounded-lg border border-border-soft px-4 py-3 text-xs text-muted"><summary className="cursor-pointer">Data sources{sources.latestStatement ? ` · latest PDF month: ${monthLabel(sources.latestStatement)}` : ''}{sources.statementCostCount ? ` · ${sources.statementCostCount} PDF cost-basis snapshots` : ''}{sources.csvCount ? ` · ${sources.csvCount} CSV cost-basis snapshots` : ''}</summary><div className="mt-2 space-y-2 leading-5"><p>{data.source === 'live' ? 'Current quantities and prices come from Schwab sync.' : 'Quantities and prices come from the saved portfolio dataset.'} PDF imports supply monthly balances, verified transaction history and dated holding/cost-basis snapshots. Statement cost basis applies only to matching quantities; newer CSV cost-basis imports take precedence.</p>{sources.csvCount > 0 && <p>Cost basis for {sources.csvCount} current holding(s) uses CSV snapshots, the oldest imported {shortDate(sources.oldestCsv!.slice(0, 10))}. An old import date alone does not establish that cost basis is wrong. Review it after trades, transfers, assignments or broker adjustments; Update existing account lets you apply a current Positions CSV without duplicating records.</p>}</div></details>}
      {sources.quantityChanges > 0 && <div role="status" className="mt-3 flex items-start gap-2 rounded-lg border border-[#e1c887]/25 px-4 py-3 text-xs text-muted"><AlertTriangle size={16} className="shrink-0 text-[#e1c887]"/><p>{sources.quantityChanges} holding(s) have quantities that differ from their CSV cost-basis snapshots. Check broker cost basis before relying on gains.</p></div>}

      <div className="card mt-4 flex flex-wrap items-center gap-2 p-3">
        <select aria-label="Positions account" value={scope} onChange={(e) => { setScope(e.target.value); setSymbol('all') }} className="min-w-0 max-w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink">
          <option value="all">All accounts</option>
          {accounts.map((account) => <option key={account.id} value={account.id}>{account.fullName}</option>)}
        </select>
        <div className="relative w-full min-w-0 sm:w-auto">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search holdings"
            placeholder="Search symbol or name…"
            className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-9 pr-3 text-xs outline-none focus:border-brand"
          />
        </div>
        <select aria-label="Filter positions by symbol" value={symbol} onChange={(e) => setSymbol(e.target.value)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink">
          <option value="all">All symbols</option>
          {symbol !== 'all' && !symbols.includes(symbol) && <option value={symbol}>{symbol} (outside scope)</option>}
          {symbols.map((ticker) => <option key={ticker} value={ticker}>{ticker}</option>)}
        </select>
        <select aria-label="Filter positions by bucket" value={bucket} onChange={(e) => setBucket(e.target.value as 'all' | Bucket)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-ink outline-none focus:border-brand">
          <option value="all">All buckets</option>
          {BUCKETS.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <div role="status" className="text-xs text-faint">
          {rows.filtered.length} of {positions.length} holdings
        </div>
        {(query || symbol !== 'all' || bucket !== 'all') && <button type="button" onClick={() => { setQuery(''); setSymbol('all'); setBucket('all') }} className="text-xs text-brand hover:underline">Clear filters</button>}
        {!isDesktop && <><select aria-label="Sort positions" value={sort} onChange={event => toggle(event.target.value as SortKey)} className="min-w-0 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs">{([['value','Value'],['symbol','Symbol'],['weight','Portfolio %'],['dayChange','Day change $'],['dayChangePct','Day change %'],['totalGain','Total gain $'],['totalGainPct','Total gain %'],['totalReturn','Total return $'],['totalReturnPct','Total return %'],['shares','Shares'],['price','Price']] as const).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select><button type="button" aria-label={dir === 'desc' ? 'Sort ascending' : 'Sort descending'} onClick={() => toggle(sort)} className="rounded-lg border border-border px-3 py-2 text-xs text-muted">{dir === 'desc' ? '↓' : '↑'}</button><button type="button" aria-pressed={mobileTable} onClick={() => setMobileTable(value => !value)} className="ml-auto rounded-lg border border-border px-3 py-2 text-xs text-muted">{mobileTable ? 'Card view' : 'Table view'}</button></>}
        {isDesktop && <button type="button" aria-pressed={compact} onClick={() => setCompact((v) => !v)} className="ml-auto rounded-lg border border-border px-3 py-2 text-xs text-muted hover:text-ink">{compact ? 'Comfortable rows' : 'Compact rows'}</button>}
      </div>

      <div className="card mt-3 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-soft px-4 py-3">
          <h2 className="text-sm font-semibold">Portfolio holdings</h2>
          <span className="text-xs text-faint">Portfolio totals and weights use all holdings in the selected account scope.</span>
        </div>
        {isDesktop || mobileTable ? <div role="region" aria-label="Positions table, scroll horizontally for more columns" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[1480px] text-sm">
            <caption className="sr-only">Positions with separate dollar and percentage columns. Select a holding to open its details. Unavailable values are shown as dashes.</caption>
            <thead>
              <tr className="border-b border-border-soft text-left text-xs text-muted">
                <Th column="symbol" label="Holding" sort={sort} dir={dir} onSort={toggle} />
                <th scope="col" className="px-3 py-3 font-medium">Account</th>
                <Th column="shares" label="Shares" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="price" label="Price" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="dayChange" label="Day Chg $" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="dayChangePct" label="Day Chg %" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="totalGain" label="Total Gain $" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="totalGainPct" label="Total Gain %" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="totalReturn" label="Total Return $" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="totalReturnPct" label="Total Return %" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="value" label="Value" sort={sort} dir={dir} onSort={toggle} right />
                <Th column="weight" label="% Portfolio" sort={sort} dir={dir} onSort={toggle} right />
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-border-soft bg-surface-2/40 font-semibold">
                <th scope="row" className="px-3 py-3 text-left" colSpan={4}>Portfolio Total</th>
                <Delta value={totals.dayChange} />
                <Delta value={totals.value - totals.dayChange ? totals.dayChange / (totals.value - totals.dayChange) * 100 : null} percent />
                <Delta value={missingBasis ? null : totals.totalGain} />
                <Delta value={!missingBasis && totals.cost ? totals.totalGain / totals.cost * 100 : null} percent />
                <Delta value={missingBasis ? null : totals.totalReturn} />
                <Delta value={!missingBasis && totals.cost ? totals.totalReturn / totals.cost * 100 : null} percent />
                <td className="num whitespace-nowrap px-3 py-3 text-right">{usd(totals.value)}</td>
                <td className="num px-3 py-3 text-right">{totals.value ? '100.00%' : '—'}</td>
              </tr>
              {rows.filtered.map(({ p, m, weight }) => (
                <tr key={p.id} onClick={() => selectPosition(p)} className={clsx('cursor-pointer border-b border-border-soft last:border-0 hover:bg-surface-2/40', compact && '[&>td]:py-2')}>
                  <td className="px-3 py-3">
                    <button type="button" onClick={() => selectPosition(p)} aria-label={`View ${p.symbol} in ${accName(p.accountId)}`} className="text-left hover:text-brand"><HoldingCell p={p} /></button>
                    {!p.isOption && <DripFact election={data.holdingReferenceElections?.[`${data.source}:${p.accountId}:${normTicker(p.symbol)}`]?.value} now={referenceNow} />}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-muted">{accName(p.accountId)}</td>
                  <td className="num whitespace-nowrap px-3 py-3 text-right">{qty(displayShares(p))}</td>
                  <td className="num whitespace-nowrap px-3 py-3 text-right">{usd(displayPrice(p))}</td>
                  <Delta value={p.isOption ? null : m.dayChange} />
                  <Delta value={p.isOption ? null : m.dayChangePct * 100} percent />
                  <Delta value={p.costBasisUnavailable ? null : m.totalGain} />
                  <Delta value={p.isOption || p.costBasisUnavailable || !m.costBasis ? null : m.totalGainPct * 100} percent />
                  <Delta value={p.isOption || p.costBasisUnavailable ? null : m.totalReturn} />
                  <Delta value={p.isOption || p.costBasisUnavailable || !m.costBasis ? null : m.totalReturnPct * 100} percent />
                  <td className="num whitespace-nowrap px-3 py-3 text-right font-semibold">{usd(m.value)}</td>
                  <td className="num whitespace-nowrap px-3 py-3 text-right text-muted">{totals.value ? pct(weight * 100) : '—'}</td>
                </tr>
              ))}
              {!rows.filtered.length && <tr><td colSpan={12} className="px-4 py-10 text-center text-sm text-muted">No holdings match these filters.</td></tr>}
            </tbody>
          </table>
        </div> : <div className="divide-y divide-border-soft">
          <div className="flex items-center justify-between bg-surface-2/40 px-4 py-3 text-xs"><strong>Portfolio total</strong><span className="num font-semibold">{usd(totals.value)}</span></div>
          {rows.filtered.map(({p,m,weight}) => <article key={p.id} className="p-4">
            <button type="button" onClick={() => selectPosition(p)} aria-label={`View ${p.symbol} in ${accName(p.accountId)}`} className="block w-full text-left">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><HoldingCell p={p}/><p className="mt-1 text-xs text-faint">{accName(p.accountId)} · {qty(displayShares(p))} {p.isOption?'contracts':'shares'}</p></div><div className="shrink-0 text-right"><div className="num font-semibold">{usd(m.value)}</div><p className="mt-1 text-xs text-faint">{pct(weight * 100)} of portfolio</p></div></div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs"><div><span className="text-faint">Price</span><p className="num mt-1">{usd(displayPrice(p))}</p></div><div className="text-right"><span className="text-faint">Total gain</span><p className={clsx('num mt-1', p.costBasisUnavailable?'text-faint':posNeg(m.totalGain))}>{p.costBasisUnavailable?'Unavailable':usd(m.totalGain,{sign:true})}</p>{!p.isOption&&!p.costBasisUnavailable&&!!m.costBasis&&<span className={clsx('num text-[11px]',posNeg(m.totalGainPct))}>{pct(m.totalGainPct * 100,{sign:true})}</span>}</div></div>
            </button>
            {!p.isOption && <DripFact election={data.holdingReferenceElections?.[`${data.source}:${p.accountId}:${normTicker(p.symbol)}`]?.value} now={referenceNow}/>}
          </article>)}
          {!rows.filtered.length && <p className="p-8 text-center text-sm text-muted">No holdings match these filters.</p>}
        </div>}
        <div className="space-y-1 border-t border-border-soft px-4 py-3 text-xs leading-5 text-faint">
          <p>Holding returns include recorded dividends. Portfolio total return also includes recorded realized P&L, interest and fees. Percentages use cost basis; these are not time-weighted returns.</p>
          {(returnStatus.missingPl > 0 || returnStatus.estimated) && <p role="status" className="text-brand">{returnStatus.missingPl ? `Partial portfolio return: ${returnStatus.missingPl} closing sale(s) have unavailable realized P&L.` : 'Portfolio return includes estimated realized P&L.'}</p>}
          <p>Option day changes and return percentages are unavailable. DRIP elections require account evidence and remain user records, not broker verification.</p>
          {missingBasis > 0 && <p role="status" className="text-brand">{missingBasis} holding(s) have unavailable cost basis. Their gains and returns, and the portfolio gain/return totals, remain unavailable.</p>}
        </div>
      </div>

      {requestedHolding && !drawerPosition && <p role="status" className="mt-4 text-sm text-muted">This holding is unavailable in the current account scope. It may belong to another account or have been removed. Try choosing its account or All accounts.</p>}
      <PositionDrawer position={drawerPosition} onClose={() => selectPosition(null)} />
    </div>
  )
}

function Th({ column, label, sort, dir, onSort, right }: {
  column: SortKey
  label: string
  sort: SortKey
  dir: 'asc' | 'desc'
  onSort: (key: SortKey) => void
  right?: boolean
}) {
  const active = column === sort
  return (
    <th scope="col" aria-sort={active ? dir === 'asc' ? 'ascending' : 'descending' : undefined} className={clsx('whitespace-nowrap px-3 py-3 font-medium', right && 'text-right')}>
      <button type="button" onClick={() => onSort(column)} title={`Sort by ${label}`} className={clsx('inline-flex items-center gap-1 hover:text-ink', active && 'text-brand')}>
        {label}{active && <span aria-hidden="true">{dir === 'asc' ? '↑' : '↓'}</span>}
      </button>
    </th>
  )
}

function Delta({ value, percent = false }: { value: number | null; percent?: boolean }) {
  const known = value != null && Number.isFinite(value)
  return <td className={clsx('num whitespace-nowrap px-3 py-3 text-right', known ? posNeg(value) : 'text-faint')}>{known ? percent ? pct(value, { sign: true }) : usd(value, { sign: true }) : '—'}</td>
}

function DripFact({ election, now }: { election?: HoldingElection; now: number }) {
  const status = holdingElectionStatus(election, now)
  return <details onClick={(event) => event.stopPropagation()} className="mt-1 max-w-64 text-[10px] text-faint">
    <summary className="cursor-pointer">{status.includes('unavailable') ? 'DRIP: unknown' : status.startsWith('Stale') ? 'DRIP: stale user record' : 'DRIP: user record'}</summary>
    <p className="mt-1 whitespace-normal leading-4">{status}</p>
    {election && <p className="mt-1 break-words leading-4">Evidence: {election.source}</p>}
  </details>
}

import { useMemo, useState } from 'react'
import { DollarSign, TrendingUp, Layers, Landmark, Target, Calendar, Percent, LineChart, ChevronRight, ChevronLeft, Download } from 'lucide-react'
import { useScoped } from '../lib/store'
import { dividendStats, type SymbolDividend } from '../lib/calc'
import { usd, pct, intfmt, shortDate, relTime } from '../lib/format'
import { KpiCard, PageHeader, Button } from '../components/ui'
import { PositiveBars } from '../components/Charts'
import { downloadCsv } from '../lib/csv'
import { normTicker } from '../lib/plan'
import clsx from 'clsx'
import { TransactionDrawer } from '../components/TransactionDrawer'
import type { Transaction } from '../lib/types'
import { buildDividendCalendar } from '../lib/dividend-calendar'
import { WhenVisible } from '../components/WhenVisible'
import { SourceBadge } from '../components/SourceBadge'

const todayISO = () => {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}

export default function Dividends() {
  const { positions, transactions, accounts, scope, lastSyncAt } = useScoped()
  const today = todayISO()
  const [view, setView] = useState<'overview' | 'calendar'>('overview')
  const [calendarMonth, setCalendarMonth] = useState(() => today.slice(0, 7))
  const [selectedDividend, setSelectedDividend] = useState<Transaction | null>(null)
  // lastSyncAt is an intentional revision token. A sync can refresh the same
  // transaction identities with amended amounts or fundamentals, so recompute
  // and remount the chart even when its twelve month labels are unchanged.
  const d = useMemo(() => dividendStats(positions, transactions, today), [positions, transactions, today, lastSyncAt])

  const selectedYear = calendarMonth.slice(0, 4)
  const futureData = d.future.map((f) => ({
    label: new Date(f.month + '-01T00:00:00').toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
    amount: f.amount,
  }))
  const historicalData = useMemo(() => {
    const received = new Map<string, number>()
    for (const row of transactions) if (row.type === 'Dividend' && row.date <= today) {
      const month = row.date.slice(0, 7)
      received.set(month, (received.get(month) ?? 0) + row.amount)
    }
    return Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Number(selectedYear), index, 1)
      const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
      return { label: date.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }), amount: received.get(month) ?? 0 }
    })
  }, [today, transactions, selectedYear])
  const yearReceived = transactions.filter((t) => t.type === 'Dividend' && t.date.slice(0, 4) === selectedYear && t.date <= today).reduce((sum, t) => sum + t.amount, 0)
  const scopeLabel = scope === 'all' ? 'All accounts' : accounts.find((a) => a.id === scope)?.name ?? 'Selected account'

  const exportCsv = () =>
    downloadCsv('dividends.csv', [
      ['Symbol', 'Cadence', 'Trailing 12M Received', 'Available History', 'Forward / Run Rate', 'Estimate Source', 'Confidence', 'Payments (12M)', 'Last Payment'],
      ...d.bySymbol.map((s) => [s.symbol, s.cadence, s.ttm.toFixed(2), s.availableIncome.toFixed(2), s.projAnnual.toFixed(2), s.estimateSource, s.confidence, s.payments12m, s.lastPayment]),
    ])

  return (
    <div>
      <PageHeader
        title="Dividend Income"
        subtitle={`${scopeLabel} · As of ${shortDate(today)} · synced ${relTime(lastSyncAt)}`}
        right={
          <Button onClick={exportCsv}>
            <Download size={15} /> Export CSV
          </Button>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border border-border p-1" aria-label="Dividend page view">
          {(['overview', 'calendar'] as const).map(tab => <button key={tab} aria-pressed={view === tab} onClick={() => setView(tab)} className={clsx('rounded px-4 py-1.5 text-xs font-medium', view === tab ? 'bg-[#14243b] text-[#7bb6ff]' : 'text-muted hover:text-ink')}>{tab === 'overview' ? 'Overview' : 'Calendar'}</button>)}
        </div>
        {view === 'overview' && <label className="flex items-center gap-2 text-xs text-muted">Received year<select aria-label="Dividend income year" value={selectedYear} onChange={event => setCalendarMonth(`${event.target.value}-${calendarMonth.slice(5)}`)} className="rounded-md border border-border bg-surface px-3 py-2 text-xs">{[...new Set([today.slice(0, 4), selectedYear, ...transactions.filter(t => t.type === 'Dividend' && t.date <= today).map(t => t.date.slice(0, 4))])].sort().reverse().map(year => <option key={year}>{year}</option>)}</select></label>}
      </div>
      {view === 'calendar' ? <>
      <DividendCalendar
        month={calendarMonth}
        onMonthChange={setCalendarMonth}
        today={today}
        positions={positions}
        transactions={transactions}
        symbols={d.bySymbol}
        onSelect={(id) => setSelectedDividend(transactions.find((transaction) => transaction.id === id) ?? null)}
      />

      </> : <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <KpiCard label={`${selectedYear} received dividends`} value={usd(yearReceived)} sub="Posted payments · includes reinvestments" icon={<DollarSign size={18}/>} tile="green" valueClass="text-pos"/>
        <KpiCard label="Monthly average" value={usd(d.monthlyAverage)} sub="Trailing 12 months" icon={<TrendingUp size={18}/>} tile="blue"/>
        <KpiCard label="Est. annual income" value={usd(d.estAnnual)} sub="Current holdings · forward run rate" icon={<Target size={18}/>} tile="purple"/>
        <KpiCard label="Est. monthly income" value={usd(d.estMonthly)} sub="Current annual run rate ÷ 12" icon={<Calendar size={18}/>} tile="orange"/>
        <KpiCard label="Distribution yield" value={pct(d.distributionYield * 100)} sub="Income ÷ current market value" icon={<LineChart size={18}/>} tile="teal"/>
      </div>
      <p className="mt-3 text-xs text-faint">Received income comes from posted transactions. Projections use current holdings and are estimates.</p>
      {(d.unassignedTrailing12m !== 0 || d.unassignedAvailable !== 0) && (
        <div className="mt-4 rounded-lg border border-[#3a2a12] bg-[#241a0c]/60 p-3 text-xs text-[#e7c88f]">
          Unassigned dividend transactions: {usd(d.unassignedTrailing12m)} received in the trailing 12 months and {usd(d.unassignedAvailable)} in available history. These are included in headline received income but excluded from symbol yields and run-rate estimates.
        </div>
      )}



      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <div className="card">
          <div className="mb-1 flex items-center gap-2 text-lg font-semibold">{selectedYear} Received Dividends <SourceBadge source="csv" label="PDF / CSV / API records"/></div>
          <div className="mb-4 text-xs text-faint">Posted dividends by month for the selected year, including assigned and unassigned payments.</div>
          <div className="h-[280px]"><WhenVisible><PositiveBars key={`history-${lastSyncAt}`} data={historicalData} xKey="label" yKey="amount" height={280} color="#34d17d" /></WhenVisible></div>
        </div>
        <div className="card">
          <div className="mb-1 flex items-center gap-2 text-lg font-semibold">Projected Next 12 Months <SourceBadge source="estimated"/></div>
          <div className="mb-4 text-xs text-faint">Estimated forward income distributed using prior payment timing and today’s shares. This is a forecast, not received cash.</div>
          <div className="h-[280px]"><WhenVisible><PositiveBars key={`forecast-${lastSyncAt}`} data={futureData} xKey="label" yKey="amount" height={280} /></WhenVisible></div>
        </div>
      </div>

      <div className="card mt-6 overflow-x-auto p-0">
        <div className="p-5 pb-0 text-lg font-semibold">Dividends by Symbol</div>
        <table className="mt-3 w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-y border-border-soft text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">Symbol</th>
              <th className="px-4 py-3 font-medium">Cadence</th>
              <th className="px-4 py-3 text-right font-medium">T12M</th>
              <th className="px-4 py-3 text-right font-medium">Available History</th>
              <th className="px-4 py-3 text-right font-medium">Est. YoC %</th>
              <th className="px-4 py-3 text-right font-medium">Dist. Yield %</th>
              <th className="px-4 py-3 text-right font-medium">Forward / Run Rate</th>
              <th className="px-4 py-3 font-medium">Estimate Source</th>
              <th className="px-4 py-3 font-medium">Confidence</th>
              <th className="px-4 py-3 text-right font-medium">Payments (12M)</th>
              <th className="px-4 py-3 text-right font-medium">Avg Payment</th>
              <th className="px-4 py-3 font-medium">Last Payment</th>
            </tr>
          </thead>
          <tbody>
            {d.bySymbol.map((s) => (
              <SymbolRow key={s.symbol} s={s} />
            ))}
            {(d.unassignedTrailing12m !== 0 || d.unassignedAvailable !== 0) && (
              <tr className="border-b border-[#3a2a12] bg-[#241a0c]/30 text-[#e7c88f]">
                <td className="px-4 py-3 font-semibold">Unassigned</td>
                <td className="px-4 py-3 text-xs">Missing symbol</td>
                <td className="num px-4 py-3 text-right">{usd(d.unassignedTrailing12m)}</td>
                <td className="num px-4 py-3 text-right">{usd(d.unassignedAvailable)}</td>
                <td className="px-4 py-3 text-right">—</td>
                <td className="px-4 py-3 text-right">—</td>
                <td className="px-4 py-3">—</td>
                <td className="px-4 py-3 text-right">—</td>
                <td className="px-4 py-3 text-right">—</td>
                <td className="px-4 py-3 text-right">—</td>
                <td className="px-4 py-3 text-right">—</td>
                <td className="px-4 py-3">—</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <details className="card mt-5 p-0">
        <summary className="cursor-pointer p-4 text-sm font-semibold">Income sources, coverage & yield details</summary>
        <div className="border-t border-border-soft p-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="Trailing 12M received" value={usd(d.trailing12m)} sub={`${d.monthsActive}/12 months active`} icon={<DollarSign size={16}/>} tile="green"/>
            <KpiCard label="Available-history received" value={usd(d.availableIncome)} sub={d.availableHistoryStart ? `Since ${shortDate(d.availableHistoryStart)}` : 'No payment history'} icon={<Landmark size={16}/>} tile="teal"/>
            <KpiCard label="Historical dividend symbols" value={intfmt(d.dividendSymbols)} sub={`${intfmt(d.totalPayments)} posted payments`} icon={<Layers size={16}/>} tile="purple"/>
            <KpiCard label="Yield on cost" value={pct(d.yieldOnCost * 100)} sub={`${d.symbolCount} current paying symbols`} icon={<Percent size={16}/>} tile="blue"/>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">The annual estimate combines {usd(d.schwabForwardIncome)} from Schwab forward fundamentals and {usd(d.historicalEstimateIncome)} from historical fallbacks. Schwab forward data covers {pct(d.forwardCoverage * 100)} of current dividend-paying value. Interest is excluded. Compare the same account and year in Schwab.</p>
        </div>
      </details>
      </>}
      <TransactionDrawer txn={selectedDividend} onClose={() => setSelectedDividend(null)} />
    </div>
  )
}


const DAY_LIMIT = 3 // payments listed per calendar day before "+N more"

function DividendCalendar({ month, onMonthChange, today, positions, transactions, symbols, onSelect }: {
  month: string
  onMonthChange: (month: string) => void
  today: string
  positions: ReturnType<typeof useScoped>['positions']
  transactions: ReturnType<typeof useScoped>['transactions']
  symbols: SymbolDividend[]
  onSelect: (transactionId: string) => void
}) {
  const { accounts } = useScoped()
  const [openDays, setOpenDays] = useState<ReadonlySet<string>>(new Set())
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Account'
  const model = useMemo(() => buildDividendCalendar(positions, transactions, symbols, month, today), [month, positions, symbols, today, transactions])

  // Weekly payers put dozens of payments on one day. Show the day's total and its
  // largest payments; the rest open in place.
  const dayEvents = useMemo(() => new Map([...model.byDate].map(([date, events]) => [date, [...events].sort((a, b) => b.amount - a.amount)])), [model])
  const toggleDay = (date: string) => setOpenDays((days) => { const next = new Set(days); if (!next.delete(date)) next.add(date); return next })

  const moveMonth = (amount: number) => {
    const [year, monthNumber] = month.split('-').map(Number)
    const next = new Date(year, monthNumber - 1 + amount, 1)
    onMonthChange(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`)
  }
  const label = new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const cells = Array.from({ length: model.firstWeekday + model.daysInMonth }, (_, index) => index < model.firstWeekday ? null : index - model.firstWeekday + 1)
  while (cells.length % 7) cells.push(null)
  const eventTone = { cash: 'border-pos/25 bg-pos/10 text-pos', drip: 'border-[#5aa2ff]/25 bg-[#5aa2ff]/10 text-[#7fb5ff]', scheduled: 'border-[#c7a96b]/25 bg-[#c7a96b]/10 text-[#e1c887]' }

  return <section className="card overflow-hidden p-0">
    <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
      <div><h2 className="text-lg font-semibold">Monthly Dividend Income</h2><p className="mt-1 text-xs text-faint">Posted payments through today, plus estimates from your current shares. A ~ marks an estimated date.</p></div>
      <div className="flex items-center gap-2"><button aria-label="Previous dividend month" onClick={() => moveMonth(-1)} className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted hover:text-ink"><ChevronLeft size={16}/></button><div className="min-w-36 text-center text-sm font-semibold">{label}</div><button aria-label="Next dividend month" onClick={() => moveMonth(1)} className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted hover:text-ink"><ChevronRight size={16}/></button></div>
    </div>
    <div className="grid border-y border-border-soft sm:grid-cols-2">
      <div className="p-5 sm:border-r sm:border-border-soft"><div className="text-xs text-muted">Received dividends · {label}</div><div className="num mt-1 text-2xl font-semibold text-pos">{usd(model.receivedTotal)}</div><p className="mt-1 text-xs text-muted">{usd(model.cashTotal)} cash · {usd(model.dripTotal)} reinvested</p></div>
      <div className="p-5"><div className="text-xs text-muted">Est. remaining dividends · {label}</div><div className="num mt-1 text-2xl font-semibold text-[#e1c887]">{usd(model.scheduledTotal)}</div><p className="mt-1 text-xs text-muted">Our estimate from saved holdings and payment history; may differ from Schwab.</p></div>
    </div>
    <div className="flex flex-wrap gap-4 px-5 py-3 text-[11px] text-muted"><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-pos"/>Cash received</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#5aa2ff]"/>DRIP received</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#c7a96b]"/>Est. remaining</span></div>
    <div className="overflow-x-auto px-3 pb-4 sm:px-5"><div className="min-w-[720px]"><div className="grid grid-cols-7 border-l border-t border-border-soft">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day) => <div key={day} className="border-b border-r border-border-soft bg-surface-2/40 px-2 py-2 text-[10px] font-semibold uppercase tracking-wider text-faint">{day}</div>)}</div><div className="grid grid-cols-7 border-l border-border-soft">{cells.map((day, index) => { const date = day ? `${month}-${String(day).padStart(2, '0')}` : ''; const events = date ? dayEvents.get(date) ?? [] : []; const shown = openDays.has(date) ? events : events.slice(0, DAY_LIMIT); const hidden = events.length - shown.length; return <div key={index} className={clsx('min-h-28 border-b border-r border-border-soft p-2', date === today && 'bg-[#c7a96b]/[.04]')}><div className={clsx('text-xs', date === today ? 'font-bold text-brand' : 'text-muted')}>{day}</div>{events.length > 1 && <div className="num mt-1 text-xs font-semibold" title={`${events.length} payments`}>{usd(events.reduce((sum, event) => sum + event.amount, 0))}</div>}<div className="mt-1 space-y-1">{shown.map((event, eventIndex) => <button key={`${event.symbol}-${event.kind}-${eventIndex}`} onClick={() => event.transactionId && onSelect(event.transactionId)} disabled={!event.transactionId} title={`${event.kind === 'scheduled' ? event.dateSource === 'broker' ? 'Schwab payment date · estimated amount · ' : 'Estimated from payment history · ' : ''}${event.symbol} · ${usd(event.amount)}${event.symbol === 'Unassigned' ? ' · click to assign' : ''}`} className={clsx('block w-full truncate rounded-md border px-1.5 py-1 text-left text-[10px]', eventTone[event.kind], event.estimated && 'border-dashed', event.transactionId && 'hover:brightness-125')}><span className="font-semibold">{event.dateSource === 'history' ? '~' : ''}{event.symbol}</span> · {usd(event.amount)}</button>)}{events.length > DAY_LIMIT && <button onClick={() => toggleDay(date)} aria-expanded={hidden === 0} className="w-full rounded-md px-1.5 py-1 text-left text-[10px] font-semibold text-brand hover:bg-surface-2">{hidden > 0 ? `+${hidden} more` : 'Show fewer'}</button>}</div></div> })}</div></div></div>
    {model.received.length > 0 && <details className="border-t border-border-soft p-5"><summary className="cursor-pointer text-sm font-semibold">Received payments · {model.received.length} record{model.received.length === 1 ? '' : 's'}</summary><p className="mt-2 text-xs text-faint">Posted dates and amounts from saved transactions. Select a payment to check its account, source, or classification.</p><div className="mt-3 max-h-72 overflow-auto">{[...model.received].sort((a, b) => b.date!.localeCompare(a.date!)).map((event) => <button key={event.transactionId} onClick={() => onSelect(event.transactionId!)} className="flex w-full items-center justify-between gap-3 border-t border-border-soft py-3 text-left text-xs"><span><strong>{event.symbol}</strong><span className="ml-2 text-muted">{shortDate(event.date!)} · {accountName(event.accountId)} · {event.kind === 'drip' ? 'Reinvested' : event.amount < 0 ? 'Correction' : 'Cash'}</span></span><span className="num">{usd(event.amount)}</span></button>)}</div></details>}
    {model.pending.length > 0 && <details className="border-t border-border-soft p-5"><summary className="cursor-pointer text-sm font-semibold">Estimated this month, date pending · {model.pending.length} holding{model.pending.length === 1 ? '' : 's'}</summary><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{model.pending.map((event) => <div key={`${event.accountId}-${event.symbol}`} className="flex items-center justify-between gap-3 rounded-lg border border-border-soft bg-surface-2/35 px-3 py-2 text-xs"><span><strong>{event.symbol}</strong><span className="ml-1 text-faint">· {event.cadence} · {accountName(event.accountId)}</span></span><span className="num text-[#e1c887]">{usd(event.amount)} estimated</span></div>)}</div></details>}
  </section>
}

function SymbolRow({ s }: { s: SymbolDividend }) {
  const { transactions, accounts } = useScoped()
  const [open, setOpen] = useState(false)
  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ''
  const asOf = todayISO()
  const payments = useMemo(
    () => !open ? [] :
      transactions
        .filter((t) => t.type === 'Dividend' && t.date <= asOf && normTicker(t.symbol ?? '') === s.symbol)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    [open, transactions, s.symbol, asOf],
  )

  return (
    <>
      <tr
        onClick={() => setOpen((o) => !o)}
        className="cursor-pointer border-b border-border-soft hover:bg-surface-2/40"
      >
        <td className="px-4 py-3">
          <span className="flex items-center gap-2 font-semibold">
            <ChevronRight size={14} className={clsx('transition-transform', open && 'rotate-90')} />
            {s.symbol}
          </span>
        </td>
        <td className="px-4 py-3">
          <span className="rounded-md bg-[#10233f] px-2 py-0.5 text-xs font-medium text-[#5aa2ff]">{s.cadence}</span>
        </td>
        <td className="num px-4 py-3 text-right">{usd(s.ttm)}</td>
        <td className="num px-4 py-3 text-right text-muted">{usd(s.availableIncome)}</td>
        <td className="num px-4 py-3 text-right text-pos">{pct(s.yoc * 100)}</td>
        <td className="num px-4 py-3 text-right text-pos">{pct(s.distributionYield * 100)}</td>
        <td className="num px-4 py-3 text-right">{usd(s.projAnnual)}</td>
        <td className="px-4 py-3"><span className={clsx('rounded-md px-2 py-0.5 text-xs font-medium', s.estimateSource === 'Schwab forward' ? 'bg-pos/10 text-pos' : 'bg-[#38240f] text-[#e7c88f]')}>{s.estimateSource}</span></td>
        <td className="px-4 py-3"><span title={s.confidenceReason} className={clsx('rounded-md px-2 py-0.5 text-xs font-medium', s.confidence === 'High' ? 'bg-pos/10 text-pos' : s.confidence === 'Medium' ? 'bg-[#38240f] text-[#e7c88f]' : 'bg-neg/10 text-neg')}>{s.confidence}</span></td>
        <td className="num px-4 py-3 text-right text-muted">{s.payments12m}</td>
        <td className="num px-4 py-3 text-right">{usd(s.avgPayment)}</td>
        <td className="px-4 py-3 text-muted">{s.lastPayment ? shortDate(s.lastPayment) : '—'}</td>
      </tr>
      {open && (
        <tr className="border-b border-border-soft bg-bg/40">
          <td colSpan={12} className="px-4 py-4">
            <div className="mb-2 text-xs text-faint">
              {payments.length} dividend payment{payments.length === 1 ? '' : 's'} for {s.symbol}
            </div>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-border-soft">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface">
                  <tr className="text-left text-xs text-muted">
                    <th className="px-4 py-2 font-medium">Date</th>
                    <th className="px-4 py-2 font-medium">Type</th>
                    <th className="px-4 py-2 font-medium">Account</th>
                    <th className="px-4 py-2 font-medium">Description</th>
                    <th className="px-4 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.slice(0, 200).map((t) => (
                    <tr key={t.id} className="border-t border-border-soft">
                      <td className="whitespace-nowrap px-4 py-2 text-muted">{shortDate(t.date)}</td>
                      <td className="px-4 py-2">
                        <span className="rounded-md bg-[#123024] px-2 py-0.5 text-xs font-medium text-[#3fd88a]">{/REINVEST|DRIP/i.test(t.description) ? 'Reinvested Dividend' : t.amount < 0 ? 'Dividend Correction' : 'Cash Dividend'}</span>
                      </td>
                      <td className="px-4 py-2 text-xs text-muted">{accName(t.accountId)}</td>
                      <td className="max-w-[320px] truncate px-4 py-2 text-muted">{t.description}</td>
                      <td className="num px-4 py-2 text-right text-pos">{usd(t.amount, { sign: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

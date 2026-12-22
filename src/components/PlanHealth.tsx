import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowUpRight, CheckCircle2, ChevronDown, CircleDollarSign, Database, Gauge, PiggyBank, Settings2, ShieldAlert, Sparkles, Target } from 'lucide-react'
import { bucketStats } from '../lib/buckets'
import { dividendStats, portfolioSummary } from '../lib/calc'
import { dateRangeStart } from '../lib/date-range'
import { pct, posNeg, relTime, usd } from '../lib/format'
import { computeTwr, flowsByDate, seriesForScope, sliceFrom, coveredSeries } from '../lib/twr'
import { statementHistory, statementTwr, flowContext } from '../lib/statement-history'
import { incomeAndRealizedGains } from '../lib/income-performance'
const IncomeDetails=lazy(()=>import('./IncomeDetails'))
import { EquityGrowth } from './EquityGrowth'
import { equityGrowth } from '../lib/equity-growth'
import { brokerageDate } from '../lib/balance-snapshots'
import { DEFAULT_INCOME_PLAN, useInternalTransferIds, useScoped, useStore } from '../lib/store'
import type { Account, IncomePlan, Transaction } from '../lib/types'
import { averagePortfolioSpending, spendingExclusionKey } from '../lib/spending'
import { isClosingSale } from '../lib/transaction-review'
import clsx from 'clsx'

const localToday = () => {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

type Action = { tone: 'danger' | 'warn' | 'good'; title: string; detail: string; to: string }

export function PlanHealth() {
  const { data, setIncomePlan, dateRange } = useStore()
  const internalIds = useInternalTransferIds()
  const { positions, accounts, transactions, scope, lastSyncAt } = useScoped()
  const [editing, setEditing] = useState(false)
  const [incomeOpen,setIncomeOpen] = useState(false)
  const [audit, setAudit] = useState<'income' | 'w2' | 'spending' | 'cash' | 'stress' | null>(null)
  const plan = data.incomePlan ?? DEFAULT_INCOME_PLAN

  const model = useMemo(() => {
    const summary = portfolioSummary(positions, accounts, scope, transactions)
    const dividends = dividendStats(positions, transactions, localToday())
    const observedSpending = averagePortfolioSpending(transactions, localToday(), data.spendingExclusions, internalIds)
    const buckets = bucketStats(positions, transactions, dividends)
    const afterTaxAnnual = dividends.estAnnual * (1 - plan.estimatedTaxRate / 100)
    const afterTaxMonthly = afterTaxAnnual / 12
    const carryingCostsMonthly = observedSpending ? (observedSpending.marginInterest + observedSpending.fees) / observedSpending.months : 0
    const spendableMonthly = afterTaxMonthly - carryingCostsMonthly
    const stressedMonthly = afterTaxMonthly * (1 - plan.distributionCutPct / 100) - carryingCostsMonthly
    const w2Coverage = plan.annualW2Target > 0 ? spendableMonthly * 12 / plan.annualW2Target : null
    const spendingCoverage = plan.monthlySpending > 0 ? spendableMonthly / plan.monthlySpending : null
    const cashRunway = plan.monthlySpending > 0 ? Math.max(0, summary.availableCash) / plan.monthlySpending : null
    const largest = positions.reduce((best, position) => {
      const value = Math.abs(position.shares * position.lastPrice)
      return value > best.value ? { symbol: position.symbol, value } : best
    }, { symbol: '', value: 0 })
    const concentration = summary.gross > 0 ? largest.value / summary.gross : 0
    const highRiskWeight = buckets.buckets['High Yield'].weight + buckets.buckets.Leveraged.weight
    const unassigned = transactions.filter((transaction) => transaction.type === 'Dividend' && !transaction.symbol).length
    const uncategorized = transactions.filter((transaction) => transaction.type === 'Other').length
    const missingPl = transactions.filter((transaction) => isClosingSale(transaction) && transaction.pl == null).length
    const pendingRolls = (data.hedgeRolls ?? []).filter((roll) => !['closed', 'rolled'].includes(roll.status)).length
    const syncedDate = lastSyncAt.slice(0, 10)
    const stale = !syncedDate || syncedDate < localToday()
    const actions: Action[] = []
    if (!plan.annualW2Target || !plan.monthlySpending) actions.push({ tone: 'warn', title: 'Finish income-plan assumptions', detail: 'Enter your W-2 target and monthly spending so coverage has a meaningful goal.', to: '#plan-settings' })
    if (stale) actions.push({ tone: 'warn', title: 'Refresh portfolio data', detail: `The last portfolio sync was ${relTime(lastSyncAt)}.`, to: '/connections' })
    if (unassigned) actions.push({ tone: 'warn', title: `Assign ${unassigned} dividend payment${unassigned === 1 ? '' : 's'}`, detail: 'Missing symbols reduce the accuracy of payer-level projections.', to: '/dividends' })
    if (uncategorized) actions.push({ tone: 'warn', title: `Review ${uncategorized} uncategorized transaction${uncategorized === 1 ? '' : 's'}`, detail: 'Cash flow and return calculations depend on transaction type.', to: '/transactions' })
    if (missingPl) actions.push({ tone: 'warn', title: `Complete P/L for ${missingPl} sale${missingPl === 1 ? '' : 's'}`, detail: 'No usable purchase cost was available for these sales.', to: '/transactions' })
    if (summary.equityPct * 100 < plan.marginEquityAlertPct) actions.push({ tone: 'danger', title: `Margin equity is below ${pct(plan.marginEquityAlertPct)}`, detail: `${pct(summary.equityPct * 100)} of gross assets are owned after margin debt.`, to: '/protection' })
    if (concentration * 100 > plan.concentrationAlertPct) actions.push({ tone: 'warn', title: `Review ${largest.symbol} concentration`, detail: `${pct(concentration * 100)} of gross portfolio value is in one position.`, to: '/positions' })
    // During accumulation, income coverage is progress toward independence,
    // not an immediate failure condition while wages fund purchases.
    if (highRiskWeight > .5) actions.push({ tone: 'warn', title: 'Review income concentration', detail: `${pct(highRiskWeight * 100)} is classified as High Yield or Leveraged.`, to: '/allocation' })
    if (pendingRolls) actions.push({ tone: 'warn', title: `Review ${pendingRolls} protective-put item${pendingRolls === 1 ? '' : 's'}`, detail: 'Confirm current order status and the next required roll step.', to: '/allocation' })
    if (!actions.length) actions.push({ tone: 'good', title: 'No immediate data issues', detail: 'Your plan inputs and portfolio records pass the current checks.', to: '/month-close' })
    const priority = { danger: 0, warn: 1, good: 2 }
    actions.sort((a, b) => priority[a.tone] - priority[b.tone])
    return { summary, dividends, observedSpending, afterTaxMonthly, carryingCostsMonthly, spendableMonthly, stressedMonthly, w2Coverage, spendingCoverage, cashRunway, unassigned, uncategorized, missingPl, actions }
  }, [accounts, data.hedgeRolls, data.spendingExclusions, internalIds, lastSyncAt, plan, positions, scope, transactions])

  // Time-weighted return over the window chosen in the header. The label states
  // the span actually measured, which is shorter than the selected range when
  // history does not reach back that far.
  // Recorded months (statements + saved balances) are the authority: they carry
  // deposits and withdrawals as Schwab reported them. The price-history series
  // is only a fallback when no measurable month exists.
  const recorded = useMemo(() => statementHistory(data.historicalBalances ?? [], accounts, scope, data.balanceSnapshots, data.accountOpenMonths), [data.historicalBalances, data.balanceSnapshots, data.accountOpenMonths, accounts, scope])
  const growth = useMemo(() => equityGrowth(recorded, transactions, accounts, dateRangeStart(dateRange, brokerageDate()).slice(0, 7), brokerageDate(), data.statementTransactions), [recorded, transactions, accounts, dateRange, data.statementTransactions])
  const performance = useMemo(() => {
    const cutoff = dateRangeStart(dateRange, localToday())
    const monthLabelShort = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    const fromStatements = statementTwr(recorded, cutoff ? cutoff.slice(0, 7) : '', flowContext(transactions))
    if (fromStatements.ok) return { ok: true, twrPct: fromStatements.twrPct, label: `since ${monthLabelShort(fromStatements.startMonth)}`, basis: fromStatements.estimated ? 'Statements + saved balances' : 'Statements' }
    const result = computeTwr(sliceFrom(coveredSeries(seriesForScope(data.twr, scope), transactions), cutoff), flowsByDate(transactions))
    const label = !result.ok
      ? ''
      : dateRange === 'all' || result.startDate > cutoff
        ? `since ${new Date(`${result.startDate}T00:00:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`
        : dateRange === '365'
          ? 'last 12 months'
          : `last ${dateRange} days`
    return { ok: result.ok, twrPct: result.twrPct, label, basis: 'Price history estimate' }
  }, [data.twr, dateRange, scope, transactions, recorded])


  const earnings = useMemo(() => incomeAndRealizedGains(transactions, dateRangeStart(dateRange, localToday()), localToday()), [transactions, dateRange])

  const configured = plan.annualW2Target > 0 && plan.monthlySpending > 0
  const headline = !configured
    ? 'Add two targets to turn portfolio income into a measurable replacement plan.'
    : model.spendingCoverage != null && model.spendingCoverage >= 1
      ? `Estimated after-tax dividends cover ${pct(model.spendingCoverage * 100)} of monthly spending.`
      : `Spendable portfolio income covers ${pct((model.spendingCoverage ?? 0) * 100)} of monthly spending; the remaining gap is ${usd(Math.max(0, plan.monthlySpending - model.spendableMonthly))} per month.`

  return <section className="mb-6 overflow-hidden rounded-[24px] border border-[#c7a96b]/20 bg-[linear-gradient(135deg,#171a20_0%,#10151d_65%,#1d180d_100%)] shadow-[0_24px_80px_rgba(0,0,0,.22)]">
    <div className="p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.18em] text-[#d8bd7a]"><Target size={13}/> Your path to income independence</div><p className="mt-2 text-xs text-faint">Portfolio data synced {relTime(lastSyncAt)}</p></div>
        <button id="plan-settings" onClick={() => setEditing((value) => !value)} className="flex items-center gap-2 rounded-xl border border-[#c7a96b]/25 bg-[#c7a96b]/5 px-3.5 py-2 text-sm text-[#e1c887] hover:bg-[#c7a96b]/10"><Settings2 size={15}/> Plan assumptions <ChevronDown size={14} className={clsx('transition-transform', editing && 'rotate-180')}/></button>
      </div>
      <div className="mt-5 grid grid-cols-2 overflow-hidden rounded-2xl border border-white/[.07] bg-black/15 sm:grid-cols-4 lg:grid-cols-5">
        <SnapshotMetric label="Net portfolio equity" value={usd(model.summary.net)} source={data.source==='live'?'Schwab reported':data.source==='sample'?'Sample data':'Imported balances'}/>
        <SnapshotMetric label="Gross portfolio value" value={usd(model.summary.gross)} source={data.source==='live'?'Schwab reported':data.source==='sample'?'Sample data':'Imported balances'}/>
        <SnapshotMetric label="Today’s change" value={usd(model.summary.dayChange, { sign: true })} source="Calculated" valueClass={model.summary.dayChange >= 0 ? 'text-pos' : 'text-neg'}/>
        <SnapshotMetric label="Margin used" value={usd(model.summary.marginUsed)} source={data.source==='live'?'Schwab reported':data.source==='sample'?'Sample data':'Imported balances'} valueClass={model.summary.marginUsed > 0 ? 'text-[#f0a94a]' : undefined}/>
        <SnapshotMetric
          label="Income + Realized Gains"
          value={usd(earnings.gross, { sign: true })}
          sub={performance.ok ? `TWR ${pct(performance.twrPct * 100, { sign: true })} · ${performance.label}` : 'TWR unavailable'}
          source={`${earnings.missingPl ? 'Partial' : earnings.estimated ? 'Estimated' : 'Recorded'} · selected period`}
          valueClass={posNeg(earnings.gross)}
          title={`Recorded dividends + interest + realized gains − realized losses for the selected period, before margin interest, fees, and taxes. Excludes unrealized gains and losses. TWR source: ${performance.basis}.`}
          className="col-span-2 border-white/[.06] sm:col-span-4 sm:border-t lg:col-span-1 lg:border-t-0"
        />
      </div>
      {model.actions[0]&&<Link to={model.actions[0].to} onClick={()=>{if(model.actions[0].to.startsWith('#'))setEditing(true)}} className="mt-4 flex items-center gap-3 rounded-xl border border-brand/20 bg-brand/5 p-3 text-sm hover:bg-brand/10"><span className={model.actions[0].tone==='danger'?'text-neg':'text-brand'}>{model.actions[0].tone==='good'?<CheckCircle2 size={18}/>:<AlertTriangle size={18}/>}</span><span className="min-w-0 flex-1"><span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">Your next step</span><span className="mt-0.5 block font-medium">{model.actions[0].title}</span></span><ArrowUpRight size={16} className="shrink-0 text-brand"/></Link>}
      <EquityGrowth result={growth} sample={data.source === 'sample'}/>
      <details className="mt-4 rounded-xl border border-white/[.07] p-4" open={incomeOpen} onToggle={e=>setIncomeOpen(e.currentTarget.open)}><summary className="cursor-pointer text-sm font-medium">Income breakdown & performance details <span className="num ml-2 text-muted">{usd(earnings.net,{sign:true})} net this period</span></summary>{incomeOpen&&<>
      <div className="mt-3 rounded-xl bg-white/[.03] p-4 text-sm">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-muted">
          <span>Dividends <span className="num text-ink">{usd(earnings.dividends)}</span></span>
          <span>Interest received <span className="num text-ink">{usd(earnings.interest)}</span></span>
          <span>Realized gains / losses <span className={clsx('num', posNeg(earnings.realized))}>{usd(earnings.realized, { sign: true })}</span></span>
          <span>Margin interest <span className="num text-ink">{usd(-earnings.marginInterest, { sign: true })}</span></span>
          <span>Fees <span className="num text-ink">{usd(-earnings.fees, { sign: true })}</span></span>
        </div>
        <p className="mt-3 font-medium">Net after margin interest &amp; fees <span className={clsx('num', posNeg(earnings.net))}>{usd(earnings.net, { sign: true })}</span> <span className="text-xs font-normal text-muted">· before taxes</span></p>
        <p className="mt-2 text-xs text-faint">Selected period · recorded transactions only. Excludes unrealized gains and losses. Distributions may include return of capital.</p>
        {earnings.estimated && <p className="mt-2 text-xs text-muted">Includes estimated realized P/L.</p>}
        {earnings.missingPl > 0 && <p className="mt-2 text-xs text-[#f0a94a]">Partial result: {earnings.missingPl} closing sale(s) lack realized P/L. <Link to="/transactions" className="underline">Review transactions</Link>.</p>}
      </div>
      <Suspense fallback={<p role="status" className="py-5 text-sm text-muted">Loading income details…</p>}><IncomeDetails/></Suspense>
      </>}</details>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted">{headline}</p>{!configured && !editing && <button onClick={() => setEditing(true)} className="rounded-xl border border-brand/25 bg-brand/5 px-3 py-1.5 text-xs font-medium text-brand hover:bg-brand/10">Set targets</button>}</div>
      {editing && <PlanInputs plan={plan} observedSpending={model.observedSpending} onChange={setIncomePlan}/>}
      <div className="mt-4 grid grid-cols-2 gap-3 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none">
        <HealthMetric active={audit === 'income'} onClick={() => setAudit(audit === 'income' ? null : 'income')} icon={<CircleDollarSign size={17}/>} label="Spendable income" value={`${usd(model.spendableMonthly)}/mo`} source="Estimated" note="After tax, margin interest, and fees" tone="green"/>
        {/* A figure without its target says nothing, so it appears once the target is set. */}
        {model.w2Coverage != null && <HealthMetric active={audit === 'w2'} onClick={() => setAudit(audit === 'w2' ? null : 'w2')} icon={<Target size={17}/>} label="W-2 income replaced" value={pct(model.w2Coverage * 100)} source="Calculated" note={`${usd(plan.annualW2Target)}/yr target`} tone="blue"/>}
        {model.spendingCoverage != null && <HealthMetric active={audit === 'spending'} onClick={() => setAudit(audit === 'spending' ? null : 'spending')} icon={<Gauge size={17}/>} label="Spending covered" value={pct(model.spendingCoverage * 100)} source="Calculated" note={`${usd(plan.monthlySpending)}/mo plan`} tone="purple"/>}
        {model.cashRunway != null && <HealthMetric active={audit === 'cash'} onClick={() => setAudit(audit === 'cash' ? null : 'cash')} icon={<PiggyBank size={17}/>} label="Cash runway" value={`${model.cashRunway.toFixed(1)} mo`} source="Schwab + calculated" note={`${usd(model.summary.availableCash)} available cash`} tone="orange"/>}
        <HealthMetric active={audit === 'stress'} onClick={() => setAudit(audit === 'stress' ? null : 'stress')} icon={<ShieldAlert size={17}/>} label={`If distributions fall ${pct(plan.distributionCutPct, { digits: 0 })}`} value={`${usd(model.stressedMonthly)}/mo`} source="Stress test" note="After estimated tax and distribution cut" tone="red"/>
      </div>
      {audit && <MetricAudit kind={audit} plan={plan} model={model} accounts={accounts} transactions={transactions} exclusions={data.spendingExclusions ?? []}/>}
    </div>
    <details className="border-t border-white/[.06]"><summary className="cursor-pointer px-5 py-4 text-sm font-medium text-muted sm:px-7">All next steps ({model.actions.length}) & data sources</summary><div className="grid lg:grid-cols-[1.15fr_.85fr]">
      <div className="p-5 sm:p-7 lg:border-r lg:border-white/[.06]"><div className="flex items-center justify-between"><h2 className="font-semibold">What needs attention</h2><span className="text-xs text-faint">Highest priority first</span></div><div className="mt-3 space-y-2">{model.actions.map((action) => <Link key={action.title} to={action.to} onClick={() => action.to.startsWith('#') && setEditing(true)} className="group flex items-start gap-3 rounded-xl border border-white/[.06] bg-black/10 p-3 hover:bg-white/[.035]">{action.tone === 'good' ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-pos"/> : <AlertTriangle size={17} className={clsx('mt-0.5 shrink-0', action.tone === 'danger' ? 'text-neg' : 'text-[#e1c887]')}/>}<span className="min-w-0 flex-1"><span className="block text-sm font-medium">{action.title}</span><span className="mt-0.5 block text-xs text-faint">{action.detail}</span></span><ArrowUpRight size={14} className="mt-0.5 shrink-0 text-faint group-hover:text-brand"/></Link>)}</div></div>
      <div className="p-5 sm:p-7"><div className="flex items-center gap-2"><Database size={16} className="text-[#5aa2ff]"/><h2 className="font-semibold">Can I trust this view?</h2></div><div className="mt-4 space-y-3 text-xs"><TrustRow label="Portfolio value and cash" value={data.source === 'live' ? 'Schwab reported' : data.source === 'imported' ? 'CSV imported' : 'Sample data'} good={data.source === 'live'}/><TrustRow label="Annual dividend run rate" value={`${pct(model.dividends.forwardCoverage * 100)} Schwab coverage`} good={model.dividends.forwardCoverage >= .8}/><TrustRow label="Unassigned dividends" value={String(model.unassigned)} good={!model.unassigned}/><TrustRow label="Uncategorized transactions" value={String(model.uncategorized)} good={!model.uncategorized}/><TrustRow label="Sales missing cost basis" value={String(model.missingPl)} good={!model.missingPl}/></div><div className="mt-5 rounded-xl border border-white/[.06] bg-black/10 p-3 text-xs leading-5 text-faint">Reported values come directly from the connected source. Calculated values combine reported records. Estimated values depend on the assumptions above and may differ from taxes or future distributions. Spending coverage tracks progress toward income independence; it is not a requirement while you are still accumulating.</div></div>
    </div></details>
  </section>
}

function PlanInputs({ plan, observedSpending, onChange }: { plan: IncomePlan; observedSpending: ReturnType<typeof averagePortfolioSpending>; onChange: (plan: IncomePlan) => void }) {
  const set = (field: keyof IncomePlan, value: number, max = Number.POSITIVE_INFINITY) => onChange({ ...plan, [field]: Math.min(max, Math.max(0, value || 0)) })
  return <div className="mt-5 rounded-2xl border border-white/[.07] bg-black/15 p-4">
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"><PlanField label="Annual W-2 target" prefix="$" value={plan.annualW2Target} onChange={(value) => set('annualW2Target', value, 10_000_000)}/><PlanField label="Monthly spending" prefix="$" value={plan.monthlySpending} onChange={(value) => set('monthlySpending', value, 1_000_000)}/><PlanField label="Estimated tax rate" suffix="%" value={plan.estimatedTaxRate} max={60} onChange={(value) => set('estimatedTaxRate', value, 60)}/><PlanField label="Distribution-cut test" suffix="%" value={plan.distributionCutPct} max={100} onChange={(value) => set('distributionCutPct', value, 100)}/><PlanField label="Cash reserve goal" suffix="months" value={plan.cashReserveMonths} max={60} onChange={(value) => set('cashReserveMonths', value, 60)}/></div>
    <div className="mt-3 grid gap-3 sm:grid-cols-3"><PlanField label="Margin equity alert" suffix="%" value={plan.marginEquityAlertPct} max={100} onChange={(value) => set('marginEquityAlertPct', value, 100)}/><PlanField label="Single-position alert" suffix="%" value={plan.concentrationAlertPct} max={100} onChange={(value) => set('concentrationAlertPct', value, 100)}/><PlanField label="Income coverage alert" suffix="%" value={plan.incomeCoverageAlertPct} max={200} onChange={(value) => set('incomeCoverageAlertPct', value, 200)}/></div>
    {observedSpending && <div className="mt-4 rounded-xl border border-[#5aa2ff]/15 bg-[#5aa2ff]/5 p-4"><div className="flex flex-wrap items-center gap-3"><Sparkles size={16} className="text-[#6aa9ff]"/><div className="min-w-0 flex-1"><div className="text-xs font-medium">Observed portfolio-funded spending: <span className="num text-ink">{usd(observedSpending.monthlyAverage)}/month</span></div><div className="mt-0.5 text-[10px] text-faint">Calculated from {observedSpending.transactionCount} included outflows across {observedSpending.months} complete month{observedSpending.months === 1 ? '' : 's'} ({observedSpending.from}–{observedSpending.to}).</div></div><button onClick={() => set('monthlySpending', observedSpending.monthlyAverage, 1_000_000)} disabled={observedSpending.monthlyAverage <= 0} className="rounded-lg border border-[#5aa2ff]/25 px-3 py-1.5 text-xs font-medium text-[#7fb5ff] enabled:hover:bg-[#5aa2ff]/10 disabled:opacity-40">Use average</button></div><SpendingBreakdown spending={observedSpending}/></div>}
  </div>
}

function SpendingBreakdown({ spending }: { spending: NonNullable<ReturnType<typeof averagePortfolioSpending>> }) {
  const rows = [
    { label: 'Bills & withdrawals', value: spending.livingSpending / spending.months, color: '#5aa2ff', included: true },
    { label: 'Margin interest', value: spending.marginInterest / spending.months, color: '#f0a94a', included: true },
    { label: 'Portfolio fees', value: spending.fees / spending.months, color: '#b18aff', included: true },
    { label: 'Tax withholding', value: spending.taxWithholding / spending.months, color: '#f2607a', included: false },
  ]
  const max = Math.max(...rows.map((row) => row.value), 1)
  return <div className="mt-4 border-t border-[#5aa2ff]/10 pt-3"><div className="mb-2 flex items-center justify-between gap-3"><span className="text-[10px] font-semibold uppercase tracking-wider text-muted">Average monthly outflow breakdown</span><span className="text-[10px] text-faint">Tax shown separately</span></div><div className="space-y-2">{rows.map((row) => <div key={row.label} className="grid grid-cols-[7.5rem_1fr_5.5rem] items-center gap-2 text-[10px]"><span className="truncate text-muted">{row.label}</span><span className="h-2 overflow-hidden rounded-full bg-white/[.05]"><span className="block h-full rounded-full" style={{ width: `${row.value / max * 100}%`, backgroundColor: row.color }}/></span><span className={clsx('num text-right', row.included ? 'text-ink' : 'text-faint')}>{usd(row.value)}/mo</span></div>)}</div><p className="mt-3 text-[10px] text-faint">The suggested spending target includes bills, withdrawals, margin interest, and fees. Tax withholding is visible here but excluded to avoid mixing estimated income tax with recurring spending. Investments and transfers are excluded.</p></div>
}

function PlanField({ label, value, onChange, prefix, suffix, max }: { label: string; value: number; onChange: (value: number) => void; prefix?: string; suffix?: string; max?: number }) {
  return <label className="text-xs text-muted"><span>{label}</span><span className="mt-1 flex items-center rounded-xl border border-border bg-surface-2 px-3 focus-within:border-brand">{prefix && <span className="text-faint">{prefix}</span>}<input type="number" min="0" max={max} value={value || ''} placeholder="0" onChange={(event) => onChange(Number(event.target.value))} className="num min-w-0 flex-1 bg-transparent px-1 py-2.5 text-sm text-ink outline-none"/>{suffix && <span className="text-faint">{suffix}</span>}</span></label>
}

function MetricAudit({ kind, plan, model, accounts, transactions, exclusions }: {
  kind: 'income' | 'w2' | 'spending' | 'cash' | 'stress'
  plan: IncomePlan
  model: {
    dividends: ReturnType<typeof dividendStats>
    observedSpending: ReturnType<typeof averagePortfolioSpending>
    summary: ReturnType<typeof portfolioSummary>
    afterTaxMonthly: number
    carryingCostsMonthly: number
    spendableMonthly: number
    stressedMonthly: number
    w2Coverage: number | null
    spendingCoverage: number | null
    cashRunway: number | null
  }
  accounts: Account[]
  transactions: Transaction[]
  exclusions: string[]
}) {
  const incomeFormula = `${usd(model.dividends.estAnnual)} annual run rate × ${(1 - plan.estimatedTaxRate / 100).toFixed(2)} after-tax factor ÷ 12 − ${usd(model.carryingCostsMonthly)} margin interest and fees = ${usd(model.spendableMonthly)}/month`
  const content = {
    income: { title: 'After-tax dividend calculation', formula: incomeFormula, note: `${pct(model.dividends.forwardCoverage * 100)} of the annual run rate uses Schwab forward fundamentals; the remainder uses payment history.` },
    w2: { title: 'W-2 replacement calculation', formula: plan.annualW2Target ? `${usd(model.spendableMonthly * 12)} spendable annual income ÷ ${usd(plan.annualW2Target)} W-2 target = ${pct((model.w2Coverage ?? 0) * 100)}` : 'Set an annual W-2 target to calculate this percentage.', note: 'Spendable income subtracts estimated tax, margin interest, and portfolio fees.' },
    spending: { title: 'Spending coverage calculation', formula: plan.monthlySpending ? `${usd(model.spendableMonthly)} spendable income ÷ ${usd(plan.monthlySpending)} monthly spending = ${pct((model.spendingCoverage ?? 0) * 100)}` : 'Set monthly spending manually or use the observed portfolio average.', note: model.observedSpending ? `Observed average: ${usd(model.observedSpending.monthlyAverage)}/month across ${model.observedSpending.months} complete months.` : 'There is not yet a complete month of eligible outflow history.' },
    cash: { title: 'Cash runway calculation', formula: plan.monthlySpending ? `${usd(model.summary.availableCash)} available cash ÷ ${usd(plan.monthlySpending)} monthly spending = ${(model.cashRunway ?? 0).toFixed(1)} months` : 'Set monthly spending to calculate cash runway.', note: 'Available cash is reported at the account level and may include unsettled cash.' },
    stress: { title: 'Distribution-cut stress test', formula: `${usd(model.dividends.estAnnual * (1 - plan.estimatedTaxRate / 100) / 12)} after-tax monthly distributions × ${(1 - plan.distributionCutPct / 100).toFixed(2)} remaining after cut − ${usd(model.carryingCostsMonthly)} unchanged margin interest and fees = ${usd(model.stressedMonthly)}/month`, note: 'This is a simple income shock. It does not model price declines, distribution timing, or tax changes.' },
  }[kind]
  const dividendRows = transactions.filter((transaction) => transaction.type === 'Dividend').slice(0, 5)
  const spendingRows = transactions.filter((transaction) => transaction.amount < 0 && ['Withdrawal', 'Bill Payment', 'Interest', 'Fee'].includes(transaction.type) && !exclusions.includes(spendingExclusionKey(transaction))).slice(0, 5)
  return <div className="mt-3 rounded-2xl border border-[#c7a96b]/20 bg-black/20 p-4"><div className="text-sm font-semibold">{content.title}</div><div className="num mt-2 rounded-lg bg-white/[.03] p-3 text-xs leading-5 text-ink">{content.formula}</div><p className="mt-2 text-xs text-faint">{content.note}</p>{kind === 'cash' ? <div className="mt-3 grid gap-2 sm:grid-cols-2">{accounts.map((account) => <div key={account.id} className="flex justify-between rounded-lg border border-white/[.05] px-3 py-2 text-xs"><span className="text-muted">{account.name}</span><span className="num">{usd(account.cash)}</span></div>)}</div> : (kind === 'income' || kind === 'stress') ? <AuditRows title="Recent dividend records" rows={dividendRows}/> : kind === 'spending' ? <AuditRows title="Recent included outflows" rows={spendingRows}/> : null}</div>
}

function AuditRows({ title, rows }: { title: string; rows: Transaction[] }) {
  return <div className="mt-3"><div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-faint">{title}</div>{rows.length ? <div className="divide-y divide-white/[.05] rounded-lg border border-white/[.05]">{rows.map((row) => <div key={row.id} className="grid grid-cols-[5.5rem_1fr_auto] gap-2 px-3 py-2 text-[10px]"><span className="text-faint">{row.date}</span><span className="truncate text-muted">{row.symbol ?? row.description}</span><span className="num">{usd(Math.abs(row.amount))}</span></div>)}</div> : <div className="text-xs text-faint">No supporting transactions are available.</div>}</div>
}

function HealthMetric({ icon, label, value, source, note, tone, active, onClick }: { icon: ReactNode; label: string; value: string; source: string; note: string; tone: 'green'|'blue'|'purple'|'orange'|'red'; active: boolean; onClick: () => void }) {
  const colors = { green: 'text-pos bg-pos/10', blue: 'text-[#6aa9ff] bg-[#5aa2ff]/10', purple: 'text-[#b18aff] bg-[#b18aff]/10', orange: 'text-[#f0a94a] bg-[#f0a94a]/10', red: 'text-neg bg-neg/10' }
  return <button onClick={onClick} aria-expanded={active} className={clsx('rounded-2xl border bg-black/15 p-4 text-left transition-colors hover:bg-white/[.035]', active ? 'border-[#c7a96b]/40' : 'border-white/[.06]')}><div className="flex items-center justify-between gap-2"><span className={clsx('grid h-8 w-8 place-items-center rounded-lg', colors[tone])}>{icon}</span><span className="rounded-full border border-white/[.07] px-2 py-0.5 text-[9px] uppercase tracking-wider text-faint">{source}</span></div><div className="mt-4 flex items-center justify-between gap-2 text-xs text-muted"><span>{label}</span><ChevronDown size={12} className={clsx('transition-transform', active && 'rotate-180')}/></div><div className="num mt-1 text-xl font-semibold">{value}</div><div className="mt-1 text-[10px] text-faint">{note}</div></button>
}

function SnapshotMetric({ label, value, source, valueClass, sub, title, className }: { label: string; value: ReactNode; source: string; valueClass?: string; sub?: ReactNode; title?: string; className?: string }) {
  return <div title={title} className={clsx('border-b border-r border-white/[.06] p-3.5 last:border-r-0 last:border-b-0 sm:border-b-0', className)}><div className="text-[10px] text-faint">{label}</div><div className={clsx('num mt-1 text-lg font-semibold', valueClass)}>{value}</div>{sub && <div className="num mt-0.5 text-[10px] text-muted">{sub}</div>}<div className="mt-0.5 text-[9px] uppercase tracking-wider text-faint">{source}</div></div>
}

function TrustRow({ label, value, good }: { label: string; value: string; good: boolean }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-muted">{label}</span><span className={clsx('font-medium', good ? 'text-pos' : 'text-[#e1c887]')}>{value}</span></div>
}

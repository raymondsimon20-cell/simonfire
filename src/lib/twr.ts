// ---------- Time-Weighted Return (TWR) ----------
// TWR measures how the *investments* performed, stripped of the effect of when
// you added or withdrew money — the metric fund managers report and benchmark
// against. It differs from the Total Return (Schwab "Investment Change") KPI,
// which is a dollar figure that IS affected by deposit/withdrawal timing.
//
// Method: geometric linking of sub-period returns. For each step in a daily
// portfolio-value series V, with net external cash flow F occurring in that step
// (deposits positive, withdrawals/bill payments negative):
//
//     r = (V_t − F) / V_{t−1} − 1        (flow neutralised, no return credited to it)
//     TWR = Π(1 + r) − 1
//
// The value series (securities market value + cash) is reconstructed server-side
// from Schwab price history; the *flows* are derived here, live, from the current
// transaction classifications — so re-tagging a deposit as a contribution vs. a
// bill payment (now or in the past) recomputes TWR without needing a re-sync.
//
// The dollar counterpart (gainUsd) is the same return expressed as money: the
// per-step investment gain, V_t − F − V_{t−1}, summed over the same steps the
// percentage links. Equivalently, ending value minus starting value minus net
// external flows — the dollars the investments actually made. Note it is NOT
// twrPct × starting value: contributions made mid-window earn return too, so the
// dollar figure credits them while the percentage deliberately does not.

import type { Transaction, TwrPoint, TwrSeries, TxnType } from './types'
import { fundingTransfers, isFundingJournal, isKnownBankFunding, transferFee, unresolvedFunding } from './funding-review'

export type { TwrPoint, TwrSeries }

export interface TwrResult {
  twrPct: number // cumulative time-weighted return over the window
  annualizedPct: number // annualized (CAGR-equivalent) figure
  gainUsd: number // the same return in dollars — see below
  startDate: string
  endDate: string
  days: number
  points: TwrPoint[] // the value series used (for an optional sparkline)
  ok: boolean // false when there isn't enough data to compute
}

// Transaction types that represent EXTERNAL cash flow (money you personally add
// or remove) — the flows TWR must neutralise. Dividends, interest, fees, and
// equity buys/sells are internal to the portfolio and are NOT external flows
// (an equity buy is cash→securities, already value-neutral in the series).
export const EXTERNAL_FLOW_TYPES = new Set<TxnType>(['Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment'])

const OSI_RE = /\d{6}[CP]\d{8}$/
function isOptionSymbol(sym?: string) {
  return !!sym && OSI_RE.test(sym.replace(/\s+/g, ''))
}

// Net external cash flow per day, derived live from current classifications.
// Amounts already carry sign (contributions +, withdrawals/bill payments −).
// Option-trade cash is also neutralised here: the value series excludes option
// market value (no historical option prices), so option premium would otherwise
// fabricate return — treating it as an external flow cancels it cleanly.
export function flowsByDate(txns: Transaction[], internalIds: ReadonlySet<string> = fundingTransfers(txns).ids): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of txns) {
    if (!Number.isFinite(t.amount) || isFundingJournal(t) || unresolvedFunding(t, internalIds)) continue
    const isOptionTrade =
      (t.type === 'Buy' || t.type === 'Sell') && isOptionSymbol(t.symbol)
    const transfer = t.type === 'Transfer' && (internalIds.has(t.id) || t.fundingReview?.kind === 'external' || isKnownBankFunding(t))
    if (!EXTERNAL_FLOW_TYPES.has(t.type) && !isOptionTrade && !transfer) continue
    // Keep principal on each leg's actual date: a combined value series can
    // temporarily lose cash in transit. Only the verified fee stays in return.
    m.set(t.date, (m.get(t.date) ?? 0) + t.amount + transferFee(t, internalIds))
  }
  return m
}

const EMPTY: TwrResult = {
  twrPct: 0,
  annualizedPct: 0,
  gainUsd: 0,
  startDate: '',
  endDate: '',
  days: 0,
  points: [],
  ok: false,
}

// Link a daily value series with live external flows into a TWR figure.
export function computeTwr(series: TwrPoint[], flows: Map<string, number>): TwrResult {
  if (!series || series.length < 2) return EMPTY
  const points = [...series].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  let factor = 1
  let gainUsd = 0
  let linked = 0 // count of usable sub-periods
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    const vPrev = prev.value
    if (vPrev <= 0) continue // undefined return across a non-positive base — skip
    // Net external flow in (prevDate, currDate].
    let f = 0
    for (const [d, amt] of flows) if (d > prev.date && d <= curr.date) f += amt
    const r = (curr.value - f) / vPrev - 1
    // Guard against absurd single-day jumps from data gaps.
    if (!Number.isFinite(r) || r <= -1) continue
    factor *= 1 + r
    // Dollar gain for this step, over the same steps the percentage links — a
    // skipped step is excluded from both figures so they describe the same days.
    gainUsd += curr.value - f - vPrev
    linked++
  }
  if (!linked) return EMPTY

  const twrPct = factor - 1
  const startDate = points[0].date
  const endDate = points[points.length - 1].date
  const days = Math.max(
    1,
    Math.round(
      (new Date(endDate + 'T00:00:00').getTime() - new Date(startDate + 'T00:00:00').getTime()) /
        86_400_000,
    ),
  )
  const years = days / 365
  const annualizedPct = years > 0 && factor > 0 ? Math.pow(factor, 1 / years) - 1 : twrPct

  return { twrPct, annualizedPct, gainUsd, startDate, endDate, days, points, ok: true }
}

// Resolve the value series for the active scope ('all' or an account id).
export function seriesForScope(twr: TwrSeries | undefined, scope: string): TwrPoint[] {
  if (!twr) return []
  const series = scope === 'all' ? twr.all : twr.byAccount[scope] ?? []
  const latest = series.reduce((date, point) => point.date > date ? point.date : date, '')
  // Legacy syncs copied today's debt into every historical date. Only today's
  // equity is observed; do not present the older synthetic values as balances.
  return series.map((point) => ({ ...point, equity: point.date === latest ? point.equity : undefined }))
}

export function coveredSeries(series: TwrPoint[], transactions: Transaction[]): TwrPoint[] {
  const first = transactions.reduce((date, t) => !date || t.date < date ? t.date : date, '')
  return first ? series.filter((point) => point.date >= first) : []
}

// Narrow a value series to a window starting at `cutoff`, keeping the last point
// *before* it. That prior point is the base of the first sub-period, so the
// window measures from its boundary instead of throwing the first day away.
export function sliceFrom<T extends { date: string }>(series: T[], cutoff: string): T[] {
  if (!cutoff) return series
  const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date))
  const inRange = sorted.filter((point) => point.date >= cutoff)
  const prior = [...sorted].reverse().find((point) => point.date < cutoff)
  return prior ? [prior, ...inRange] : inRange
}

// Convenience: compute TWR for a scope directly from stored series + live txns.
// `fromDate` (ISO) limits the window; flows need no filtering of their own since
// computeTwr only counts a flow that lands inside one of its sub-periods.
export function twrForScope(
  twr: TwrSeries | undefined,
  scope: string,
  txns: Transaction[],
  fromDate = '',
): TwrResult {
  const internalIds = fundingTransfers(txns).ids
  const scoped = scope === 'all' ? txns : txns.filter((t) => t.accountId === scope)
  const series = sliceFrom(seriesForScope(twr, scope), fromDate)
  if (series.length < 2) return EMPTY
  return computeTwr(series, flowsByDate(scoped, internalIds))
}

// ---------- Sample-data value series ----------
// The demo dataset has no price history, so synthesize a plausible daily value
// series by walking a monthly equity path (reusing the same deterministic market
// move the Month Close view uses) and interpolating. Produces a realistic-looking
// TWR for the sample so the KPI isn't empty before a live sync.
export function buildSampleSeries(
  monthlyCloses: { ym: string; closing: number }[],
): TwrPoint[] {
  const pts: TwrPoint[] = []
  const sorted = [...monthlyCloses].sort((a, b) => (a.ym < b.ym ? -1 : 1))
  for (const m of sorted) {
    // last day of that month
    const [y, mo] = m.ym.split('-').map(Number)
    const last = new Date(y, mo, 0)
    pts.push({ date: last.toISOString().slice(0, 10), value: m.closing })
  }
  return pts
}

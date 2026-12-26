import type { Account, HistoricalBalance, MonthlyBalanceSnapshot, Position, Transaction } from './types'
import { normTicker } from './plan'
import { isClosingSale } from './transaction-review'
import { statementBridgeValues, statementHistory, type StatementMonth } from './statement-history'
import { brokerageDate } from './balance-snapshots'
import {ledgerCashKind,ledgerMovement} from './ledger-view'
import {transferFee,fundingTransfers} from './funding-review'

// ---------- Position-level ----------
export interface PosMetrics {
  value: number
  costBasis: number
  dayChange: number
  dayChangePct: number
  totalGain: number
  totalGainPct: number
  totalReturn: number
  totalReturnPct: number
}

// Realized P/L booked on Sell transactions (shared so every "Total Return" agrees).
export function realizedPL(txns: Transaction[]): number {
  return txns.filter((t) => t.type === 'Sell').reduce((s, t) => s + (t.pl ?? 0), 0)
}

export function positionDividends(p: Position, transactions: Transaction[], asOf = brokerageDate()): number {
  if (p.isOption) return 0
  const symbol = normTicker(p.symbol)
  return transactions.reduce((sum, row) => row.accountId === p.accountId &&
    row.type === 'Dividend' && normTicker(row.symbol ?? '') === symbol && row.date <= asOf
    ? sum + row.amount : sum, 0)
}

// Dividends per account and symbol, summed in one pass over the history. Pages
// that show every holding use this instead of rescanning the history per row.
export function dividendsByHolding(transactions: Transaction[], asOf = brokerageDate()): Map<string, number> {
  const totals = new Map<string, number>()
  for (const row of transactions) {
    if (row.type !== 'Dividend' || row.date > asOf) continue
    const key = `${row.accountId}|${normTicker(row.symbol ?? '')}`
    totals.set(key, (totals.get(key) ?? 0) + row.amount)
  }
  return totals
}

/** positionMetrics for a whole list, with total return including received dividends. */
export function holdingsWithMetrics(positions: Position[], transactions: Transaction[]): { p: Position; m: PosMetrics }[] {
  const dividends = dividendsByHolding(transactions)
  return positions.map((p) => ({
    p,
    m: metricsWithIncome(p, p.isOption ? 0 : dividends.get(`${p.accountId}|${normTicker(p.symbol)}`) ?? 0),
  }))
}

export function positionMetrics(p: Position, transactions?: Transaction[]): PosMetrics {
  return metricsWithIncome(p, transactions ? positionDividends(p, transactions) : p.dividendsReceived)
}

function metricsWithIncome(p: Position, income: number): PosMetrics {
  const value = p.shares * p.lastPrice
  const costBasis = p.shares * p.avgCost
  const dayChange = p.shares * (p.lastPrice - p.prevClose)
  const dayChangePct = p.prevClose ? (p.lastPrice - p.prevClose) / p.prevClose : 0
  const totalGain = value - costBasis
  const totalGainPct = costBasis ? totalGain / costBasis : 0
  const totalReturn = totalGain + income
  const totalReturnPct = costBasis ? totalReturn / costBasis : 0
  return {
    value,
    costBasis,
    dayChange,
    dayChangePct,
    totalGain,
    totalGainPct,
    totalReturn,
    totalReturnPct,
  }
}

// ---------- Schwab "Value vs. Net Contributions" (Investment Change) ----------
// Schwab's total return isn't a cost-basis number — it's Investment Change =
// Ending Value − Beginning Value − Net Contributions, i.e. what the investments
// actually earned (price gain/loss + income − fees), with money you added or
// withdrew factored out. This mirrors Schwab's account "return" report.
export interface ReturnBreakdown {
  investmentGainLoss: number // unrealized (value − cost) + realized P/L
  income: number // dividends + interest income
  dividends: number
  interestIncome: number
  fees: number // brokerage fees + margin interest (positive magnitude)
  investmentChange: number // gain/loss + income − fees  ← Schwab "total return"
  contributions: number
  withdrawals: number // positive magnitude (incl. bill payments)
  netContributions: number // contributions − withdrawals
  endingValue: number // current market value of holdings
  beginningValue: number // derived: ending − netContributions − investmentChange
  costBasis: number
}

export function investmentReturn(
  positions: Position[],
  transactions: Transaction[],
  endingValueOverride?: number,
): ReturnBreakdown {
  let unrealized = 0
  let cost = 0
  let value = 0
  for (const p of positions) {
    const m = positionMetrics(p)
    unrealized += m.totalGain
    cost += m.costBasis
    value += m.value
  }
  const realized = realizedPL(transactions)
  const investmentGainLoss = unrealized + realized

  let dividends = 0
  let interestIncome = 0
  let fees = 0
  let contributions = 0
  let withdrawals = 0
  let loans = 0 // net borrowed money in (+) / principal repaid (−); outside money, not income
  for (const t of transactions) {
    if (t.type === 'Dividend') dividends += t.amount
    else if (t.type === 'Interest') {
      if (t.amount >= 0) interestIncome += t.amount
      else fees += -t.amount // margin interest is a cost
    } else if (t.type === 'Fee') fees += Math.abs(t.amount)
    else if (t.type === 'Contribution' || t.type === 'W-2') contributions += Math.max(0, t.amount)
    else if (t.type === 'Loan') loans += t.amount
    else if (t.type === 'Withdrawal' || t.type === 'Bill Payment') withdrawals += Math.abs(t.amount)
  }
  const income = dividends + interestIncome
  const investmentChange = investmentGainLoss + income - fees
  const netContributions = contributions + loans - withdrawals
  const endingValue = endingValueOverride ?? value
  const beginningValue = endingValue - netContributions - investmentChange
  return {
    investmentGainLoss,
    income,
    dividends,
    interestIncome,
    fees,
    investmentChange,
    contributions,
    withdrawals,
    netContributions,
    endingValue,
    beginningValue,
    costBasis: cost,
  }
}

// ---------- Portfolio summary ----------
export interface PortfolioSummary {
  gross: number
  net: number
  marginUsed: number
  equityPct: number
  uniquePositions: number
  uniqueSymbols: number
  availableCash: number
  dayChange: number
  dayChangePct: number
  totalGain: number
  totalGainPct: number
  totalReturn: number
  totalReturnPct: number
}

export function portfolioSummary(
  positions: Position[],
  accounts: Account[],
  scope: string,
  transactions: Transaction[],
): PortfolioSummary {
  const inScope = (id: string) => scope === 'all' || id === scope
  const scopedAccounts = accounts.filter((a) => inScope(a.id))
  const availableCash = scopedAccounts.reduce((s, a) => s + a.cash, 0)
  const marginUsed = scopedAccounts.reduce((s, a) => s + a.marginBalance, 0)

  let value = 0
  let cost = 0
  let day = 0
  let gain = 0
  for (const p of positions) {
    const m = positionMetrics(p)
    value += m.value
    cost += m.costBasis
    day += m.dayChange
    gain += m.totalGain
  }
  // Total Return uses Schwab's Investment Change (gain/loss + income − fees), so
  // it reflects what the investments earned rather than a raw cost-basis delta.
  const ret = investmentReturn(positions, transactions, value).investmentChange

  // Broker equity is authoritative; holdings can have different price timestamps
  // or omit balance adjustments. Fall back per account for imported datasets.
  const net = scopedAccounts.reduce((sum, account) => {
    const holdings = positions.filter((p) => p.accountId === account.id)
      .reduce((n, p) => n + p.shares * p.lastPrice, 0)
    return sum + (account.equity != null && Number.isFinite(account.equity)
      ? account.equity : holdings + account.cash - account.marginBalance)
  }, 0)
  const gross = net + marginUsed
  const symbols = new Set(positions.map((p) => p.symbol))
  const prevValue = value - day

  return {
    gross,
    net,
    marginUsed,
    equityPct: gross ? net / gross : 0,
    uniquePositions: positions.length,
    uniqueSymbols: symbols.size,
    availableCash,
    dayChange: day,
    dayChangePct: prevValue ? day / prevValue : 0,
    totalGain: gain,
    totalGainPct: cost ? gain / cost : 0,
    totalReturn: ret,
    totalReturnPct: cost ? ret / cost : 0,
  }
}

// ---------- Shared transaction classification ----------
const INCOME_TYPES = new Set(['Dividend', 'Interest', 'Other'])

export function operatingAmount(t: Transaction,ids:ReadonlySet<string>=new Set()): number {
  const kind=ledgerCashKind(t,ids)
  if(kind==='internal')return -transferFee(t,ids)
  if(kind==='funding'||kind==='unresolved'||kind==='none')return 0
  return (t.amount>0&&INCOME_TYPES.has(t.type))||kind==='expense'?t.amount:0
}

export function isInflow(t: Transaction) {
  return t.amount > 0
}
export function isExpense(t: Transaction) {
  return (
    t.amount < 0 &&
    (t.type === 'Bill Payment' ||
      t.type === 'Fee' ||
      t.type === 'Tax Withholding' ||
      t.type === 'Withdrawal' ||
      t.type === 'Interest' ||
      t.type === 'Other')
  )
}
export function isCapital(t: Transaction) {
  return t.type === 'Buy' || (t.type === 'Sell' && t.amount !== 0)
}

function contributionAmount(t: Transaction, internalIds: ReadonlySet<string>): number {
  return t.amount > 0 && (t.type === 'Contribution' || t.type === 'W-2') && ledgerCashKind(t, internalIds) === 'funding' ? t.amount : 0
}

// ---------- Cash flow ----------
export interface CashFlow {
  totalIncome: number
  totalExpenses: number
  marginCost: number
  contributions: number
  cashWithdrawals: number
  capitalDeployed: number
  netOperating: number
  daily: { date: string; net: number }[]
}

// internalIds: matched transfers between your own accounts. Both legs are left
// out, so moving money between accounts is neither spending nor a contribution.
export function cashFlow(txns: Transaction[], fromISO: string, toISO: string, internalIds: ReadonlySet<string> = fundingTransfers(txns).ids): CashFlow {
  const inRange = txns.filter((t) => t.date >= fromISO && t.date <= toISO && !internalIds.has(t.id))
  let totalIncome = 0
  let totalExpenses = 0
  let marginCost = 0
  let contributions = 0
  let cashWithdrawals = 0
  let capitalDeployed = 0
  const perDay = new Map<string, number>()

  for (const t of inRange) {
    const kind = ledgerCashKind(t, internalIds)
    if(kind==='unresolved'||kind==='internal'||kind==='none')continue
    if (kind === 'inflow' && t.amount > 0 && INCOME_TYPES.has(t.type)) {
      totalIncome += t.amount
      perDay.set(t.date, (perDay.get(t.date) ?? 0) + t.amount)
    }
    if (kind === 'expense' && isExpense(t)) {
      totalExpenses += -t.amount
      perDay.set(t.date, (perDay.get(t.date) ?? 0) + t.amount)
    }
    if (t.type === 'Interest' && t.amount < 0) marginCost += -t.amount
    contributions += contributionAmount(t, internalIds)
    if (t.type === 'Withdrawal') cashWithdrawals += -t.amount
    if (t.type === 'Buy') capitalDeployed += -t.amount
  }
  for(const t of txns.filter(t=>t.date>=fromISO&&t.date<=toISO)){
    const fee=transferFee(t,internalIds)
    if(fee){totalExpenses+=fee;perDay.set(t.date,(perDay.get(t.date)??0)-fee)}
  }

  // Build a continuous daily series across the range.
  const daily: { date: string; net: number }[] = []
  const d = new Date(fromISO + 'T00:00:00')
  const end = new Date(toISO + 'T00:00:00')
  while (d <= end) {
    const k = d.toISOString().slice(0, 10)
    daily.push({ date: k, net: +(perDay.get(k) ?? 0).toFixed(2) })
    d.setDate(d.getDate() + 1)
  }

  return {
    totalIncome,
    totalExpenses,
    marginCost,
    contributions,
    cashWithdrawals,
    capitalDeployed,
    netOperating: totalIncome - totalExpenses,
    daily,
  }
}

// ---------- Dividends ----------
export interface DividendStats {
  trailing12m: number
  monthsActive: number
  monthlyAverage: number
  dividendSymbols: number
  totalPayments: number
  availableIncome: number
  availableHistoryStart: string
  unassignedTrailing12m: number
  unassignedAvailable: number
  estAnnual: number
  estMonthly: number
  yieldOnCost: number
  distributionYield: number
  symbolCount: number
  schwabForwardIncome: number
  historicalEstimateIncome: number
  forwardCoverage: number
  future: { month: string; amount: number }[]
  bySymbol: SymbolDividend[]
}

export interface SymbolDividend {
  symbol: string
  cadence: 'Weekly' | 'Monthly' | 'Quarterly' | 'Semiannual' | 'Annual' | 'Irregular'
  ttm: number
  availableIncome: number
  projAnnual: number
  yoc: number
  distributionYield: number
  payments12m: number
  avgPayment: number
  lastPayment: string
  estimateSource: 'Schwab forward' | 'Historical run rate' | 'No current holding'
  confidence: 'High' | 'Medium' | 'Low'
  confidenceReason: string
}

export function dividendStats(
  positions: Position[],
  txns: Transaction[],
  todayISO: string,
): DividendStats {
  const today = new Date(todayISO + 'T00:00:00')
  const yearAgo = new Date(today)
  yearAgo.setFullYear(yearAgo.getFullYear() - 1)
  const ttmByDate = new Map<string, boolean>()
  const inAvailableHistory = (t: Transaction) => t.type === 'Dividend' && t.date <= todayISO
  const divs = txns.filter(inAvailableHistory)
  const isTtm = (date: string) => {
    let recent = ttmByDate.get(date)
    if (recent === undefined) {
      const dt = new Date(date + 'T00:00:00')
      recent = dt > yearAgo && dt <= today
      ttmByDate.set(date, recent)
    }
    return recent
  }

  let trailing12m = 0
  let availableIncome = 0
  let unassignedTrailing12m = 0
  let unassignedAvailable = 0
  const months = new Set<string>()
  const ttmBySym = new Map<string, number>()
  const availableBySym = new Map<string, number>()
  const count12mBySym = new Map<string, number>()
  const lastPayBySym = new Map<string, string>()
  const datesBySym = new Map<string, string[]>()

  for (const t of divs) {
    availableIncome += t.amount
    const sym = t.symbol ? normTicker(t.symbol) : ''
    if (!sym) unassignedAvailable += t.amount
    else {
      availableBySym.set(sym, (availableBySym.get(sym) ?? 0) + t.amount)
      if (!lastPayBySym.has(sym) || t.date > lastPayBySym.get(sym)!) lastPayBySym.set(sym, t.date)
    }
    if (isTtm(t.date)) {
      trailing12m += t.amount
      months.add(t.date.slice(0, 7))
      if (sym) {
        ttmBySym.set(sym, (ttmBySym.get(sym) ?? 0) + t.amount)
        count12mBySym.set(sym, (count12mBySym.get(sym) ?? 0) + 1)
        const dates = datesBySym.get(sym) ?? []
        dates.push(t.date)
        datesBySym.set(sym, dates)
      } else {
        unassignedTrailing12m += t.amount
      }
    }
  }

  // Current long equity/ETF holdings only. Options use the underlying ticker in
  // our model and per-contract prices, so including them would corrupt yields.
  const costBySym = new Map<string, number>()
  const valueBySym = new Map<string, number>()
  const currentSharesByAccountSym = new Map<string, number>()
  const currentSharesBySym = new Map<string, number>()
  const forwardAnnualBySym = new Map<string, number>()
  for (const p of positions) {
    if (p.isOption || p.shares <= 0) continue
    const sym = normTicker(p.symbol)
    if (!sym) continue
    costBySym.set(sym, (costBySym.get(sym) ?? 0) + p.shares * p.avgCost)
    valueBySym.set(sym, (valueBySym.get(sym) ?? 0) + p.shares * p.lastPrice)
    currentSharesByAccountSym.set(`${p.accountId}|${sym}`, (currentSharesByAccountSym.get(`${p.accountId}|${sym}`) ?? 0) + p.shares)
    currentSharesBySym.set(sym, (currentSharesBySym.get(sym) ?? 0) + p.shares)
    if (p.annualDividend != null && p.annualDividend > 0)
      forwardAnnualBySym.set(sym, (forwardAnnualBySym.get(sym) ?? 0) + p.shares * p.annualDividend)
  }

  // Reconstruct shares held on a payment date from today's shares and all later
  // buys/sells. This lets us infer each distribution per share, then apply that
  // history to today's share count instead of carrying income from a larger or
  // already-sold position into the current run-rate estimate.
  const tradesByHolding = new Map<string, Transaction[]>()
  for (const t of txns) {
    if ((t.type !== 'Buy' && t.type !== 'Sell') || !t.symbol || t.date > todayISO) continue
    const key = `${t.accountId}|${normTicker(t.symbol)}`
    const rows = tradesByHolding.get(key)
    if (rows) rows.push(t)
    else tradesByHolding.set(key, [t])
  }
  const sharesOn = (accountId: string, sym: string, date: string) => {
    let shares = currentSharesByAccountSym.get(`${accountId}|${sym}`) ?? 0
    for (const t of tradesByHolding.get(`${accountId}|${sym}`) ?? []) if (t.date > date) shares -= t.units
    return Math.max(0, shares)
  }

  const paymentGroups = new Map<string, { symbol: string; date: string; amount: number; accounts: Set<string> }>()
  for (const t of divs) {
    if (!t.symbol || !isTtm(t.date)) continue
    const symbol = normTicker(t.symbol)
    const key = `${symbol}|${t.date}`
    const group = paymentGroups.get(key) ?? { symbol, date: t.date, amount: 0, accounts: new Set<string>() }
    group.amount += t.amount
    group.accounts.add(t.accountId)
    paymentGroups.set(key, group)
  }
  const FLOOR = 25 // ignore yields on positions worth less than this (remnants)
  const CAP = 3 // cap a per-symbol yield at 300% so data glitches don't dominate
  const projectedBySym = new Map<string, number>()
  const historicalPatternBySym = new Map<string, Map<number, number>>()
  for (const group of paymentGroups.values()) {
    const historicalShares = [...group.accounts].reduce(
      (sum, accountId) => sum + sharesOn(accountId, group.symbol, group.date),
      0,
    )
    const currentShares = currentSharesBySym.get(group.symbol) ?? 0
    if (historicalShares <= 0 || currentShares <= 0) continue
    const adjusted = (group.amount / historicalShares) * currentShares
    projectedBySym.set(group.symbol, (projectedBySym.get(group.symbol) ?? 0) + adjusted)
    const month = Number(group.date.slice(5, 7)) - 1
    if ((valueBySym.get(group.symbol) ?? 0) >= FLOOR) {
      const pattern = historicalPatternBySym.get(group.symbol) ?? new Map<number, number>()
      pattern.set(month, (pattern.get(month) ?? 0) + adjusted)
      historicalPatternBySym.set(group.symbol, pattern)
    }
  }

  const inferCadence = (rawDates: string[]): SymbolDividend['cadence'] => {
    const dates = [...new Set(rawDates)].sort().map((d) => new Date(d + 'T00:00:00').getTime())
    if (dates.length < 2) return 'Irregular'
    const gaps = dates.slice(1).map((d, i) => (d - dates[i]) / 86_400_000).sort((a, b) => a - b)
    const median = gaps[Math.floor(gaps.length / 2)]
    const spread = gaps.length >= 3 ? gaps[gaps.length - 1] / Math.max(gaps[0], 1) : 1
    if (spread > 3.5) return 'Irregular'
    if (median <= 10) return 'Weekly'
    if (median <= 45) return 'Monthly'
    if (median <= 120) return 'Quarterly'
    if (median <= 220) return 'Semiannual'
    return 'Annual'
  }
  const bySymbol: SymbolDividend[] = []
  // Include newly purchased payers even before their first cash payment reaches
  // the ledger when Schwab supplies a forward annual distribution.
  const payingSymbols = new Set<string>([...ttmBySym.keys(), ...forwardAnnualBySym.keys()])
  for (const sym of payingSymbols) {
    const ttm = ttmBySym.get(sym) ?? 0
    const projected = projectedBySym.get(sym) ?? 0
    const forward = forwardAnnualBySym.get(sym)
    const estimate = forward ?? projected
    const pays = count12mBySym.get(sym) ?? 0
    const cost = costBySym.get(sym) ?? 0
    const value = valueBySym.get(sym) ?? 0
    const cadence = inferCadence(datesBySym.get(sym) ?? [])
    const confidence: SymbolDividend['confidence'] = forward != null && pays >= 3 ? 'High' : (forward != null || (pays >= 4 && cadence !== 'Irregular')) ? 'Medium' : 'Low'
    bySymbol.push({
      symbol: sym,
      cadence,
      ttm,
      availableIncome: availableBySym.get(sym) ?? 0,
      projAnnual: estimate,
      yoc: cost >= FLOOR ? Math.min(estimate / cost, CAP) : 0,
      distributionYield: value >= FLOOR ? Math.min(estimate / value, CAP) : 0,
      payments12m: pays,
      avgPayment: pays ? ttm / pays : 0,
      lastPayment: lastPayBySym.get(sym) ?? '',
      estimateSource: currentSharesBySym.get(sym)
        ? forward != null ? 'Schwab forward' : 'Historical run rate'
        : 'No current holding',
      confidence,
      confidenceReason: confidence === 'High' ? 'Schwab forward data plus recurring payment history' : confidence === 'Medium' ? (forward != null ? 'Schwab forward data with limited payment history' : 'Recurring historical payments without forward fundamentals') : 'Limited or irregular payment evidence',
    })
  }
  bySymbol.sort((a, b) => b.ttm - a.ttm)

  const payerSet = new Set<string>()
  let estAnnual = 0
  let payerCost = 0
  let payerValue = 0
  let schwabForwardIncome = 0
  let historicalEstimateIncome = 0
  for (const b of bySymbol) {
    const value = valueBySym.get(b.symbol) ?? 0
    const cost = costBySym.get(b.symbol) ?? 0
    if (value >= FLOOR && b.projAnnual > 0) {
      payerSet.add(b.symbol)
      estAnnual += b.projAnnual
      payerCost += cost
      payerValue += value
      if (b.estimateSource === 'Schwab forward') schwabForwardIncome += b.projAnnual
      else historicalEstimateIncome += b.projAnnual
    }
  }
  const estMonthly = estAnnual / 12
  // Preserve each payer's observed payment-month pattern, but scale it to the
  // current forward/run-rate estimate. This makes the chart respond to synced
  // share counts and Schwab dividend fundamentals while still showing realistic
  // timing. New payers without cash history are spread evenly until a pattern exists.
  const projectedByMonth = new Map<number, number>()
  for (const payer of bySymbol) {
    const value = valueBySym.get(payer.symbol) ?? 0
    if (value < FLOOR || payer.projAnnual <= 0) continue
    const pattern = historicalPatternBySym.get(payer.symbol)
    const patternTotal = pattern ? [...pattern.values()].reduce((sum, amount) => sum + amount, 0) : 0
    if (pattern && patternTotal > 0) {
      for (const [month, amount] of pattern)
        projectedByMonth.set(month, (projectedByMonth.get(month) ?? 0) + payer.projAnnual * amount / patternTotal)
    } else {
      for (let month = 0; month < 12; month++)
        projectedByMonth.set(month, (projectedByMonth.get(month) ?? 0) + payer.projAnnual / 12)
    }
  }
  const future: { month: string; amount: number }[] = []
  const m = new Date(today.getFullYear(), today.getMonth() + 1, 1)
  let allocatedFuture = 0
  for (let i = 0; i < 12; i++) {
    const date = new Date(m.getFullYear(), m.getMonth() + i, 1)
    const label = date
      .toISOString()
      .slice(0, 7)
    const amount = i === 11
      ? +(estAnnual - allocatedFuture).toFixed(2)
      : +(projectedByMonth.get(date.getMonth()) ?? 0).toFixed(2)
    allocatedFuture += amount
    future.push({ month: label, amount })
  }

  return {
    trailing12m,
    monthsActive: Math.min(months.size, 12),
    monthlyAverage: trailing12m / 12,
    dividendSymbols: new Set(divs.map((d) => normTicker(d.symbol ?? '')).filter(Boolean)).size,
    totalPayments: divs.length,
    availableIncome,
    availableHistoryStart: divs.map((t) => t.date).sort()[0] ?? '',
    unassignedTrailing12m,
    unassignedAvailable,
    estAnnual,
    estMonthly,
    yieldOnCost: payerCost > 0 ? Math.min(estAnnual / payerCost, CAP) : 0,
    distributionYield: payerValue > 0 ? Math.min(estAnnual / payerValue, CAP) : 0,
    symbolCount: payerSet.size,
    schwabForwardIncome,
    historicalEstimateIncome,
    forwardCoverage: estAnnual > 0 ? schwabForwardIncome / estAnnual : 0,
    future,
    bySymbol,
  }
}

// ---------- Month close ----------
export interface MonthClose {
  reconciliationAvailable: boolean
  statement?: StatementMonth
  balanceAvailable: boolean
  debtAvailable: boolean
  historyAvailable: boolean
  currentBalance: boolean
  ym: string
  opening: number
  closing: number
  netChange: number
  equityPct: number
  marketOther: number
  assets: number
  liabilities: number
  netEquity: number
  realizedEstimated: boolean
  bridge: { label: string; value: number; kind: 'base' | 'up' | 'down' | 'total' }[]
}

// Match each transaction-backed bridge step, including missing sale P/L for review.
export function bridgeTransactions(transactions: Transaction[], ym: string, step: number | null, scope = 'all', internalIds: ReadonlySet<string> = fundingTransfers(transactions).ids) {
  return transactions.filter((t) => (scope === 'all' || t.accountId === scope) && t.date.slice(0, 7) === ym).flatMap((transaction) => {
    const contribution = contributionAmount(transaction, internalIds)
    if (step === 1 && contribution !== 0) return [{ transaction, value: contribution }]
    if (step === 2 && operatingAmount(transaction,internalIds) !== 0) return [{ transaction, value: operatingAmount(transaction,internalIds) }]
    if (step === 3 && transaction.type === 'Sell' && (transaction.pl != null || isClosingSale(transaction))) return [{ transaction, value: transaction.pl ?? 0 }]
    return []
  }).sort((a, b) => b.transaction.date.localeCompare(a.transaction.date))
}

export function availableMonths(txns: Transaction[], balances: HistoricalBalance[] = []): string[] {
  const s = new Set([...txns.map((t) => t.date.slice(0, 7)), ...balances.map((row) => row.month)])
  return [...s].sort().reverse()
}

export function monthClose(
  accounts: Account[],
  txns: Transaction[],
  scope: string,
  ym: string,
  currentSummary: PortfolioSummary,
  historicalBalances: HistoricalBalance[] = [],
  snapshots: MonthlyBalanceSnapshot[] = [],
  openMonths: Record<string, string> = {},
  internalIds: ReadonlySet<string> = fundingTransfers(txns).ids,
): MonthClose {
  // Establish proof from all accounts and dates before selecting account flows.
  // Callers with preselected rows can supply ids matched from their full pool.
  const scoped = scope === 'all' ? txns : txns.filter(t => t.accountId === scope)
  const flowsOf = (m: string) => {
    const t = scoped.filter((x) => x.date.slice(0, 7) === m)
    const cf = cashFlow(t, m + '-01', m + '-31', internalIds)
    const realized = t
      .filter((x) => x.type === 'Sell')
      .reduce((s, x) => s + (x.pl ?? 0), 0)
    const realizedEstimated = t.some((x) => x.type === 'Sell' && x.pl != null && x.plEstimated)
    return { contributions: cf.contributions, netOperating: cf.netOperating, realized, realizedEstimated }
  }

  // Transactions alone cannot establish past net equity or market movement.
  // Never fabricate an opening balance from today's debt or a pseudo return.
  const f = flowsOf(ym)
  const historical = statementHistory(historicalBalances, accounts, scope, snapshots, openMonths).find((balance) => balance.month === ym)
  const today = new Date()
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const isCurrent = ym === currentMonth
  const opening = historical ? historical.openingEquity ?? 0 : isCurrent ? currentSummary.net : 0
  const closingVal = historical?.closingEquity ?? (isCurrent ? currentSummary.net : 0)
  const mkt = historical?.marketChange ?? 0
  const netChange = historical ? closingVal - opening : 0

  const liabilities = historical ? historical.marginLoanBalance ?? 0 : scope === 'all' || accounts.find((a) => a.id === scope)?.isMargin
    ? accounts
        .filter((a) => scope === 'all' || a.id === scope)
        .reduce((s, a) => s + a.marginBalance, 0)
    : 0
  const netEquity = closingVal
  const assets = historical ? closingVal + liabilities : isCurrent ? currentSummary.gross : 0

  return {
    reconciliationAvailable: historical?.openingEquity != null && historical.flowsAvailable !== false,
    statement: historical,
    balanceAvailable: !!historical || isCurrent,
    debtAvailable: historical ? historical.marginLoanBalance != null : isCurrent,
    historyAvailable: historical?.openingEquity != null,
    currentBalance: isCurrent && !historical,
    ym,
    opening,
    closing: closingVal,
    netChange,
    equityPct: assets ? netEquity / assets : 0,
    marketOther: mkt,
    assets,
    liabilities,
    netEquity,
    realizedEstimated: !historical && f.realizedEstimated,
    bridge: historical ? statementBridgeValues(historical).map((value, index) => ({
      label: ['Opening', 'Deposits', 'Withdrawals', 'Income less expenses', historical.statements.some((row) => row.source === 'Automatic snapshot') ? 'Market & other (est.)' : 'Market change', 'Closing'][index],
      value, kind: index === 0 ? 'base' : index === 5 ? 'total' : value >= 0 ? 'up' : 'down',
    })) : [
      { label: 'Opening', value: opening, kind: 'base' },
      { label: 'Contrib.', value: f.contributions, kind: f.contributions >= 0 ? 'up' : 'down' },
      { label: 'Net Oper.', value: f.netOperating, kind: f.netOperating >= 0 ? 'up' : 'down' },
      { label: f.realizedEstimated ? 'Realized P/L (est.)' : 'Realized P/L', value: f.realized, kind: f.realized >= 0 ? 'up' : 'down' },
      { label: 'Mkt & Other', value: mkt, kind: mkt >= 0 ? 'up' : 'down' },
      { label: 'Closing', value: closingVal, kind: 'total' },
    ],
  }
}

// ---------- Ledger ----------
export interface LedgerKpis {
  totalInflows:number;inflowCount:number;totalExpenses:number;expenseCount:number
  capitalDeployed:number;capitalCount:number;netCashMovement:number;totalCount:number
  cashActivityCount:number;internalCount:number;unresolvedCount:number
  fundingIn:number;fundingOut:number;fundingOutCount:number
  internalIn:number;internalOut:number;internalNet:number;unresolvedCash:number
}

export function ledgerKpis(txns:Transaction[],internalIds:ReadonlySet<string>=new Set()):LedgerKpis {
  let totalInflows=0,inflowCount=0,totalExpenses=0,expenseCount=0,capitalDeployed=0,capitalCount=0
  let internalCount=0,unresolvedCount=0,cashActivityCount=0,fundingIn=0,fundingOut=0,fundingOutCount=0,internalIn=0,internalOut=0,unresolvedCash=0
  for(const t of txns){
    const kind=ledgerCashKind(t,internalIds)
    if(kind==='internal'){
      internalCount++
      if(ledgerMovement(t,internalIds)==='Account transfer'){
        const fee=transferFee(t,internalIds),principal=t.amount+fee
        if(principal>0)internalIn+=principal;else internalOut-=principal
        if(fee){totalExpenses+=fee;expenseCount++}
        cashActivityCount++
      }
      continue
    }
    if(kind==='unresolved'){unresolvedCount++;unresolvedCash+=t.amount;continue}
    if(kind==='none')continue
    cashActivityCount++
    if(kind==='funding'){
      if(t.amount>0){fundingIn+=t.amount;totalInflows+=t.amount;inflowCount++}
      else{fundingOut-=t.amount;fundingOutCount++}
    }else if(kind==='capital'){capitalDeployed-=t.amount;capitalCount++}
    else if(t.amount>0){totalInflows+=t.amount;inflowCount++}
    else{totalExpenses-=t.amount;expenseCount++}
  }
  return {totalInflows,inflowCount,totalExpenses,expenseCount,capitalDeployed,capitalCount,
    netCashMovement:totalInflows-totalExpenses-capitalDeployed-fundingOut+internalIn-internalOut,
    totalCount:txns.length,cashActivityCount,internalCount,unresolvedCount,fundingIn,fundingOut,fundingOutCount,internalIn,internalOut,internalNet:internalIn-internalOut,unresolvedCash}
}

export interface LedgerMonth {
  ym: string
  count: number
  inflows: number
  expenses: number
  deployed: number
  net: number
  rows: Transaction[]
  fundingOut:number
  internalNet:number
  hiddenCount:number
}

export function groupByMonth(txns: Transaction[],internalIds:ReadonlySet<string>=new Set(),visibleIds?:ReadonlySet<string>): LedgerMonth[] {
  const map = new Map<string, Transaction[]>()
  for (const t of txns) {
    const k = t.date.slice(0, 7)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(t)
  }
  const out: LedgerMonth[] = []
  for (const [ym, rows] of map) {
    rows.sort((a,b)=>b.date.localeCompare(a.date))
    const summary=ledgerKpis(rows,internalIds)
    const inflows=summary.totalInflows,expenses=summary.totalExpenses,deployed=summary.capitalDeployed
    const visible=visibleIds?rows.filter(t=>visibleIds.has(t.id)):rows
    out.push({
      ym,
      count: visible.length,
      inflows,
      expenses,
      deployed,
      net: summary.netCashMovement,
      fundingOut:summary.fundingOut,internalNet:summary.internalNet,
      rows:visible,hiddenCount:rows.length-visible.length,
    })
  }
  out.sort((a, b) => (a.ym < b.ym ? 1 : -1))
  return out
}

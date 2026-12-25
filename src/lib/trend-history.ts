export interface TrendHistory {
  asOf: string
  momentum1m: number | null
  momentum3m: number | null
  momentum6m: number | null
  sma50Slope20: number | null
  sma200Slope20: number | null
  rsi14: number | null
  drawdownFromHigh: number | null
}

// Dates must be exact calendar days. The caller owns any as-of cutoff; this
// helper never invents observations or consults the wall clock. Last valid
// observation wins when the same calendar day appears more than once.
export function buildTrendHistory(points: { date: string; value: number }[]): TrendHistory {
  const byDate = new Map<string, number>()
  for (const { date, value } of points) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(value) || value <= 0) continue
    const parsed = new Date(`${date}T00:00:00Z`)
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) continue
    byDate.set(date, value)
  }
  const dates = [...byDate.keys()].sort()
  const closes = dates.map(date => byDate.get(date)!)
  const length = closes.length
  const last = closes[length - 1]
  const ratio = (current: number, previous: number): number | null => {
    const result = current / previous - 1
    return Number.isFinite(result) ? result : null
  }
  const momentum = (sessions: number) => length > sessions ? ratio(last, closes[length - 1 - sessions]) : null
  const slope = (window: number) => {
    if (length < window + 20) return null
    // Divide each term before adding to avoid overflowing a finite mean.
    const mean = (end: number) => closes.slice(end - window, end).reduce((sum, close) => sum + close / window, 0)
    return ratio(mean(length), mean(length - 20))
  }
  let rsi14: number | null = null
  if (length >= 15) {
    let gain = 0, loss = 0
    for (let i = length - 14; i < length; i++) {
      const change = closes[i] - closes[i - 1]
      if (change > 0) gain += change / 14
      else loss -= change / 14
    }
    rsi14 = gain === 0 && loss === 0 ? 50 : loss === 0 ? 100 : 100 - 100 / (1 + gain / loss)
  }
  return {
    asOf: dates[length - 1] ?? '',
    momentum1m: momentum(21),
    momentum3m: momentum(63),
    momentum6m: momentum(126),
    sma50Slope20: slope(50),
    sma200Slope20: slope(200),
    rsi14,
    drawdownFromHigh: length >= 252 ? ratio(last, Math.max(...closes.slice(-252))) : null,
  }
}

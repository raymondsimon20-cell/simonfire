// Bucket classification for the Target Allocation tool. Every holding is sorted
// into one of four buckets. Classification uses an explicit ticker map first
// (derived from the P2P allocation tool), then name-based heuristics.
import type { Position, Transaction } from './types'
import { normTicker } from './plan'
import { dividendStats, type DividendStats } from './calc'
import { isAllocationBucket } from './position-buckets'
import { HOLDING_REFERENCE, holdingReference } from './holding-reference'

export type Bucket = 'Growth' | 'CEFs' | 'High Yield' | 'Leveraged'
export const BUCKETS: Bucket[] = ['Growth', 'CEFs', 'High Yield', 'Leveraged']

export const BUCKET_COLOR: Record<Bucket, string> = {
  Growth: '#34d17d',
  CEFs: '#f0a94a',
  'High Yield': '#5aa2ff',
  Leveraged: '#b18aff',
}

// Explicit ticker → bucket overrides.
const MAP: Record<string, Bucket> = {}
const add = (b: Bucket, tickers: string[]) => tickers.forEach((t) => (MAP[normTicker(t)] = b))

add('Growth', [
  'SPYG', 'MCD', 'COST', 'NVDA', 'AMZN', 'BRK.B', 'BRKB', 'MSTR', 'KGC', 'AAAU', 'QQQ', 'ITA',
  'AAPL', 'GOOGL', 'META', 'MSFT', 'IWM', 'IVV', 'SPY', 'VOO', 'VTI', 'VXUS', 'VYM', 'VGT',
  'QQQM', 'RSP', 'SCHB', 'SCHD', 'SCHG', 'SGOV', 'USFR', 'WEEK', 'GLD', 'IAU', 'IEF', 'BLOK',
  'COWS', 'DEFI', 'CASH', 'BND', 'AGG', 'DJIA',
])
add('CEFs', [
  'CLM', 'CRF', 'GOF', 'ECAT', 'BDJ', 'BGY', 'BST', 'EOI', 'EOS', 'ETV', 'EVT', 'GAB', 'GDV',
  'PCN', 'PDI', 'PTY', 'USA', 'BCAT', 'BUI', 'CHW', 'CSQ', 'ETB', 'EXG', 'GGT', 'OPP', 'OXLC',
])
add('Leveraged', [
  'CURE', 'FAS', 'FAZ', 'FNGU', 'LABU', 'NVDL', 'SDOW', 'SOXL', 'SPXL', 'SPXS', 'SQQQ', 'SRTY',
  'TECL', 'TNA', 'TQQQ', 'TSLL', 'UPRO', 'UVXY', 'UDOW', 'UMDD', 'URTY', 'FNGO', 'BULZ', 'HIBL', 'FNGD', 'DOG',
])
add('High Yield', [
  'AMZY', 'NVDY', 'MSTY', 'PLTY', 'TSYY', 'GDXY', 'YMAX', 'QQQI', 'SPYI', 'BTCI', 'NIHI', 'IAUI',
  'KSLV', 'XDTE', 'RDTE', 'QDTE', 'IWMY', 'QQQY', 'TOPW', 'O', 'AMDY', 'FIAT', 'CVNY', 'BIOY',
  'CRSH', 'AIYY', 'MSFO', 'CONY', 'DIPS', 'FBY', 'NFLY', 'APLY', 'MAGY', 'OARK', 'KLIP', 'IWMI',
  'MRNY', 'JEPQ', 'JEPI', 'AIPI', 'FEPI', 'DIVO', 'KMLM', 'TSLY', 'ULTY', 'PLTW', 'NVW', 'AMDW',
  'MSTW', 'CHPY', 'GLDI', 'QDTY', 'BRKW', 'WDTE', 'GPTY', 'COIY', 'ULTP',
])
for (const row of HOLDING_REFERENCE) MAP[normTicker(row.symbol)] = row.bucket

export type BucketClassificationMethod = 'Manual override' | 'Shared ticker override' | 'Holdings reference' | 'Ticker map' | 'Name heuristic' | 'Underlying ticker' | 'Growth fallback'
export interface BucketClassification {
  bucket: Bucket
  method: BucketClassificationMethod
  confidence: 'high' | 'medium' | 'low'
  reason: string
  riskFlags: string[]
}

const INVERSE = new Set(['DOG', 'FAZ', 'FNGD', 'SDOW', 'SPXS', 'SQQQ', 'SRTY'])
// Identify known option-income tickers independently of bucket membership:
// income allocations also include REITs, futures and other payout strategies.
const OPTION_INCOME = new Set(['JEPI', 'JEPQ', 'DIVO', 'FEPI', 'AIPI', 'QQQI', 'SPYI', 'BTCI', 'QDTE', 'XDTE', 'RDTE', 'IWMY', 'QQQY', 'GLDI', 'KLIP', 'YMAX', 'MSTY', 'NVDY', 'AMZY', 'TSLY', 'CONY', 'ULTY'])

function nameSignals(name: string) {
  const n = name.toUpperCase().replace(/[−–—]/g, '-').replace(/\s+/g, ' ').trim()
  const ultraShort = /\bULTRA\s*(?:PRO\s*)?SHORT\b(?![- ]*(?:TERM|DURATION|BOND))/.test(n)
  const inverse = ultraShort || /\bINVERSE\b|(?:^|[\s(])-\s*(?:\d+(?:\.\d+)?\s*(?:X\b|×)|100\s*%)|\bDAILY\b.*\bBEAR\b|\bSHORT\s+(?:S&P|NASDAQ|DOW|RUSSELL|QQQ|BITCOIN|TREASUR)/.test(n)
  const leveraged = ultraShort || /\b(?:[2-9](?:\.\d+)?|1\.[1-9]\d*)\s*(?:X\b|×)|\b[2-9]00\s*%|\bLEVERAGED\b|\bULTRA\s*PRO(?:SHORT)?\b|\bPROSHARES ULTRA\b|\bULTRA\s+VIX\b|\bDIREXION DAILY\b|\bMICROSECTORS\b/.test(n)
  const coveredCall = /\bCOVERED[- ]*CALL\b|\bBUY[- ]*WRITE\b|\bOPTION(?:S)?[- ]+(?:INCOME|PREMIUM|STRATEGY)\b|\b(?:YIELDMAX|YIELDBOOST|0DTE)\b|\bENHANCED OPTION\b|\bWEEKLY OPTION\b/.test(n)
  const income = coveredCall || /\bWEEKLY[- ]?PAY\b|\bHIGH INCOME\b|\bPREMIUM INCOME\b|\bTARGET (?:\d+ )?INCOME\b|\bDAILY TARGET\b/.test(n)
  const cef = /\bCLOSED[- ]END\b|\bTERM TRUST\b|\bINCOME TRUST\b|\bDIVIDEND TRUST\b|\bSTRATEGIC (?:VALUE|OPPORTUNITIES)\b|\bTOTAL RETURN FUND\b/.test(n)
  return { inverse, leveraged, coveredCall, income, cef }
}

export function bucketClassification(p: Position): BucketClassification {
  // Contract descriptions can contain strategy words unrelated to their
  // underlying. Inherit the underlying ticker; don't classify the option name.
  const key = normTicker(p.isOption ? p.underlying ?? '' : p.symbol)
  const signals = nameSignals(p.isOption ? '' : p.name || p.symbol)
  const reference = holdingReference(key)
  const riskFlags: string[] = []
  if ((MAP[key] === 'Leveraged' && key !== 'DOG') || signals.leveraged || reference?.riskFlags?.includes('leveraged')) riskFlags.push('leveraged')
  if (INVERSE.has(key) || signals.inverse) riskFlags.push('inverse')
  if (OPTION_INCOME.has(key) || signals.coveredCall) riskFlags.push('covered-call')
  if (p.isOption) riskFlags.push(p.optionType==='Put'&&p.shares>0?'protection':'option exposure')
  const context = p.isOption ? `Underlying ${p.underlying || 'unknown'}: ` : ''
  if (isAllocationBucket(p.allocationBucket)) return {
    bucket: p.allocationBucket,
    method: p.allocationBucketSource === 'shared' ? 'Shared ticker override' : 'Manual override',
    confidence: 'high', reason: `${context}${p.allocationBucketSource === 'shared' ? 'Shared ticker choice' : 'Explicit account choice'} takes precedence over automatic classification.`, riskFlags,
  }
  if (MAP[key]) return {
    bucket: MAP[key], method: p.isOption ? 'Underlying ticker' : reference ? 'Holdings reference' : 'Ticker map', confidence: 'high',
    reason: reference ? `${context}${reference.role}. Assigned to ${MAP[key]} by the holdings reference.` : `${context}${key} is in the explicit ${MAP[key]} ticker map.`, riskFlags,
  }
  const bucket = signals.inverse || signals.leveraged ? 'Leveraged' : signals.income ? 'High Yield' : signals.cef ? 'CEFs' : 'Growth'
  const matched = signals.inverse ? 'inverse exposure' : signals.leveraged ? 'leveraged exposure' : signals.coveredCall ? 'covered-call / option-income strategy' : signals.income ? 'income strategy' : signals.cef ? 'closed-end fund / trust' : ''
  return {
    bucket, method: matched ? 'Name heuristic' : 'Growth fallback', confidence: matched ? 'medium' : 'low',
    reason: matched ? `${context}Name indicates ${matched}; verify the fund mandate.` : `${context}No recognized ticker or strategy name; Growth is an unverified fallback.`, riskFlags,
  }
}

export function bucketOf(p: Position): Bucket {
  return bucketClassification(p).bucket
}

export interface BucketStat {
  bucket: Bucket
  value: number
  count: number
  weight: number // fraction of total
  runRateIncome: number // historical per-share payments scaled to current shares
  yieldValue: number // eligible long equity/ETF market value; options excluded
  yield: number // runRateIncome / yieldValue
}

// Per-bucket allocation value and current-share distribution run-rate yield.
// Pass income when the caller already ran dividendStats for the same records.
export function bucketStats(positions: Position[], transactions: Transaction[], income?: DividendStats): {
  buckets: Record<Bucket, BucketStat>
  total: number
  blendedYield: number
} {
  const now = new Date()
  const localToday = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  const runRateBySym = new Map(
    (income ?? dividendStats(positions, transactions, localToday)).bySymbol.map((s) => [s.symbol, s.projAnnual]),
  )

  const init = (): BucketStat => ({ bucket: 'Growth', value: 0, count: 0, weight: 0, runRateIncome: 0, yieldValue: 0, yield: 0 })
  const buckets = {
    Growth: { ...init(), bucket: 'Growth' as Bucket },
    CEFs: { ...init(), bucket: 'CEFs' as Bucket },
    'High Yield': { ...init(), bucket: 'High Yield' as Bucket },
    Leveraged: { ...init(), bucket: 'Leveraged' as Bucket },
  } as Record<Bucket, BucketStat>

  let total = 0
  // dividendStats combines accounts. Allocate each symbol's run rate by its
  // positive long equity value, independent of account/position ordering.
  const positiveValueBySym = new Map<string, number>()
  for (const p of positions) {
    const value = p.shares * p.lastPrice
    if (!p.isOption && p.shares > 0 && Number.isFinite(value) && value > 0) {
      const key = normTicker(p.symbol)
      positiveValueBySym.set(key, (positiveValueBySym.get(key) ?? 0) + value)
    }
  }
  for (const p of positions) {
    const b = bucketOf(p)
    const value = p.shares * p.lastPrice
    buckets[b].value += value
    buckets[b].count += 1
    total += value
    const key = normTicker(p.symbol)
    if (!p.isOption && p.shares > 0 && Number.isFinite(value) && value > 0) {
      buckets[b].yieldValue += value
      buckets[b].runRateIncome += (runRateBySym.get(key) ?? 0) * value / positiveValueBySym.get(key)!
    }
  }
  let blendedIncome = 0
  let blendedValue = 0
  for (const b of BUCKETS) {
    const s = buckets[b]
    s.weight = total ? s.value / total : 0
    s.yield = s.yieldValue ? s.runRateIncome / s.yieldValue : 0
    blendedIncome += s.runRateIncome
    blendedValue += s.yieldValue
  }
  return { buckets, total, blendedYield: blendedValue ? blendedIncome / blendedValue : 0 }
}

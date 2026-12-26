import type { Bucket } from './buckets'
import { normTicker } from './plan'

export const HOLDINGS_GUIDE_URL = 'https://p2ptrain-cpswo7uz.manus.space/tools'
export const BUCKET_GUIDE: Record<Bucket, { role: string; description: string }> = {
  Growth: { role: 'Long-term anchors', description: 'Stocks, broad funds and diversifiers held for longer-term capital value.' },
  CEFs: { role: 'Compounding & distributions', description: 'Closed-end funds. Review NAV pricing and each fund’s reinvestment terms.' },
  'High Yield': { role: 'Portfolio cash flow', description: 'Income strategies and REITs. Distributions can vary and may include return of capital.' },
  Leveraged: { role: 'Amplified exposure', description: 'Leveraged or inverse instruments. Reset periods and compounding can magnify losses.' },
}

export interface HoldingReference {
  symbol: string
  name: string
  bucket: Bucket
  role: string
  source?: string
  riskFlags?: string[]
}

// Strategy roles from the user-selected holdings guide, expressed as planning
// categories. No guide prices, yields, DRIP elections or margin rates are copied.
export const HOLDING_REFERENCE: HoldingReference[] = [
  ...([
    ['SPYG', 'SPDR Portfolio S&P 500 Growth ETF', 'Broad growth equities'],
    ['MCD', 'McDonald’s', 'Dividend-paying equity'],
    ['COST', 'Costco', 'Consumer equity'],
    ['NVDA', 'NVIDIA', 'Semiconductor equity'],
    ['AMZN', 'Amazon', 'Consumer and cloud equity'],
    ['BRK.B', 'Berkshire Hathaway Class B', 'Diversified company equity'],
    ['MSFT', 'Microsoft', 'Software and cloud equity'],
    ['KGC', 'Kinross Gold', 'Gold-miner equity'],
    ['AAAU', 'Goldman Sachs Physical Gold ETF', 'Gold diversification'],
    ['QQQ', 'Invesco QQQ Trust', 'Nasdaq-100 equity exposure'],
    ['ITA', 'iShares U.S. Aerospace & Defense ETF', 'Aerospace and defense equities'],
    ['AAPL', 'Apple', 'Technology equity'],
  ] as const).map(([symbol, name, role]) => ({ symbol, name, role, bucket: 'Growth' as const })),
  ...([
    ['CLM', 'Cornerstone Strategic Value Fund', 'Equity CEF; review NAV reinvestment'],
    ['CRF', 'Cornerstone Total Return Fund', 'Equity CEF; review NAV reinvestment'],
    ['GOF', 'Guggenheim Strategic Opportunities Fund', 'Multi-sector income CEF'],
    ['ECAT', 'BlackRock ESG Capital Allocation Term Trust', 'Multi-asset term CEF'],
    ['UTG', 'Reaves Utility Income Fund', 'Utilities and infrastructure CEF'],
  ] as const).map(([symbol, name, role]) => ({ symbol, name, role, bucket: 'CEFs' as const, ...(symbol==='UTG'?{source:'https://utilityincomefund.com/'}:{}) })),
  ...([
    ['AMZY', 'YieldMax AMZN Option Income Strategy ETF', 'AMZN-linked option income'],
    ['NVDY', 'YieldMax NVDA Option Income Strategy ETF', 'NVDA-linked option income'],
    ['MSTY', 'YieldMax MSTR Option Income Strategy ETF', 'MSTR-linked option income'],
    ['YMAX', 'YieldMax Universe Fund of Option Income ETFs', 'Multi-fund option income'],
    ['QQQI', 'NEOS Nasdaq-100 High Income ETF', 'Nasdaq-100 option income'],
    ['SPYI', 'NEOS S&P 500 High Income ETF', 'S&P 500 option income'],
    ['BTCI', 'NEOS Bitcoin High Income ETF', 'Bitcoin-linked income'],
    ['NIHI', 'NEOS MSCI EAFE High Income ETF', 'International equity income'],
    ['IAUI', 'NEOS Gold High Income ETF', 'Gold-linked income'],
    ['KSLV', 'Kurv Silver Enhanced Income ETF', 'Silver-linked income'],
    ['XDTE', 'Roundhill S&P 500 0DTE Covered Call Strategy ETF', 'S&P 500 short-dated option income'],
    ['RDTE', 'Roundhill Russell 2000 0DTE Covered Call Strategy ETF', 'Small-cap short-dated option income'],
    ['QDTE', 'Roundhill Innovation-100 0DTE Covered Call Strategy ETF', 'Technology-index short-dated option income'],
    ['IWMY', 'Defiance R2000 Weekly Distribution ETF', 'Small-cap option income'],
    ['QQQY', 'Defiance Nasdaq 100 Weekly Distribution ETF', 'Nasdaq-100 option income'],
    ['MLPI', 'NEOS MLP & Energy Infrastructure High Income ETF', 'Energy infrastructure option income'],
    ['O', 'Realty Income', 'REIT distributions'],
    ['XPAY', 'Roundhill S&P 500 Target 20 Managed Distribution ETF', 'Managed equity distributions'],
  ] as const).map(([symbol, name, role]) => ({ symbol, name, role, bucket: 'High Yield' as const, ...(symbol==='MLPI'?{source:'https://neosfunds.com/mlpi-mlp-high-income-etf/'}:{}) })),
  { symbol:'BRKW', name:'Roundhill BRKB WeeklyPay ETF', bucket:'High Yield', role:'Weekly distributions with amplified equity exposure', riskFlags:['leveraged'], source:'https://www.roundhillinvestments.com/etf/brkw/' },
  ...([
    ['TQQQ', 'ProShares UltraPro QQQ', 'Amplified Nasdaq-100 exposure'],
    ['UPRO', 'ProShares UltraPro S&P 500', 'Amplified S&P 500 exposure'],
    ['SOXL', 'Direxion Daily Semiconductor Bull 3X Shares', 'Amplified semiconductor exposure'],
    ['BITX', '2x Bitcoin ETF', 'Amplified bitcoin exposure'],
  ] as const).map(([symbol, name, role]) => ({ symbol, name, role, bucket:'Leveraged' as const, ...(symbol==='BITX'?{source:'https://www.volatilityshares.com/BITX/'}:{}) })),
]

const referenceBySymbol = new Map(HOLDING_REFERENCE.map(row => [normTicker(row.symbol), row]))
export function holdingReference(symbol: string): HoldingReference | undefined {
  const key=normTicker(symbol)
  return referenceBySymbol.get(key)
}

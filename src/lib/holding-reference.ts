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
    ['CLM', 'Cornerstone Strategic Investment Fund', 'Equity CEF; review NAV reinvestment'],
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

// Issuer policy observations, checked against these public sources on 2026-10-15.
// Policies describe intended cadence, not guaranteed payments or broker elections.
export const ISSUER_INCOME_TERMS:Record<string,{cadence:string;source:string;checkedAt:string;dripTerms?:string;dripSource?:string;termsDate?:string}>={
 CLM:{cadence:'Monthly (managed distribution policy)',source:'https://cornerstonestrategicinvestmentfund.com/assets/pdfs/other-info/Distributions.pdf',checkedAt:'2026-10-15',dripTerms:'New issuer shares use the lower of NAV or the prior five-trading-day average close. At a discount, the agent may buy in the market; commissions and exceptions can apply. Confirm broker participation separately.',dripSource:'https://cornerstonestrategicinvestmentfund.com/assets/pdfs/other-info/Dividend.pdf',termsDate:'2024-02-09'},
 QDTE:{cadence:'Weekly (expected, not guaranteed)',source:'https://www.roundhillinvestments.com/etf/qdte/',checkedAt:'2026-10-15'},
}
export interface HoldingElection {accountId:string;symbol:string;drip:'reinvest'|'cash'|'unknown';cadence:string;terms:string;asOf:string;source:string}
export function validateHoldingElection(raw:unknown,now=Date.now()):HoldingElection{
 if(!raw||typeof raw!=='object')throw new Error('Invalid election evidence')
 const r=raw as HoldingElection
 if(typeof r.accountId!=='string'||!r.accountId||typeof r.symbol!=='string'||! /^[A-Z][A-Z0-9./-]{0,14}$/i.test(r.symbol)||!['reinvest','cash','unknown'].includes(r.drip))throw new Error('Invalid account, ticker or election')
 const date=Date.parse(`${r.asOf}T00:00:00Z`)
 if(!/^\d{4}-\d{2}-\d{2}$/.test(r.asOf)||!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==r.asOf||r.asOf>new Date(now).toISOString().slice(0,10))throw new Error('Invalid evidence date')
 if(typeof r.source!=='string'||r.source.length>1000||!(/^(https:\/\/[^\s]+)$/.test(r.source)||/^document: .{10,}$/i.test(r.source)))throw new Error('Add a source URL or document: with a meaningful reference')
 if(typeof r.cadence!=='string'||r.cadence.length>100||typeof r.terms!=='string'||r.terms.length>1000)throw new Error('Cadence or terms exceed the text limit')
 return {accountId:r.accountId,symbol:normTicker(r.symbol),drip:r.drip,cadence:r.cadence.trim(),terms:r.terms.trim(),asOf:r.asOf,source:r.source.trim()}
}
export function holdingElectionStatus(evidence:HoldingElection|undefined,now=Date.now()){
 if(!evidence)return 'DRIP unavailable · account election not provided'
 try{validateHoldingElection(evidence,now)}catch{return 'DRIP unavailable · evidence failed validation'}
 const stale=now-Date.parse(evidence.asOf)>90*86400000
 return `${stale?'Stale user-recorded':'User-recorded'} DRIP: ${evidence.drip==='reinvest'?'reinvest':evidence.drip==='cash'?'cash':'unknown'} · ${evidence.asOf} · not broker-verified`
}
/** Infer an observation from at least four distinct payment dates; do not turn
 * that observation into an issuer promise. Irregular / special payments abstain. */
export function observedIncomeCadence(dates:string[]):string|null{
 const unique=[...new Set(dates.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))))].sort()
 if(unique.length<4)return null
 const gaps=unique.slice(1).map((d,i)=>(Date.parse(d)-Date.parse(unique[i]))/86400000)
 const inRange=(min:number,max:number)=>gaps.every(d=>d>=min&&d<=max)
 return inRange(4,10)?'Weekly':inRange(11,18)?'Every two weeks':inRange(24,40)?'Monthly':inRange(75,105)?'Quarterly':inRange(165,200)?'Semiannual':inRange(340,390)?'Annual':null
}

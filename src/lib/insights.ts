// ---------- Moving-average rebalance insights (50 / 100 / 200 SMA) ----------
// Turns the raw SMA snapshot (computed server-side from price history) into a
// trend read and a suggested action for each holding. Classic technical setup:
//   - Price above all three SMAs, with 50 > 100 > 200 (bullish alignment) = strong uptrend.
//   - Price below all three, with 50 < 100 < 200 (bearish alignment) = downtrend.
//   - The 200-day is the long-term line in the sand: below it = caution/weak.

import type { Position, SmaSnapshot } from './types'
import { normTicker } from './plan'
import {bucketClassification} from './buckets'

export type Signal = 'strong' | 'healthy' | 'neutral' | 'caution' | 'weak'
export type Action = 'Add' | 'Hold' | 'Watch' | 'Trim'

export interface HoldingInsight {
  positionId: string
  symbol: string
  name: string
  accountId: string
  shares: number
  price: number
  value: number
  sma50: number | null
  sma100: number | null
  sma200: number | null
  vs50: number | null // price / sma − 1
  vs100: number | null
  vs200: number | null
  trend: 'up' | 'down' | 'mixed' | 'n/a' // SMA alignment
  aboveCount: number // how many SMAs price sits above (0–3, of available)
  available: number // how many SMAs are available (history permitting)
  signal: Signal
  action: Action
  score: number // -100..100, higher = stronger
  note: string
  fresh:boolean
  confidence:'high'|'medium'|'low'
  buyEligible:boolean
  riskFlags:string[]
  momentum3m:number|null
  momentum6m:number|null
  scoreBreakdown:{label:string;score:number}[]
}

const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)
const positive=(n:unknown):n is number=>finite(n)&&n>0
const rel=(price:number,sma:number|null)=>positive(price)&&positive(sma)?price/sma-1:null
export interface InsightContext {generatedAt?:string;now?:number}
export function holdingInsight(p:Position,snap:SmaSnapshot|undefined,context:InsightContext={}):HoldingInsight|null {
  if(!snap)return null
  const now=context.now??Date.now()
  const historyDate=snap.asOf??snap.risk?.asOf
  const historyAt=Date.parse(historyDate?`${historyDate}T12:00:00Z`:context.generatedAt??'')
  const generatedAt=Date.parse(context.generatedAt??historyDate??'')
  const fresh=finite(historyAt)&&(!historyDate||historyDate<=new Date(now).toISOString().slice(0,10))&&now-historyAt>=-43200000&&now-historyAt<=7*86400000&&finite(generatedAt)&&now-generatedAt>=-60000&&now-generatedAt<=7*86400000
  const price=positive(snap.price)?snap.price:0
  const sma50=positive(snap.sma50)?snap.sma50:null,sma100=positive(snap.sma100)?snap.sma100:null,sma200=positive(snap.sma200)?snap.sma200:null
  const vs50=rel(price,sma50),vs100=rel(price,sma100),vs200=rel(price,sma200)
  const available=[vs50,vs100,vs200].filter(v=>v!=null).length
  const aboveCount=[vs50,vs100,vs200].filter(v=>v!=null&&v>=0).length
  let trend:HoldingInsight['trend']='n/a'
  if(sma50!=null&&sma100!=null&&sma200!=null)trend=sma50>sma100&&sma100>sma200?'up':sma50<sma100&&sma100<sma200?'down':'mixed'
  const scoreBreakdown:HoldingInsight['scoreBreakdown']=[]
  const add=(label:string,value:number|null|undefined,scale:number,weight:number)=>{if(finite(value))scoreBreakdown.push({label,score:Math.tanh(value/scale)*weight})}
  add('Price vs 50-day',vs50,.08,10);add('Price vs 100-day',vs100,.1,15);add('Price vs 200-day',vs200,.12,20)
  scoreBreakdown.push({label:'Moving-average alignment',score:trend==='up'?15:trend==='down'?-15:0})
  add('1-month momentum',snap.momentum1m,.08,5);add('3-month momentum',snap.momentum3m,.15,15);add('6-month momentum',snap.momentum6m,.25,15)
  add('50-day slope',snap.sma50Slope20,.03,5);add('200-day slope',snap.sma200Slope20,.02,5)
  const riskFlags:string[]=[]
  if(!fresh)riskFlags.push('History is stale, future-dated or missing its date')
  if(available<3||snap.history<200)riskFlags.push('Incomplete 200-session history')
  const stretched=vs50!=null&&vs50>.15||finite(snap.rsi14)&&snap.rsi14>75
  if(stretched){riskFlags.push('Extended price: wait for a better entry');scoreBreakdown.push({label:'Entry extension',score:-15})}
  if(snap.risk?.largeMoveWarning){riskFlags.push('Large price move: review split or price data');scoreBreakdown.push({label:'Price anomaly',score:-20})}
  if(finite(snap.risk?.annualizedVolatility)&&snap.risk.annualizedVolatility>.6){riskFlags.push('High historical volatility');scoreBreakdown.push({label:'Volatility',score:-10})}
  if(finite(snap.drawdownFromHigh)&&snap.drawdownFromHigh<-.3){riskFlags.push('More than 30% below recent high');scoreBreakdown.push({label:'Drawdown',score:-10})}
  let score=Math.round(Math.max(-100,Math.min(100,scoreBreakdown.reduce((sum,row)=>sum+row.score,0))))
  const complete=available===3&&snap.history>=200&&price>0
  const enriched=[snap.momentum1m,snap.momentum3m,snap.momentum6m,snap.sma50Slope20,snap.sma200Slope20,snap.rsi14].filter(finite).length
  const confidence=!fresh||!complete||snap.risk?.largeMoveWarning?'low':enriched>=5?'high':'medium'
  if(!complete)score=Math.max(-25,Math.min(25,score))
  let signal:Signal='neutral',action:Action='Watch'
  if(complete&&fresh){
    signal=vs200!<0?(trend==='down'||aboveCount===0?'weak':'caution'):trend==='up'&&aboveCount===3&&score>=45?'strong':aboveCount>=2&&score>10?'healthy':'neutral'
    action=signal==='weak'?'Trim':signal==='caution'?'Watch':signal==='strong'?'Add':'Hold'
  }
  const buyEligible=complete&&fresh&&!stretched&&!snap.risk?.largeMoveWarning&&(signal==='strong'||signal==='healthy')
  if(stretched||snap.risk?.largeMoveWarning)action='Watch'
  const parts=[vs200!=null?`${vs200>=0?'above':'below'} 200-day (${fmtPct(vs200)})`:'200-day unavailable',trend==='up'?'Averages rising in order':trend==='down'?'Averages falling in order':'Mixed average alignment',finite(snap.momentum3m)?`3-month price return ${fmtPct(snap.momentum3m)}`:'Momentum needs next sync',...riskFlags]
  return {positionId:p.id,symbol:p.symbol,name:p.name,accountId:p.accountId,shares:p.shares,price,value:p.shares*p.lastPrice,sma50,sma100,sma200,vs50,vs100,vs200,trend,aboveCount,available,signal,action,score,note:parts.join(' · '),fresh,confidence,buyEligible,riskFlags,momentum3m:finite(snap.momentum3m)?snap.momentum3m:null,momentum6m:finite(snap.momentum6m)?snap.momentum6m:null,scoreBreakdown:scoreBreakdown.map(r=>({...r,score:Math.round(r.score)}))}
}

function fmtPct(v: number) {
  return `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
}

// Build insights for every current non-option holding, dedup by ticker (summing
// shares across accounts is left per-position so order tickets stay per-account).
export function buildInsights(
  positions: Position[],
  bySymbol: Record<string, SmaSnapshot> | undefined,
  context:InsightContext={},
): HoldingInsight[] {
  if (!bySymbol) return []
  const out: HoldingInsight[] = []
  for (const p of positions) {
    if (p.isOption) continue
    const snap = bySymbol[p.symbol] ?? bySymbol[normTicker(p.symbol)]
    const hi = holdingInsight(p, snap, context)
    if(hi){if(bucketClassification(p).confidence==='low'){hi.buyEligible=false;hi.action='Watch';hi.riskFlags.push('Review bucket assignment');hi.note+=' · Review bucket assignment before adding'}out.push(hi)}
  }
  // Weakest first — the trim candidates surface at the top.
  out.sort((a, b) => a.score - b.score)
  return out
}

export const SIGNAL_STYLE: Record<Signal, { label: string; cls: string }> = {
  strong: { label: 'Strong uptrend', cls: 'text-[#3fd88a] bg-[#123024]' },
  healthy: { label: 'Healthy', cls: 'text-[#7fd0a0] bg-[#132a20]' },
  neutral: { label: 'Neutral', cls: 'text-muted bg-surface-2' },
  caution: { label: 'Caution', cls: 'text-[#f0a94a] bg-[#2a2010]' },
  weak: { label: 'Weak / downtrend', cls: 'text-[#f2607a] bg-[#33161d]' },
}

export const ACTION_STYLE: Record<Action, string> = {
  Add: 'text-[#3fd88a] border-[#1e6b45] bg-[#123024]',
  Hold: 'text-muted border-border bg-surface-2',
  Watch: 'text-[#f0a94a] border-[#5a4520] bg-[#2a2010]',
  Trim: 'text-[#f2607a] border-[#5a1f2a] bg-[#33161d]',
}

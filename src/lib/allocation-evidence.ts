import { normTicker } from './plan'
import type { Bucket } from './buckets'
export const FACTORS = ['sma','totalReturn','income','nav','maintenance','catchUp'] as const
export type Factor = typeof FACTORS[number]
export type FactorWeights = Record<Factor,number>
export const FACTOR_LABELS:Record<Factor,string>={sma:'SMA discount',totalReturn:'Distribution-adjusted return',income:'Income yield',nav:'CEF NAV discount',maintenance:'Broker maintenance',catchUp:'Catch-up'}
export interface AllocationEvidence {
  symbol:string; metric:'return12m'|'return24m'|'incomeYield'|'navDiscount'|'maintenance'; value:number
  asOf:string; startDate?:string; source:string; sourceKind:'issuer'|'broker'; provenance:'user'|'provider'
  method:'market-total-return-cumulative'|'market-total-return-annualized'|'distribution-rate'|'nav-price-pair'|'broker-requirement'
  accountId?:string; nav?:number; marketPrice?:number; yieldBasis?:'market-price'
}
export interface FactorResult {score:number|null;status:'unavailable'|'stale'|'user'|'provider'|'calculated';detail:string;value?:number;source?:string;asOf?:string}
export interface ScoringInput {symbol:string;bucket:Bucket;price:number;sma:number|null;smaFresh:boolean;catchUp:number;evidence:AllocationEvidence[];accountId:string;now?:number}
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
export function validEvidenceDate(value:unknown,now=Date.now()):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false
  const time=Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value&&value<=new Date(now).toISOString().slice(0,10)
}
export function normalizeFactorWeights(raw:Partial<FactorWeights>):FactorWeights {
  const defaults:FactorWeights={sma:20,totalReturn:20,income:15,nav:15,maintenance:10,catchUp:20}
  const values=FACTORS.map(f=>finite(raw?.[f])?Math.max(0,Math.min(100,raw[f]!)):0)
  const total=values.reduce((s,v)=>s+v,0)
  if(!total)return defaults
  // Persist canonical tenths so repeated validate / hydrate / ACK cycles cannot
  // drift floating-point weights and retrigger an endless settings save loop.
  const quotas=values.map(v=>v/total*1000),units=quotas.map(Math.floor)
  let spare=1000-units.reduce((sum,v)=>sum+v,0)
  for(const {i} of quotas.map((v,i)=>({i,remainder:v-units[i]})).sort((a,b)=>b.remainder-a.remainder||a.i-b.i)){if(spare--<=0)break;units[i]++}
  return Object.fromEntries(FACTORS.map((f,i)=>[f,units[i]/10])) as FactorWeights
}
/** Cash distributions retained, without reinvestment. Never relabel this as a
 * reinvested total return or combine it with dividend-adjusted closing prices. */
export function distributionAdjustedReturn(start:number,end:number,distributions:number[]) {
  if(!finite(start)||start<=0||!finite(end)||end<0||distributions.some(v=>!finite(v)||v<0))throw new Error('Invalid price or distributions')
  return (end+distributions.reduce((s,v)=>s+v,0))/start-1
}
/** Positive means discount; negative means premium. Same-date market/NAV only. */
export function navDiscount(price:number,nav:number) {
  if(!finite(price)||price<=0||!finite(nav)||nav<=0)throw new Error('Invalid NAV or market price')
  return (nav-price)/nav
}
export function validateEvidence(raw:unknown,now=Date.now()):AllocationEvidence {
  if(!raw||typeof raw!=='object')throw new Error('Evidence must be an object')
  const r=raw as AllocationEvidence
  if(typeof r.symbol!=='string'||! /^[A-Z][A-Z0-9./-]{0,14}$/i.test(r.symbol.trim()))throw new Error('Invalid ticker')
  if(!validEvidenceDate(r.asOf,now))throw new Error('Invalid or future evidence date')
  if(typeof r.source!=='string'||r.source.length>1000||!(/^(https:\/\/[^\s]+)$/.test(r.source)||/^document: .{10,}$/i.test(r.source)))throw new Error('Source must be an https URL or document: followed by a meaningful document reference')
  if(r.source.startsWith('https:')){const url=new URL(r.source);if(url.username||url.password)throw new Error('Source cannot contain credentials')}
  if(!['issuer','broker'].includes(r.sourceKind)||!['user','provider'].includes(r.provenance))throw new Error('Invalid evidence origin')
  if(!finite(r.value))throw new Error('Invalid value')
  const result:AllocationEvidence={symbol:normTicker(r.symbol),metric:r.metric,value:r.value,asOf:r.asOf,source:r.source.trim(),sourceKind:r.sourceKind,provenance:r.provenance,method:r.method}
  if(r.metric==='return12m'||r.metric==='return24m'){
    if(r.sourceKind!=='issuer'||!['market-total-return-cumulative','market-total-return-annualized'].includes(r.method)||r.value< -1||r.value>100)throw new Error('Use an issuer market-price total return including reinvested distributions; NAV and price-only returns are not supported')
    if(!validEvidenceDate(r.startDate,now))throw new Error('Return period needs a valid start date')
    const start=new Date(`${r.startDate}T00:00:00Z`),end=new Date(`${r.asOf}T00:00:00Z`)
    // Calendar-month arithmetic handles month ends without silently accepting a shorter history.
    const months=r.metric==='return12m'?12:24
    const expected=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()-months,end.getUTCDate()))
    if(Math.abs(start.getTime()-expected.getTime())>3*86400000)throw new Error(`Return period must cover ${months} months (within 3 days)`)
    result.startDate=r.startDate
    if(r.method==='market-total-return-annualized'){result.value=(1+r.value)**(months/12)-1;result.method='market-total-return-cumulative'}
  }else if(r.metric==='incomeYield'){
    if(r.sourceKind!=='issuer'||r.method!=='distribution-rate'||r.yieldBasis!=='market-price'||r.value<0||r.value>5)throw new Error('Income must be an issuer market-price distribution rate from 0 to 500%');result.yieldBasis='market-price'
  }else if(r.metric==='navDiscount'){
    if(r.sourceKind!=='issuer'||r.method!=='nav-price-pair')throw new Error('NAV requires an issuer same-date NAV / market price pair')
    result.value=navDiscount(r.marketPrice!,r.nav!);result.nav=r.nav;result.marketPrice=r.marketPrice
  }else if(r.metric==='maintenance'){
    if(r.sourceKind!=='broker'||r.method!=='broker-requirement'||!r.accountId||typeof r.accountId!=='string'||r.accountId.length>100||r.value<0||r.value>1)throw new Error('Maintenance requires broker evidence for an account and a 0–100% value')
    result.accountId=r.accountId
  }else throw new Error('Unknown evidence metric')
  return result
}
export function importAllocationEvidence(text:string,now=Date.now()):AllocationEvidence[] {
  if(text.length>128000)throw new Error('Import exceeds 128 KB')
  const raw:unknown=JSON.parse(text)
  if(!Array.isArray(raw)||!raw.length||raw.length>250)throw new Error('Import 1–250 evidence records')
  const rows=raw.map(r=>validateEvidence({...r,provenance:'user'},now))
  const keys=rows.map(evidenceKey)
  if(new Set(keys).size!==keys.length)throw new Error('Duplicate ticker / metric / account evidence')
  return rows
}
export const evidenceKey=(r:AllocationEvidence)=>`${normTicker(r.symbol)}|${r.metric}|${r.accountId??''}`
export function mergeAllocationEvidence(previous:AllocationEvidence[],incoming:AllocationEvidence[]) {
  return [...new Map([...previous,...incoming].map(r=>[evidenceKey(r),r])).values()]
}
export function scoreAllocationFactors(input:ScoringInput,rawWeights:FactorWeights,period:'return12m'|'return24m'='return12m') {
  const weights=normalizeFactorWeights(rawWeights),now=input.now??Date.now()
  const clamp=(n:number)=>finite(n)?Math.max(0,Math.min(100,n)):0
  const unavailable=(detail:string):FactorResult=>({score:null,status:'unavailable',detail})
  const fromEvidence=(metric:AllocationEvidence['metric'],map:(v:number)=>number):FactorResult=>{
    const records=input.evidence.filter(r=>normTicker(r.symbol)===normTicker(input.symbol)&&r.metric===metric&&(metric!=='maintenance'||r.accountId===input.accountId)).sort((a,b)=>b.asOf.localeCompare(a.asOf))
    if(!records.length)return unavailable('No dated evidence supplied')
    let r:AllocationEvidence
    try{r=validateEvidence(records[0],now)}catch{return unavailable('Evidence failed validation')}
    const days=(now-Date.parse(`${r.asOf}T00:00:00Z`))/86400000
    const maxDays=metric==='navDiscount'?10:metric==='maintenance'?7:45
    return {score:days<=maxDays?clamp(map(r.value)):null,status:days<=maxDays?r.provenance:'stale',value:r.value,asOf:r.asOf,source:r.source,detail:`${r.provenance==='provider'?'Provider sourced':'User-entered evidence'} · ${r.asOf} · refresh within ${maxDays} days`}
  }
  const factors:Record<Factor,FactorResult>={
    sma:input.smaFresh&&finite(input.sma)&&input.sma>0&&finite(input.price)&&input.price>0?{score:clamp(50+(1-input.price/input.sma)*250),status:'calculated',value:1-input.price/input.sma,detail:'50 points at SMA; ±20% discount/premium spans 100–0'}:unavailable('Fresh selected SMA and price required'),
    totalReturn:fromEvidence(period,v=>50+v/(period==='return12m'?.5:1)*50),
    income:fromEvidence('incomeYield',v=>v/.3*100),
    nav:input.bucket==='CEFs'?fromEvidence('navDiscount',v=>50+v/.2*50):unavailable('CEF-only factor; receives no points in other buckets'),
    maintenance:fromEvidence('maintenance',v=>(1-v)*100),
    catchUp:{score:clamp(input.catchUp),status:'calculated',detail:'Room to equal bucket size, capped by ticker concentration'},
  }
  const coverage=FACTORS.reduce((sum,f)=>sum+(factors[f].score==null?0:weights[f]),0)
  // Keep the full 100% denominator. Unknown inputs cannot earn points and
  // cannot inflate a ranking by silently redistributing their weights.
  const score=FACTORS.reduce((sum,f)=>sum+(factors[f].score??0)*weights[f]/100,0)
  return {score:Math.round(score*10)/10,coverage:Math.round(coverage*10)/10,factors}
}

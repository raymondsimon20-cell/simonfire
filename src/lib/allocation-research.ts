import {BUCKETS,type Bucket} from './buckets'
import {normTicker} from './plan'
import {holdingInsight} from './insights'
import {validEvidenceDate} from './allocation-evidence'
import type {Position,SmaSnapshot} from './types'
import {hasPriorityTrend,type AllocationHolding} from './allocation-engine'
import type {AllocationEvidence as AiAllocationEvidence} from './ai-allocation'
export interface ResearchCandidate {symbol:string;name:string;accountId:string;bucket:Bucket;classificationConfirmed:boolean;price:number;quoteAsOf:string;fetchedAt:string;source:'Schwab';snapshot?:SmaSnapshot;delayed?:boolean}
export const researchTicker=(symbol:string)=>symbol.trim().toUpperCase().replace(/^BRK[./-]?([AB])$/,'BRK.$1')
export function validateResearchCandidate(raw:unknown,now=Date.now()):ResearchCandidate{
  if(!raw||typeof raw!=='object')throw new Error('Invalid candidate')
  const c=raw as ResearchCandidate
  if(typeof c.symbol!=='string'||! /^[A-Z][A-Z0-9./-]{0,14}$/i.test(c.symbol.trim())||typeof c.name!=='string'||!c.name.trim()||c.name.length>200||!c.accountId||!BUCKETS.includes(c.bucket)||typeof c.classificationConfirmed!=='boolean')throw new Error('Candidate needs a ticker, name, account and bucket')
  const age=now-Date.parse(c.fetchedAt)
  if(typeof c.accountId!=='string'||c.accountId.length>100||Array.from(c.accountId).some(ch=>ch.charCodeAt(0)<32||ch.charCodeAt(0)===127)||typeof c.fetchedAt!=='string'||c.fetchedAt.length>40||!/^\d{4}-\d{2}-\d{2}T/.test(c.fetchedAt)||c.source!=='Schwab'||!Number.isFinite(c.price)||c.price<=0||!validEvidenceDate(c.quoteAsOf,now)||!Number.isFinite(age)||age< -60000)throw new Error('Invalid quote or quote date')
  let snapshot:SmaSnapshot|undefined
  if(c.snapshot!==undefined){
    const s=c.snapshot
    if(!s||typeof s!=='object'||normTicker(s.symbol)!==normTicker(c.symbol)||!Number.isSafeInteger(s.history)||s.history<0||s.history>10000||!Number.isFinite(s.price)||s.price!==c.price||(s.history>0&&!validEvidenceDate(s.asOf,now)))throw new Error('Invalid research snapshot ticker, history or date')
    const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0
    if([s.sma50,s.sma100,s.sma200].some(v=>v!==null&&!positive(v))||(s.history<200&&s.sma200!==null)||(s.history<100&&s.sma100!==null)||(s.history<50&&s.sma50!==null))throw new Error('Invalid snapshot SMA evidence')
    snapshot={symbol:researchTicker(c.symbol),price:s.price,history:s.history,sma50:s.sma50,sma100:s.sma100,sma200:s.sma200,...(s.asOf?{asOf:s.asOf}:{})}
    const bounded=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max
    for(const field of ['momentum1m','momentum3m','momentum6m','sma50Slope20','sma200Slope20','rsi14','drawdownFromHigh'] as const){
      const value=s[field]
      if(value===undefined)continue
      const max=field==='rsi14'?100:field==='drawdownFromHigh'?0:1e6
      if(value!==null&&!bounded(value,field==='rsi14'?0:-1,max))throw new Error('Invalid research snapshot indicator')
      snapshot[field]=value
    }
    if(s.risk!==undefined){
      const r=s.risk
      if(!r||!Number.isSafeInteger(r.observations)||r.observations<0||r.observations>10000||(r.observations>0&&!validEvidenceDate(r.asOf,now))||typeof r.largeMoveWarning!=='boolean'||![r.return3m,r.return6m,r.return12m].every(v=>v===null||bounded(v,-1,1e6))||!(r.annualizedVolatility===null||bounded(r.annualizedVolatility,0,1e4))||!(r.maxDrawdown===null||bounded(r.maxDrawdown,-1,0)))throw new Error('Invalid research risk evidence')
      snapshot.risk={asOf:r.asOf,observations:r.observations,return3m:r.return3m,return6m:r.return6m,return12m:r.return12m,annualizedVolatility:r.annualizedVolatility,maxDrawdown:r.maxDrawdown,largeMoveWarning:r.largeMoveWarning}
    }
  }
  return {symbol:researchTicker(c.symbol),name:c.name.trim(),accountId:c.accountId,bucket:c.bucket,classificationConfirmed:c.classificationConfirmed,price:c.price,quoteAsOf:c.quoteAsOf,fetchedAt:new Date(c.fetchedAt).toISOString(),source:'Schwab',...(snapshot?{snapshot}:{}),...(typeof c.delayed==='boolean'?{delayed:c.delayed}:{})}
}
export function researchPosition(c:ResearchCandidate):Position {
  return {id:`research:${c.accountId}:${c.symbol}`,accountId:c.accountId,symbol:c.symbol,name:c.name,shares:0,avgCost:0,lastPrice:c.price,prevClose:c.price,dividendsReceived:0,allocationBucket:c.bucket,allocationBucketSource:'account'}
}
export function candidateHolding(c:ResearchCandidate,account:string,existing:{symbol:string}[],now=Date.now()):AllocationHolding|null{
  try{c=validateResearchCandidate(c,now)}catch{return null}
  if(c.accountId!==account||!c.classificationConfirmed||existing.some(p=>normTicker(p.symbol)===normTicker(c.symbol))||now-Date.parse(c.fetchedAt)>7*86400000||now-Date.parse(c.quoteAsOf)>7*86400000)return null
  const trend=holdingInsight(researchPosition(c),c.snapshot,{generatedAt:c.fetchedAt,now})
  return {symbol:c.symbol,name:c.name,price:c.price,value:0,annualIncome:0,classificationConfidence:'high',trendScore:trend?.score,trendSignal:trend?.signal,trendEligible:trend?.buyEligible??false,trendConfidence:trend?.confidence??'low',riskFlags:trend?.riskFlags??['Fresh 200-session history required'],candidate:true}
}
export async function fetchAllocationResearch(symbol:string):Promise<Omit<ResearchCandidate,'accountId'|'bucket'|'classificationConfirmed'>> {
  if(!/^[A-Z][A-Z0-9./-]{0,14}$/i.test(symbol.trim()))throw new Error('Enter one valid ticker')
  const response=await fetch(`/.netlify/functions/allocation-research?symbol=${encodeURIComponent(researchTicker(symbol))}`,{cache:'no-store',signal:AbortSignal.timeout(25000)})
  const body=await response.json().catch(()=>null)
  if(!response.ok||!body?.ok)throw new Error(body?.error??'Research unavailable; connect Schwab or try again later')
  return body.candidate
}

/** Existing AI evidence stays price-based; distribution evidence is separately
 * labeled in the calculator. Research adds zero current exposure, never shares. */
export function researchAiCandidate(c:ResearchCandidate,row:AllocationHolding,gapWeight:number,asOf:string):AiAllocationEvidence['candidates'][number]{
  const risk=c.snapshot?.risk??null
  const riskAge=Date.parse(asOf)-Date.parse(risk?.asOf??'')
  const eligible=hasPriorityTrend(row)&&row.allocationAllowed!==false&&risk!=null&&risk.return12m!=null&&risk.annualizedVolatility!=null&&!risk.largeMoveWarning&&riskAge>=0&&riskAge<=7*86400000
  return {symbol:c.symbol,bucket:c.bucket,weight:0,distributionYield:null,trend:row.trendSignal??'missing',trendScore:row.trendScore??null,risk,eligible,evidenceScore:eligible?Math.round(Math.max(0,Math.min(100,(row.trendScore??0)-(risk?.annualizedVolatility??0)*20-Math.abs(risk?.maxDrawdown??0)*30))):0,gapWeight}
}

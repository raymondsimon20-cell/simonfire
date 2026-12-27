import {BUCKETS,type Bucket} from './buckets'
import type {AllocationEvidence,FactorWeights} from './allocation-evidence'
import type {AllocationFilterGroup} from './allocation-filters'
import type {ResearchCandidate} from './allocation-research'
import {normTicker} from './plan'
export type AllocationHoldingTargets=Partial<Record<Bucket,Record<string,number>>>
export interface AllocationWorkspace {
 weights:Partial<Record<Bucket,FactorWeights>>;evidence:AllocationEvidence[];candidates:ResearchCandidate[]
 holdingTargets?:AllocationHoldingTargets
 groups:AllocationFilterGroup[];active:AllocationFilterGroup|null;smaWindow:50|100|200;returnWindow:'return12m'|'return24m'
}
export const EMPTY_ALLOCATION_WORKSPACE:AllocationWorkspace={weights:{},holdingTargets:{},evidence:[],candidates:[],groups:[],active:null,smaWindow:200,returnWindow:'return12m'}

/** Targets are bucket percentages. Preserve absent tickers and explicit zeros;
 * normalizing the sum would turn reserved cash into unintended buys. */
export function validateAllocationHoldingTargets(raw:unknown={}):AllocationHoldingTargets {
 const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
 if(!object(raw))throw new Error('Invalid holding targets')
 const result:AllocationHoldingTargets={}
 let count=0
 for(const [bucket,entries] of Object.entries(raw)){
  if(!BUCKETS.includes(bucket as Bucket)||!object(entries))throw new Error('Invalid holding target bucket')
  const targets=new Map<string,number>()
  let sum=0,correction=0
  for(const [ticker,value] of Object.entries(entries)){
   if(++count>250)throw new Error('A workspace supports up to 250 holding targets')
   if(!/^[A-Z][A-Z0-9./-]{0,14}$/i.test(ticker))throw new Error('Invalid holding target ticker')
   const symbol=normTicker(ticker)
   if(targets.has(symbol))throw new Error('Duplicate holding target ticker')
   if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100)throw new Error('Holding targets must be finite percentages from 0 to 100')
   targets.set(symbol,value)
   // Keep exact decimal mixes at the 100% boundary without rounding targets.
   const adjusted=value-correction,next=sum+adjusted
   correction=(next-sum)-adjusted;sum=next
  }
  if(sum>100)throw new Error('Holding targets in a bucket cannot exceed 100 percent')
  result[bucket as Bucket]=Object.fromEntries(targets)
 }
 return result
}

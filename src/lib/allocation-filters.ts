import {normTicker} from './plan'
export interface AllocationFilterGroup {name:string;include:string[];exclude:string[];minScore:number;focusCount:number;maxWeightPct:number}
export const DEFAULT_ALLOCATION_FILTER:AllocationFilterGroup={name:'All eligible',include:[],exclude:[],minScore:0,focusCount:0,maxWeightPct:20}
export function validateFilterGroup(raw:unknown):AllocationFilterGroup {
  if(!raw||typeof raw!=='object')throw new Error('Invalid filter group')
  const r=raw as AllocationFilterGroup
  if(typeof r.name!=='string'||!r.name.trim()||r.name.length>60)throw new Error('Name must be 1–60 characters')
  const symbols=(values:unknown)=>{
    if(!Array.isArray(values)||values.length>100||values.some(v=>typeof v!=='string'||! /^[A-Z][A-Z0-9./-]{0,14}$/i.test(v.trim())))throw new Error('Use at most 100 valid tickers')
    return [...new Set(values.map(normTicker))]
  }
  if(!Number.isFinite(r.minScore)||r.minScore<0||r.minScore>100)throw new Error('Minimum score must be 0–100')
  if(!Number.isInteger(r.focusCount)||r.focusCount<0||r.focusCount>20)throw new Error('Focus count must be 0 (off) or 1–20')
  if(!Number.isFinite(r.maxWeightPct)||r.maxWeightPct<1||r.maxWeightPct>100)throw new Error('Focus size limit must be 1–100%')
  return {name:r.name.trim(),include:symbols(r.include),exclude:symbols(r.exclude),minScore:r.minScore,focusCount:r.focusCount,maxWeightPct:r.maxWeightPct}
}
/** Pass only eligible rows when applying top-N; paused rows must not consume slots. */
export function filterAllocationUniverse<T extends {symbol:string;priorityScore?:number}>(rows:T[],group:AllocationFilterGroup|null):T[]{
  if(!group)return rows
  const g=validateFilterGroup(group),include=new Set(g.include),exclude=new Set(g.exclude)
  const filtered=rows.filter(r=>(!include.size||include.has(normTicker(r.symbol)))&&!exclude.has(normTicker(r.symbol))&&(g.minScore===0||(r.priorityScore??-Infinity)>=g.minScore))
    .sort((a,b)=>(b.priorityScore??-Infinity)-(a.priorityScore??-Infinity)||a.symbol.localeCompare(b.symbol))
  return g.focusCount?filtered.slice(0,g.focusCount):filtered
}

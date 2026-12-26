import {mergeAllocationRecords,type AllocationRecords} from './allocation-persistence'
import type {SharedPreferences} from './api'
type Failure={ok:false;error:string}
/** All bounded merge failures must become UI state, never uncaught errors in a
 * React updater. Neither input is mutated or replaced when a union is too large. */
export function mergeAllocationRecordsForClient(remote:unknown,local:unknown,now=Date.now()):{ok:true;records:AllocationRecords}|Failure{
 try{return {ok:true,records:mergeAllocationRecords(remote,local,now)}}catch{return {ok:false,error:'Shared allocation settings exceed the saved-entry limit or failed validation. Your device settings were kept. Export a backup and reduce saved scopes before retrying.'}}
}
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
function changedMap(remote:Record<string,unknown>|undefined,local:Record<string,unknown>|undefined,baseline:Record<string,unknown>|undefined){
 const result={...remote}
 for(const key of new Set([...Object.keys(local??{}),...Object.keys(baseline??{})]))if(!same(local?.[key],baseline?.[key])){
  if(local&&Object.prototype.hasOwnProperty.call(local,key))result[key]=local[key]
  else delete result[key]
 }
 return result
}
/** Preserve planning edits not yet represented by the last acknowledged shared
 * copy. Only preference fields are returned; financial record arrays are absent. */
export function prepareAllocationHydration(local:SharedPreferences,remote:SharedPreferences,baseline:SharedPreferences,now=Date.now()):{ok:true;preferences:SharedPreferences}|Failure{
 const allocation=mergeAllocationRecordsForClient(remote,local,now)
 if(!allocation.ok)return allocation
 const preferences:SharedPreferences={...remote,...allocation.records}
 if(!same(local.targetAlloc,baseline.targetAlloc))preferences.targetAlloc=local.targetAlloc
 preferences.bucketOverrides=changedMap(remote.bucketOverrides,local.bucketOverrides,baseline.bucketOverrides) as SharedPreferences['bucketOverrides']
 if(local.incomePlan||remote.incomePlan)preferences.incomePlan=changedMap(remote.incomePlan as unknown as Record<string,unknown>,local.incomePlan as unknown as Record<string,unknown>,baseline.incomePlan as unknown as Record<string,unknown>) as unknown as SharedPreferences['incomePlan']
 return {ok:true,preferences}
}

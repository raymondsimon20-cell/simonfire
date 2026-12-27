import {BUCKETS,type Bucket} from './buckets'
import {EMPTY_ALLOCATION_WORKSPACE,validateAllocationHoldingTargets,type AllocationWorkspace} from './allocation-workspace'
import {evidenceKey,normalizeFactorWeights,validateEvidence,FACTORS,type FactorWeights} from './allocation-evidence'
import {validateFilterGroup} from './allocation-filters'
import {validateResearchCandidate} from './allocation-research'
import {validateHoldingElection,type HoldingElection} from './holding-reference'
import {normTicker} from './plan'
import {readReviewCache,type ReviewStorage} from './review-cache'
export interface SavedAllocationWorkspace {updatedAt:string;value:AllocationWorkspace}
export interface SavedHoldingElection {updatedAt:string;value:HoldingElection}
export interface AllocationRecords {allocationWorkspaces:Record<string,SavedAllocationWorkspace>;holdingReferenceElections:Record<string,SavedHoldingElection>}
export const ALLOCATION_CACHE_KEYS={workspaces:'simonfire.allocation.research.v1',elections:'simonfire.allocation.reference-elections.v1'} as const
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const account=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=100&&!Array.from(value).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)
function workspaceScope(scope:string){
 const match=/^(sample|imported|live):(.{1,100})$/.exec(scope)
 if(!match||!account(match[2]))throw new Error('Invalid allocation source / account scope')
 return {source:match[1],accountId:match[2]}
}
export function allocationElectionKey(source:string,accountId:string,symbol:string):string{
 if(!['sample','imported','live'].includes(source)||!account(accountId)||!normTicker(symbol))throw new Error('Invalid reference source / account scope')
 return `${source}:${accountId}:${normTicker(symbol)}`
}
function timestamp(value:unknown,now:number):string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))throw new Error('Invalid allocation edit timestamp')
 const time=Date.parse(value)
 if(!Number.isFinite(time)||time<0||time>now+60000)throw new Error('Invalid or future allocation edit timestamp')
 return new Date(time).toISOString()
}
export function validateAllocationWorkspace(raw:unknown,scope:string,now=Date.now()):AllocationWorkspace{
 const {accountId}=workspaceScope(scope)
 if(!object(raw))throw new Error('Invalid allocation workspace')
 const r=raw
 if(![50,100,200].includes(r.smaWindow as number))throw new Error('SMA window must be 50, 100 or 200')
 if(!['return12m','return24m'].includes(r.returnWindow as string))throw new Error('Invalid total return window')
 if(!object(r.weights)||Object.keys(r.weights).some(b=>!BUCKETS.includes(b as Bucket)))throw new Error('Invalid bucket weights')
 const weights:AllocationWorkspace['weights']={}
 const holdingTargets=validateAllocationHoldingTargets(r.holdingTargets)
 for(const bucket of BUCKETS){
  if(r.weights[bucket]===undefined)continue
  const w=r.weights[bucket]
  if(!object(w)||Object.keys(w).some(f=>!FACTORS.includes(f as typeof FACTORS[number]))||Object.values(w).some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>100))throw new Error('Factor weights must be finite values from 0 to 100')
  weights[bucket]=normalizeFactorWeights(w as Partial<FactorWeights>)
 }
 if(!Array.isArray(r.evidence)||r.evidence.length>250)throw new Error('A workspace supports up to 250 evidence records')
 // Persisted user-supplied JSON cannot confer provider verification.
 const evidence=r.evidence.map(e=>validateEvidence({...e,provenance:'user'},now))
 if(new Set(evidence.map(evidenceKey)).size!==evidence.length)throw new Error('Duplicate evidence in workspace')
 if(accountId!=='all'&&evidence.some(e=>e.accountId&&e.accountId!==accountId))throw new Error('Maintenance evidence belongs to another account scope')
 if(!Array.isArray(r.candidates)||r.candidates.length>100)throw new Error('A workspace supports up to 100 research candidates')
 const candidates=r.candidates.map(c=>validateResearchCandidate(c,now))
 if(accountId!=='all'&&candidates.some(c=>c.accountId!==accountId))throw new Error('Research candidate belongs to another account scope')
 if(new Set(candidates.map(c=>`${c.accountId}|${normTicker(c.symbol)}`)).size!==candidates.length)throw new Error('Duplicate research candidate')
 if(!Array.isArray(r.groups)||r.groups.length>50)throw new Error('A workspace supports up to 50 filter groups')
 const groups=r.groups.map(validateFilterGroup)
 if(new Set(groups.map(g=>g.name)).size!==groups.length)throw new Error('Duplicate filter group name')
 const active=r.active===null?null:validateFilterGroup(r.active)
 return {weights,holdingTargets,evidence,candidates,groups,active,smaWindow:r.smaWindow as AllocationWorkspace['smaWindow'],returnWindow:r.returnWindow as AllocationWorkspace['returnWindow']}
}
function workspaceEntry(raw:unknown,key:string,now:number):SavedAllocationWorkspace{
 if(!object(raw))throw new Error('Invalid saved allocation workspace')
 return {updatedAt:timestamp(raw.updatedAt,now),value:validateAllocationWorkspace(raw.value,key,now)}
}
function electionEntry(raw:unknown,key:string,now:number):SavedHoldingElection{
 if(!object(raw))throw new Error('Invalid saved reference election')
 const value=validateHoldingElection(raw.value,now)
 const source=key.slice(0,key.indexOf(':'))
 if(key!==allocationElectionKey(source,value.accountId,value.symbol))throw new Error('Reference election key does not match its account / source scope')
 return {updatedAt:timestamp(raw.updatedAt,now),value}
}
export function validateAllocationRecords(raw:unknown,now=Date.now()):AllocationRecords{
 if(!object(raw))throw new Error('Invalid allocation settings')
 const read=<T>(field:string,limit:number,validate:(value:unknown,key:string,now:number)=>T):Record<string,T>=>{
  const value=raw[field]
  if(value===undefined)return {}
  if(!object(value)||Object.keys(value).length>limit)throw new Error(`Invalid ${field}: maximum ${limit} saved entries`)
  return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,validate(v,key,now)]))
 }
 return {allocationWorkspaces:read('allocationWorkspaces',100,workspaceEntry),holdingReferenceElections:read('holdingReferenceElections',2000,electionEntry)}
}
/** Disk / older shared payload recovery keeps valid siblings; callers can surface
 * these notices without discarding unrelated financial records. PUT stays strict. */
export function cleanAllocationRecords(raw:unknown,now=Date.now(),issues:string[]=[]):AllocationRecords{
 const result:AllocationRecords={allocationWorkspaces:{},holdingReferenceElections:{}}
 if(!object(raw))return result
 for(const field of ['allocationWorkspaces','holdingReferenceElections'] as const){
  if(raw[field]===undefined)continue
  if(!object(raw[field])){issues.push(`Invalid ${field} were not loaded`);continue}
  const limit=field==='allocationWorkspaces'?100:2000
  for(const [key,value] of Object.entries(raw[field]).slice(0,limit)){
   try{
    if(field==='allocationWorkspaces')result.allocationWorkspaces[key]=workspaceEntry(value,key,now)
    else result.holdingReferenceElections[key]=electionEntry(value,key,now)
   }catch{issues.push(`Invalid saved ${field==='allocationWorkspaces'?'workspace':'reference election'} was not loaded`)}
  }
  if(Object.keys(raw[field]).length>limit)issues.push(`Extra ${field} exceeded the saved-entry limit`)
 }
 return result
}
/** Existing wins ties, including epoch-dated cache migrations. Empty workspace
 * values are real records, so stale tabs cannot resurrect cleared settings. */
export function mergeAllocationRecords(existing:unknown,incoming:unknown,now=Date.now()):AllocationRecords{
 const old=cleanAllocationRecords(existing,now),next=cleanAllocationRecords(incoming,now)
 const merge=<T extends {updatedAt:string}>(a:Record<string,T>,b:Record<string,T>)=>{
  const merged={...a}
  for(const [key,value] of Object.entries(b))if(!merged[key]||Date.parse(value.updatedAt)>Date.parse(merged[key].updatedAt))merged[key]=value
  return merged
 }
 return validateAllocationRecords({allocationWorkspaces:merge(old.allocationWorkspaces,next.allocationWorkspaces),holdingReferenceElections:merge(old.holdingReferenceElections,next.holdingReferenceElections)},now)
}
export function migrateAllocationCaches(saved:unknown,storage:ReviewStorage|null,now=Date.now(),issues:string[]=[]):AllocationRecords{
 const result=cleanAllocationRecords(saved,now,issues)
 const workspaces=readReviewCache<Record<string,unknown>>(storage,ALLOCATION_CACHE_KEYS.workspaces,{})
 const elections=readReviewCache<Record<string,unknown>>(storage,ALLOCATION_CACHE_KEYS.elections,{})
 const epoch='1970-01-01T00:00:00.000Z'
 for(const [key,value] of Object.entries(workspaces))if(!result.allocationWorkspaces[key]){
  if(Object.keys(result.allocationWorkspaces).length>=100){issues.push('Legacy workspace migration reached the saved-entry limit');break}
  try{result.allocationWorkspaces[key]=workspaceEntry({updatedAt:epoch,value},key,now)}catch{issues.push('Invalid legacy allocation workspace was not migrated')}
 }
 for(const [key,value] of Object.entries(elections))if(!result.holdingReferenceElections[key]){
  if(Object.keys(result.holdingReferenceElections).length>=2000){issues.push('Legacy reference migration reached the saved-entry limit');break}
  try{result.holdingReferenceElections[key]=electionEntry({updatedAt:epoch,value},key,now)}catch{issues.push('Invalid legacy reference election was not migrated')}
 }
 return validateAllocationRecords(result,now)
}
export function stampAllocationWorkspace(scope:string,value:AllocationWorkspace,previous?:SavedAllocationWorkspace,now=Date.now()):SavedAllocationWorkspace{
 return {updatedAt:new Date(Math.max(now,Date.parse(previous?.updatedAt??'')+1||0)).toISOString(),value:validateAllocationWorkspace(value??EMPTY_ALLOCATION_WORKSPACE,scope,now)}
}
export function stampHoldingElection(source:string,value:HoldingElection,previous?:SavedHoldingElection,now=Date.now()):SavedHoldingElection{
 const election=validateHoldingElection(value,now)
 allocationElectionKey(source,election.accountId,election.symbol)
 return {updatedAt:new Date(Math.max(now,Date.parse(previous?.updatedAt??'')+1||0)).toISOString(),value:election}
}

/** Restoring an explicitly selected backup is a new settings edit. Older backup
 * formats that lack these fields retain settings instead of silently erasing them. */
export function restoreAllocationRecords(backup:unknown,current:unknown,now=Date.now()):AllocationRecords{
 const restored=validateAllocationRecords(backup,now),existing=cleanAllocationRecords(current,now)
 for(const [scope,entry] of Object.entries(restored.allocationWorkspaces))existing.allocationWorkspaces[scope]=stampAllocationWorkspace(scope,entry.value,existing.allocationWorkspaces[scope],now)
 for(const [key,entry] of Object.entries(restored.holdingReferenceElections))existing.holdingReferenceElections[key]=stampHoldingElection(key.slice(0,key.indexOf(':')),entry.value,existing.holdingReferenceElections[key],now)
 return validateAllocationRecords(existing,now)
}

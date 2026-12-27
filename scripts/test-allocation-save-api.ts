import assert from 'node:assert/strict'
import {loadSharedPreferencesResult,saveSharedPreferencesResult} from '../src/lib/api'
import * as preferencesApi from '../src/lib/api'
import type {SharedPreferences,SharedPreferencesResult} from '../src/lib/api'
import {handlePreferences} from '../netlify/functions/preferences'
import {handleBackups} from '../netlify/functions/backups'
import {EMPTY_ALLOCATION_WORKSPACE,type AllocationWorkspace} from '../src/lib/allocation-workspace'
const empty={ok:true,preferences:null}
const payload={allocationWorkspaces:{'live:all':{updatedAt:new Date(Date.now()-1000).toISOString(),value:EMPTY_ALLOCATION_WORKSPACE}},holdingReferenceElections:{}}
const fetchResponse=(body:unknown,status=200):typeof fetch=>async()=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})
const tick=()=>new Promise(resolve=>setTimeout(resolve,5))
async function until(predicate:()=>boolean){for(let i=0;i<200;i++){if(predicate())return;await tick()}assert.fail('shared save did not settle')}
async function testSaveQueue(){
 const createQueue=(preferencesApi as any).createSharedPreferencesSaveQueue
 assert.equal(typeof createQueue,'function','shared saves need a persistent queue; response cancellation alone permits overlapping writes')
 const baseline:SharedPreferences={...payload,targetAlloc:{Growth:30},transactionOverrides:{retained:{updatedAt:'2026-01-01T00:00:00.000Z',review:{reviewedAt:'2026-01-01T00:00:00.000Z',fingerprint:'retained'}}},historicalBalances:[],statementTransactions:[]}
 let disk:any=structuredClone(baseline),etag=1
 const storage={get:async()=>structuredClone(disk),getWithMetadata:async()=>({data:structuredClone(disk),etag:String(etag)}),setJSON:async(_key:string,value:unknown,options:any)=>{if(options.onlyIfMatch!==String(etag))return {modified:false};disk=structuredClone(value);etag++;return {modified:true}}}
 const patches:SharedPreferences[]=[],release:(()=>void)[]=[],states:string[]=[],acknowledged:SharedPreferences[]=[]
 let active=0,maxActive=0
 const queue=createQueue({debounceMs:0,retryDelays:[0,0],onState:(state:{shared:string})=>states.push(state.shared),onAcknowledged:(ack:SharedPreferences)=>{acknowledged.push(ack)},save:async(patch:SharedPreferences):Promise<SharedPreferencesResult>=>{
  patches.push(patch);active++;maxActive=Math.max(maxActive,active)
  await new Promise<void>(resolve=>release.push(resolve))
  try{return await saveSharedPreferencesResult(patch,async(url,options)=>handlePreferences(new Request('https://local'+url,options),storage))}finally{active--}
 }})
 queue.resume(baseline)
 queue.enqueue({...baseline,targetAlloc:{Growth:40}})
 await until(()=>patches.length===1)
 const reviewAt=payload.allocationWorkspaces['live:all'].updatedAt
 const latest={...baseline,targetAlloc:{Growth:60},transactionOverrides:{...baseline.transactionOverrides,first:{updatedAt:reviewAt,review:{reviewedAt:reviewAt,fingerprint:'first'}},second:{updatedAt:reviewAt,review:{reviewedAt:reviewAt,fingerprint:'second'}}}}
 queue.enqueue({...latest,targetAlloc:{Growth:50}});queue.enqueue(latest)
 await tick();assert.equal(patches.length,1,'new edits wait for the actual request, rather than merely cancelling its response')
 release[0]()
 await until(()=>patches.length===2)
 assert.equal(states.at(-1),'saving','an old response must not claim newer reviews were saved')
 assert.deepEqual(Object.keys(patches[1]).sort(),['targetAlloc','transactionOverrides'],'ongoing edits do not replay unchanged ledger arrays')
 assert.deepEqual(Object.keys(patches[1].transactionOverrides??{}).sort(),['first','second'],'every pending review is sent without retransmitting old reviews')
 release[1]()
 await until(()=>states.at(-1)==='saved')
 assert.equal(maxActive,1);assert.deepEqual(disk.targetAlloc,{Growth:60})
 assert.ok(disk.transactionOverrides.first.review);assert.ok(disk.transactionOverrides.second.review);assert.ok(disk.transactionOverrides.retained.review)
 queue.enqueue(structuredClone(latest));await tick();assert.equal(patches.length,2,'cloned but unchanged preferences do not trigger another shared write')
 assert.equal(acknowledged.length,2)
 queue.enqueue({...latest,keepList:['VOO']});await until(()=>patches.length===3)
 let paused=false;const pausing=queue.pause().then(()=>{paused=true})
 await tick();assert.equal(paused,false,'retry hydration must wait for an in-flight request before reading a new baseline')
 release[2]();await pausing
 const beforeResume=acknowledged.length
 assert.equal(beforeResume,2,'paused generations cannot apply a stale response')
 const retryStates:string[]=[];let attempts=0
 const retry=createQueue({debounceMs:0,retryDelays:[0,0],onState:(state:{shared:string})=>retryStates.push(state.shared),onAcknowledged:()=>{},save:async(patch:SharedPreferences)=>{attempts++;return attempts<3?{ok:false,error:'HTTP 503',retryable:true}:saveSharedPreferencesResult(patch,async(url,options)=>handlePreferences(new Request('https://local'+url,options),storage))}})
 retry.resume(latest);retry.enqueue({...latest,keepList:['QQQ']})
 await until(()=>retryStates.at(-1)==='saved')
 assert.equal(attempts,3,'transient saves get a bounded automatic retry')
 await retry.pause()
 let failures=0;const errors:string[]=[]
 const permanent=createQueue({debounceMs:0,retryDelays:[0,0],onState:(state:{shared:string})=>errors.push(state.shared),onAcknowledged:()=>{},save:async()=>{failures++;return {ok:false,error:'HTTP 413',retryable:false}}})
 permanent.resume(latest);permanent.enqueue({...latest,keepList:['SPY']})
 await until(()=>errors.at(-1)==='error');await tick();assert.equal(failures,1,'validation and oversize failures remain explicit without futile retries')
 await permanent.pause()
 let exhaustedAttempts=0;const exhaustedStates:string[]=[]
 const exhausted=createQueue({debounceMs:0,retryDelays:[0,0],onState:(state:{shared:string})=>exhaustedStates.push(state.shared),onAcknowledged:()=>{},save:async()=>{exhaustedAttempts++;return {ok:false,error:'HTTP 503',retryable:true}}})
 exhausted.resume(latest);exhausted.enqueue({...latest,keepList:['IWM']})
 await until(()=>exhaustedAttempts===3);await tick()
 assert.equal(exhaustedStates.at(-1),'error');assert.equal(exhaustedAttempts,3,'exhausted transient retries leave an explicit failure without an endless write loop')
 await exhausted.pause()
}
async function testLargeSnapshot(){
 const stamp=payload.allocationWorkspaces['live:all'].updatedAt
 const baseline:SharedPreferences={...payload,bucketOverrides:{VOO:'Growth'},statementTransactions:[{accountMask:'1234',month:'2026-01',fileName:'synthetic',importedAt:stamp,complete:true,issues:[],transactions:Array.from({length:1500},(_,i)=>({date:'2026-01-01',type:'Buy',amount:-10,units:1,description:'synthetic '.repeat(100),tags:[],statement:{key:`synthetic-${i}`,fileName:'synthetic',page:1,row:i,date:'2026-01-01'}}))}],transactionOverrides:Object.fromEntries(Array.from({length:3000},(_,i)=>[`synthetic-${i}`,{updatedAt:stamp,review:{reviewedAt:stamp,fingerprint:'synthetic '.repeat(25)+i}}]))}
 let disk:any=structuredClone(baseline),etag=1,uploaded=0,downloaded=0
 const storage={get:async()=>structuredClone(disk),getWithMetadata:async()=>({data:structuredClone(disk),etag:String(etag)}),setJSON:async(_key:string,value:unknown,options:any)=>{if(options.onlyIfMatch!==String(etag))return {modified:false};disk=structuredClone(value);etag++;return {modified:true}}}
 // Deterministic slow-link model: 160 KB/s cannot upload more than 2.4 MB
 // inside the client's 15-second budget. No network calls or real delays.
 const link:typeof fetch=async(url,options)=>{
  const bytes=Buffer.byteLength(String(options?.body??''));uploaded+=bytes
  if(bytes>2400000)throw new DOMException('upload exceeded transfer budget','TimeoutError')
  const response=await handlePreferences(new Request('https://local'+url,options),storage)
  downloaded+=Buffer.byteLength(await response.clone().text())
  return response
 }
 const full=await saveSharedPreferencesResult(baseline,link)
 assert.equal(full.ok,false,'representative full snapshots exhaust the slow upload budget')
 if(!full.ok)assert.equal(full.reason,'timeout','a transfer timeout is distinct from validation or HTTP failure')
 uploaded=0;downloaded=0
 let state='';const queue=preferencesApi.createSharedPreferencesSaveQueue({debounceMs:0,onState:next=>{state=next.shared},onAcknowledged:()=>{},save:patch=>saveSharedPreferencesResult(patch,link)})
 queue.resume(baseline);queue.enqueue({...baseline,bucketOverrides:{VOO:'CEFs'}})
 await until(()=>state==='saved')
 assert.ok(uploaded<1000&&downloaded<1000,'a bucket edit and its authoritative ACK stay small even with a multi-megabyte ledger')
 assert.deepEqual(disk.statementTransactions,baseline.statementTransactions)
 assert.deepEqual(disk.transactionOverrides,baseline.transactionOverrides,'all manual reviews survive the small save')
 await queue.pause()
}
async function main(){
 assert.deepEqual(await loadSharedPreferencesResult(fetchResponse(empty)),empty,'absent preferences are distinguishable from a failed load')
 assert.equal((await loadSharedPreferencesResult(fetchResponse({ok:false},503))).ok,false)
 assert.equal((await loadSharedPreferencesResult(async()=>{throw new Error('offline')})).ok,false)
 const saved=await saveSharedPreferencesResult(payload,fetchResponse({ok:true,preferences:payload}))
 assert.equal(saved.ok,true)
 if(saved.ok)assert.deepEqual(saved.preferences,payload,'the client returns the server authoritative acknowledgement')
 assert.equal((await saveSharedPreferencesResult(payload,fetchResponse({ok:true,preferences:{}}))).ok,false,'old backend acknowledgements cannot falsely claim allocation settings were saved')
 assert.equal((await saveSharedPreferencesResult(payload,fetchResponse({ok:true}))).ok,false,'HTTP success without saved preferences is not a confirmed save')
 assert.equal((await saveSharedPreferencesResult(payload,fetchResponse({ok:false,error:'write_conflict'},409))).ok,false)
 const custom={allocationWorkspaces:{'live:all':{...payload.allocationWorkspaces['live:all'],value:{...EMPTY_ALLOCATION_WORKSPACE,holdingTargets:{Growth:{VOO:60,QQQ:0}}} as AllocationWorkspace}}}
 const stripped=structuredClone(custom);stripped.allocationWorkspaces['live:all'].value.holdingTargets={}
 assert.equal((await saveSharedPreferencesResult(custom,fetchResponse({ok:true,preferences:stripped}))).ok,false,'same timestamp ACK must confirm workspace content, including holding targets')
 const newer=structuredClone(stripped);newer.allocationWorkspaces['live:all'].updatedAt=new Date().toISOString()
 assert.equal((await saveSharedPreferencesResult(custom,fetchResponse({ok:true,preferences:newer}))).ok,true,'a newer authoritative edit may legitimately win')
 const invalid=await saveSharedPreferencesResult({allocationWorkspaces:{'live:all':{...payload.allocationWorkspaces['live:all'],value:{...EMPTY_ALLOCATION_WORKSPACE,smaWindow:75 as 50}}}},fetchResponse({ok:true,preferences:payload}))
 assert.equal(invalid.ok,false)
 if(!invalid.ok)assert.match(invalid.error,/valid|SMA/i,'validation errors must not be mislabeled as a connection problem')
 const review={transactionOverrides:{manual:{updatedAt:payload.allocationWorkspaces['live:all'].updatedAt,review:{reviewedAt:payload.allocationWorkspaces['live:all'].updatedAt,fingerprint:'confirmed manual review'}}}}
 assert.equal((await saveSharedPreferencesResult(review,fetchResponse({ok:true,preferences:{transactionOverrides:{}}}))).ok,false,'a missing manual review is never a saved ACK')
 for(const [status,code] of [[413,'payload_too_large'],[409,'write_conflict'],[503,'preferences_unavailable']] as const){
  const result=await saveSharedPreferencesResult(payload,fetchResponse({ok:false,error:code},status))
  assert.equal(result.ok,false)
  if(!result.ok){assert.match(result.error,new RegExp(String(status)),`HTTP ${status} must be actionable`);assert.equal(result.reason,'http');assert.equal(result.status,status);assert.equal(result.retryable,status!==413)}
 }
 const disk=new Map<string,any>()
 const storage={get:async(key:string)=>disk.get(key)??null,setJSON:async(key:string,value:unknown)=>{disk.set(key,structuredClone(value))},delete:async(key:string)=>{disk.delete(key)}}
 const backup={version:1,accounts:[],positions:[],transactions:[],...payload}
 let response=await handleBackups(new Request('https://local/backups',{method:'POST',body:JSON.stringify({data:backup})}),storage)
 assert.equal(response.status,200)
 const id=(await response.json()).backup.id
 response=await handleBackups(new Request(`https://local/backups?id=${id}`),storage)
 assert.deepEqual((await response.json()).backup,backup,'backup storage and read preserve new settings and all original financial arrays')
 response=await handleBackups(new Request('https://local/backups',{method:'POST',body:JSON.stringify({data:{...backup,allocationWorkspaces:{'live:all':{...payload.allocationWorkspaces['live:all'],value:{...EMPTY_ALLOCATION_WORKSPACE,smaWindow:123}}}}})}),storage)
 assert.equal(response.status,400,'malformed allocation evidence/settings are not stored in backups')
 await testSaveQueue()
 await testLargeSnapshot()
 console.log('allocation save API: strict content/review ACKs, classified failures, serialized/deduplicated edits, bounded retries, large-ledger PATCH and backup roundtrip passed')
}
void main().catch(e=>{console.error(e);process.exitCode=1})

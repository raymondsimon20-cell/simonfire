import assert from 'node:assert/strict'
import {EMPTY_ALLOCATION_WORKSPACE} from '../src/lib/allocation-workspace'
import {validateAllocationWorkspace,validateAllocationRecords,mergeAllocationRecords,migrateAllocationCaches,allocationElectionKey,stampAllocationWorkspace} from '../src/lib/allocation-persistence'
import {writeReviewCache,type ReviewStorage} from '../src/lib/review-cache'
const now=Date.parse('2026-10-15T18:00:00Z')
const workspace={...EMPTY_ALLOCATION_WORKSPACE,weights:{Growth:{sma:2,totalReturn:2,income:2,nav:0,maintenance:2,catchUp:2}}}
const entry={updatedAt:'2026-10-15T17:00:00.000Z',value:workspace}
const election={accountId:'a',symbol:'CLM',drip:'cash' as const,cadence:'Monthly',terms:'Broker account election',asOf:'2026-10-14',source:'document: Schwab October elections screen'}
const key=allocationElectionKey('live',election.accountId,election.symbol)
assert.equal(key,'live:a:CLM')
const valid=validateAllocationWorkspace(workspace,'live:a',now)
assert.ok(Math.abs(Object.values(valid.weights.Growth!).reduce((s,v)=>s+v,0)-100)<1e-8)
assert.throws(()=>validateAllocationWorkspace({...workspace,smaWindow:75},'live:all',now),/SMA/i)
assert.throws(()=>validateAllocationWorkspace({...workspace,evidence:[{symbol:'CLM',metric:'return12m',value:.2,asOf:'2026-10-16'}]},'live:all',now),/date/i)
const forgedEvidence={symbol:'CLM',metric:'incomeYield',value:.1,yieldBasis:'market-price',asOf:'2026-10-14',source:'https://issuer.example/rate',sourceKind:'issuer',provenance:'provider',method:'distribution-rate'}
assert.equal(validateAllocationWorkspace({...workspace,evidence:[forgedEvidence]},'live:all',now).evidence[0].provenance,'user','persistence cannot grant provider verification')
assert.throws(()=>validateAllocationRecords({allocationWorkspaces:{'unknown:all':entry}},now),/scope/i)
assert.throws(()=>validateAllocationRecords({holdingReferenceElections:{'live:b:CLM':{updatedAt:entry.updatedAt,value:election}}},now),/scope|key/i)
const saved=validateAllocationRecords({allocationWorkspaces:{'live:a':entry},holdingReferenceElections:{[key]:{updatedAt:entry.updatedAt,value:election}}},now)
const older=validateAllocationRecords({allocationWorkspaces:{'live:a':{...entry,updatedAt:'2026-10-14T17:00:00.000Z',value:{...workspace,smaWindow:50}}}},now)
assert.equal(mergeAllocationRecords(saved,older,now).allocationWorkspaces['live:a'].value.smaWindow,200,'stale tabs cannot overwrite a newer shared workspace')
assert.equal(mergeAllocationRecords(saved,{allocationWorkspaces:{'live:a':{...entry,value:{...workspace,smaWindow:50}}}},now).allocationWorkspaces['live:a'].value.smaWindow,200,'existing shared record wins equal timestamp')
assert.deepEqual(mergeAllocationRecords(saved,{},now),saved,'older clients omitting fields cannot erase records')
const clear=stampAllocationWorkspace('live:a',EMPTY_ALLOCATION_WORKSPACE,saved.allocationWorkspaces['live:a'],now)
assert.equal(mergeAllocationRecords(saved,{allocationWorkspaces:{'live:a':clear}},now).allocationWorkspaces['live:a'].value.groups.length,0,'an explicit empty workspace remains a saved record')
const memory=new Map<string,string>()
const storage:ReviewStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>{memory.set(k,v)}}
writeReviewCache(storage,'simonfire.allocation.research.v1',{'live:a':{...workspace,smaWindow:50},'sample:all':EMPTY_ALLOCATION_WORKSPACE})
writeReviewCache(storage,'simonfire.allocation.reference-elections.v1',{[key]:election})
const migrated=migrateAllocationCaches(saved,storage,now)
assert.equal(migrated.allocationWorkspaces['live:a'].value.smaWindow,200,'cache cannot replace an existing saved workspace')
assert.equal(migrated.allocationWorkspaces['sample:all'].updatedAt,'1970-01-01T00:00:00.000Z','migration never assigns a current edit timestamp')
assert.deepEqual(migrateAllocationCaches(migrated,storage,now),migrated,'migration is idempotent')
assert.equal(mergeAllocationRecords(saved,migrateAllocationCaches({},storage,now),now).allocationWorkspaces['live:a'].value.smaWindow,200,'shared hydration wins over migrated caches')
assert.deepEqual(migrateAllocationCaches(saved,{...storage,getItem:()=>{throw new Error('unavailable')}},now),saved)
const roundTrip=validateAllocationRecords(JSON.parse(JSON.stringify(saved)),now)
assert.deepEqual(roundTrip,saved,'AppData / backup JSON roundtrip preserves new records')
assert.throws(()=>validateAllocationRecords({allocationWorkspaces:{'live:a':{...entry,updatedAt:'2026-10-16T17:00:00Z'}}},now),/timestamp/i)
assert.throws(()=>validateAllocationWorkspace({...workspace,candidates:[{accountId:'b',symbol:'VOO',name:'Vanguard',bucket:'Growth',classificationConfirmed:true,price:100,quoteAsOf:'2026-10-14',fetchedAt:'2026-10-15T17:00:00Z',source:'Schwab'}]},'live:a',now),/account/i)
console.log('allocation persistence: validation, normalized weights, source/account scope, provenance, stale-write precedence, migration and backup roundtrip passed')
const candidate={symbol:'VOO',name:'Vanguard',accountId:'a',bucket:'Growth',classificationConfirmed:true,price:100,quoteAsOf:'2026-10-14',fetchedAt:'2026-10-15T17:00:00Z',source:'Schwab',snapshot:{symbol:'VOO',price:100,sma50:99,sma100:98,sma200:97,history:252,asOf:'2026-10-14'}}
assert.throws(()=>validateAllocationWorkspace({...workspace,candidates:[{...candidate,snapshot:{...candidate.snapshot,sma200:Infinity}}]},'live:a',now),/snapshot|SMA/i)
assert.throws(()=>validateAllocationWorkspace({...workspace,candidates:[{...candidate,snapshot:{...candidate.snapshot,symbol:'QQQ'}}]},'live:a',now),/snapshot|ticker/i)
assert.throws(()=>validateAllocationWorkspace({...workspace,candidates:[{...candidate,snapshot:{...candidate.snapshot,risk:{asOf:'2026-10-14',observations:252,return12m:NaN}}}]},'live:a',now),/risk/i)
assert.equal('unexpected' in validateAllocationWorkspace({...workspace,candidates:[{...candidate,unexpected:'not persisted'}]},'live:a',now).candidates[0],false)
assert.deepEqual(validateAllocationWorkspace(valid,'live:a',now),valid,'validation of normalized weights is idempotent across sync acknowledgements')
import {restoreAllocationRecords} from '../src/lib/allocation-persistence'
const restored=restoreAllocationRecords(older,saved,now)
assert.equal(restored.allocationWorkspaces['live:a'].value.smaWindow,50,'explicit backup restoration restores the saved value')
assert.ok(Date.parse(restored.allocationWorkspaces['live:a'].updatedAt)>Date.parse(entry.updatedAt),'restoration is a new edit that can sync over the current shared copy')
assert.deepEqual(restoreAllocationRecords({},saved,now),saved,'older backups without these fields retain allocation settings')
const overLimit=new Map<string,string>();const many=Object.fromEntries(Array.from({length:101},(_,i)=>[`live:account-${i}`,EMPTY_ALLOCATION_WORKSPACE]))
writeReviewCache({getItem:k=>overLimit.get(k)??null,setItem:(k,v)=>{overLimit.set(k,v)}},'simonfire.allocation.research.v1',many)
assert.equal(Object.keys(migrateAllocationCaches({}, {getItem:k=>overLimit.get(k)??null,setItem:()=>{}},now).allocationWorkspaces).length,100,'oversized legacy caches cannot throw and reset unrelated AppData')
import {prepareAllocationHydration,mergeAllocationRecordsForClient} from '../src/lib/allocation-sync'
import type {SharedPreferences} from '../src/lib/api'
const baseline={targetAlloc:{Growth:100},bucketOverrides:{'a|VOO':'Growth'},incomePlan:{annualW2Target:0,monthlySpending:0,estimatedTaxRate:20,distributionCutPct:20,cashReserveMonths:6,marginEquityAlertPct:50,concentrationAlertPct:15,incomeCoverageAlertPct:100,allocationSizing:'priority',allocationExpenseReserve:true}} as SharedPreferences
const offline={...baseline,targetAlloc:{Growth:50,CEFs:50},bucketOverrides:{...baseline.bucketOverrides,'a|CLM':'CEFs'},incomePlan:{...baseline.incomePlan,allocationSizing:'equal',allocationExpenseReserve:false}} as SharedPreferences
const remote={...baseline,bucketOverrides:{...baseline.bucketOverrides,'b|GOF':'CEFs'}} as SharedPreferences
const hydrated=prepareAllocationHydration(offline,remote,baseline,now)
assert.equal(hydrated.ok,true)
if(hydrated.ok){assert.deepEqual(hydrated.preferences.targetAlloc,offline.targetAlloc);assert.equal(hydrated.preferences.incomePlan?.allocationSizing,'equal');assert.equal(hydrated.preferences.incomePlan?.allocationExpenseReserve,false);assert.equal(hydrated.preferences.bucketOverrides?.['a|CLM'],'CEFs');assert.equal(hydrated.preferences.bucketOverrides?.['b|GOF'],'CEFs')}
const hundred={allocationWorkspaces:Object.fromEntries(Array.from({length:100},(_,i)=>[`live:a-${i}`,entry]))}
const different={allocationWorkspaces:{'live:remote':entry}}
assert.equal(prepareAllocationHydration(hundred,different,hundred,now).ok,false,'overflow hydration is a visible result, not a thrown React updater error')
assert.equal(mergeAllocationRecordsForClient(different,hundred,now).ok,false,'overflow acknowledgement is a visible result without deleting local entries')
assert.equal(Object.keys(hundred.allocationWorkspaces).length,100)



const targetedWorkspace={...workspace,holdingTargets:{Growth:{'brk.b':60,VOO:0},CEFs:{ABSENT:25}}}
const targetWorkspace=validateAllocationWorkspace(targetedWorkspace,'live:a',now)
assert.deepEqual(targetWorkspace,{...valid,holdingTargets:{Growth:{BRKB:60,VOO:0},CEFs:{ABSENT:25}}},'validation preserves normalized holding targets, including zero and out-of-scope tickers')
const legacyWorkspace={weights:workspace.weights,evidence:[],candidates:[],groups:[],active:null,smaWindow:200,returnWindow:'return12m'}
assert.deepEqual(validateAllocationWorkspace(legacyWorkspace,'live:a',now),{...valid,holdingTargets:{}},'older workspaces default to no holding overrides')
assert.deepEqual(validateAllocationWorkspace(targetWorkspace,'live:a',now),targetWorkspace,'target validation is idempotent')
const invalidTargets:unknown[]=[null,[],{Unknown:{VOO:20}},{Growth:null},{Growth:[]},{Growth:{VOO:NaN}},{Growth:{VOO:Infinity}},{Growth:{VOO:-1}},{Growth:{VOO:101}},{Growth:{VOO:'25'}},{Growth:{VOO:60,QQQ:41}},{Growth:{VOO:25,voo:25}},{Growth:{'BRK.B':25,'BRK/B':25}},{Growth:{'bad ticker':25}},{Growth:{'':25}},{Growth:{'123':25}},{Growth:{['A'.repeat(16)]:25}}]
for(const holdingTargets of invalidTargets)assert.throws(()=>validateAllocationWorkspace({...workspace,holdingTargets},'live:a',now),/holding|target|ticker|bucket/i)
const manyTargets=Object.fromEntries(Array.from({length:250},(_,i)=>[`T${i}`,0]))
assert.doesNotThrow(()=>validateAllocationWorkspace({...workspace,holdingTargets:{Growth:manyTargets}},'live:a',now),'250 targets are supported')
const decimalTargets=Object.fromEntries(Array.from({length:250},(_,i)=>[`T${i}`,.4]))
assert.doesNotThrow(()=>validateAllocationWorkspace({...workspace,holdingTargets:{Growth:decimalTargets}},'live:a',now),'decimal percentages totaling 100 remain valid at the target limit')
assert.throws(()=>validateAllocationWorkspace({...workspace,holdingTargets:{Growth:manyTargets,CEFs:{EXTRA:0}}},'live:a',now),/250|target/i,'the target limit spans all buckets')
assert.doesNotThrow(()=>validateAllocationWorkspace({...workspace,holdingTargets:{Growth:{VOO:100},CEFs:{VOO:100}}},'live:a',now),'target percentages and duplicate checks belong to each bucket')
const targetEntry=stampAllocationWorkspace('live:a',targetWorkspace,entry,now)
const targetRecords=validateAllocationRecords({allocationWorkspaces:{'live:a':targetEntry,'live:b':{updatedAt:entry.updatedAt,value:{...workspace,holdingTargets:{Growth:{VOO:10}}}}}},now)
assert.deepEqual(validateAllocationRecords(JSON.parse(JSON.stringify(targetRecords)),now),targetRecords,'backup JSON retains targets in separate account scopes')
assert.deepEqual(mergeAllocationRecords(targetRecords,saved,now).allocationWorkspaces,targetRecords.allocationWorkspaces,'stale workspaces cannot overwrite holding targets')
const targetRestored=restoreAllocationRecords(targetRecords,saved,now)
assert.deepEqual(targetRestored.allocationWorkspaces['live:a'].value,targetWorkspace,'explicit backup restore retains holding targets')
assert.deepEqual(restoreAllocationRecords({},targetRecords,now),targetRecords,'older backups cannot erase target workspaces')
const targetMemory=new Map<string,string>()
const targetStorage:ReviewStorage={getItem:k=>targetMemory.get(k)??null,setItem:(k,v)=>{targetMemory.set(k,v)}}
writeReviewCache(targetStorage,'simonfire.allocation.research.v1',{'sample:a':targetedWorkspace})
assert.deepEqual(migrateAllocationCaches({},targetStorage,now).allocationWorkspaces['sample:a'].value,targetWorkspace,'cache migration retains target weights')
const clearedTargetEntry=stampAllocationWorkspace('live:a',EMPTY_ALLOCATION_WORKSPACE,targetEntry,now)
assert.deepEqual(mergeAllocationRecords(targetRecords,{allocationWorkspaces:{'live:a':clearedTargetEntry}},now).allocationWorkspaces['live:a'].value.holdingTargets,{},'cleared targets remain a newer saved edit')
console.log('holding target persistence passed: validation, aliases, bounded input, account scopes, legacy defaults, merge, migration and backup')

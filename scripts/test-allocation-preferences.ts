import assert from 'node:assert/strict'
import {handlePreferences} from '../netlify/functions/preferences'
import {EMPTY_ALLOCATION_WORKSPACE} from '../src/lib/allocation-workspace'
const now=Date.now(),newer=new Date(now-1000).toISOString(),older=new Date(now-60000).toISOString()
let data:any={allocationWorkspaces:{'live:all':{updatedAt:newer,value:EMPTY_ALLOCATION_WORKSPACE}},holdingReferenceElections:{},transactionOverrides:{}}
let etag=1,conflict=false,conflictEdit:(()=>void)|undefined
const storage={
 get:async()=>structuredClone(data),
 getWithMetadata:async()=>({data:structuredClone(data),etag:String(etag)}),
 setJSON:async(_key:string,next:unknown,options:any)=>{
  if(conflict){conflict=false;data.allocationWorkspaces['imported:all']={updatedAt:newer,value:EMPTY_ALLOCATION_WORKSPACE};conflictEdit?.();etag++;return {modified:false}}
  if(options.onlyIfMatch!==String(etag))return {modified:false}
  data=structuredClone(next);etag++;return {modified:true}
 },
}
const request=(body:unknown)=>new Request('https://local/preferences',{method:'PUT',body:JSON.stringify(body)})
async function main(){
 let response=await handlePreferences(request({keepList:['VOO']}),storage)
 assert.equal(response.status,200)
 assert.ok(data.allocationWorkspaces['live:all'],'old tabs omitting the new fields preserve them')
 response=await handlePreferences(request({allocationWorkspaces:{'live:all':{updatedAt:older,value:{...EMPTY_ALLOCATION_WORKSPACE,smaWindow:50}}}}),storage)
 assert.equal(response.status,200);assert.equal(data.allocationWorkspaces['live:all'].value.smaWindow,200)
 assert.equal((await response.json()).preferences.allocationWorkspaces['live:all'].updatedAt,newer,'acknowledgement returns authoritative merged settings')
 const before=structuredClone(data)
 response=await handlePreferences(request({allocationWorkspaces:{'live:all':{updatedAt:newer,value:{...EMPTY_ALLOCATION_WORKSPACE,smaWindow:75}}}}),storage)
 assert.equal(response.status,400);assert.deepEqual(data,before,'invalid settings cannot partially overwrite saved preferences')
 conflict=true
 response=await handlePreferences(request({allocationWorkspaces:{'sample:all':{updatedAt:newer,value:EMPTY_ALLOCATION_WORKSPACE}}}),storage)
 assert.equal(response.status,200)
 assert.ok(data.allocationWorkspaces['live:all']);assert.ok(data.allocationWorkspaces['sample:all']);assert.ok(data.allocationWorkspaces['imported:all'],'retry re-merges concurrent scope changes')
 response=await handlePreferences(new Request('https://local/preferences'),storage)
 assert.equal((await response.json()).preferences.allocationWorkspaces['live:all'].value.smaWindow,200)
 assert.equal((await handlePreferences(request([]),storage)).status,400)
 assert.equal((await handlePreferences(new Request('https://local/preferences',{method:'POST'}),storage)).status,405)
 const targets={Growth:{VOO:60,QQQ:0}}
 data.allocationWorkspaces['live:all']={updatedAt:older,value:{...EMPTY_ALLOCATION_WORKSPACE,holdingTargets:targets}}
 const legacyWorkspace:any={...EMPTY_ALLOCATION_WORKSPACE,smaWindow:100};delete legacyWorkspace.holdingTargets
 response=await handlePreferences(request({allocationWorkspaces:{'live:all':{updatedAt:newer,value:legacyWorkspace}}}),storage)
 assert.equal(response.status,200)
 assert.deepEqual(data.allocationWorkspaces['live:all'].value.holdingTargets,targets,'an old tab editing weights must not erase custom holding targets')
 const newest=new Date(now).toISOString()
 response=await handlePreferences(request({allocationWorkspaces:{'live:all':{updatedAt:newest,value:{...legacyWorkspace,holdingTargets:{}}}}}),storage)
 assert.equal(response.status,200)
 assert.deepEqual(data.allocationWorkspaces['live:all'].value.holdingTargets,{},'explicit empty targets are an intentional clear')
 data.allocationWorkspaces['live:all']={updatedAt:older,value:{...EMPTY_ALLOCATION_WORKSPACE,holdingTargets:targets}}
 conflict=true;conflictEdit=()=>{data.allocationWorkspaces['live:all']={updatedAt:newer,value:{...EMPTY_ALLOCATION_WORKSPACE,holdingTargets:{Growth:{VOO:75}}}}}
 response=await handlePreferences(request({allocationWorkspaces:{'live:all':{updatedAt:newest,value:legacyWorkspace}}}),storage)
 assert.equal(response.status,200)
 assert.deepEqual(data.allocationWorkspaces['live:all'].value.holdingTargets,{Growth:{VOO:75}},'legacy target preservation must re-read the latest workspace after a CAS conflict')
 conflictEdit=undefined
 // A PATCH may acknowledge just its submitted fields; existing ledgers and
 // unrelated preferences must survive without being resent or re-cleaned.
 data.statementTransactions=[{accountMask:'1234',month:'2026-01',importedAt:older,complete:true,issues:[],fileName:'synthetic',transactions:[]}]
 data.transactionOverrides={retained:{updatedAt:older,review:{reviewedAt:older,fingerprint:'retained review'}}}
 data.historicalBalances=[{id:'retained history',accountMask:'1234',month:'2026-01',closingEquity:100,importedAt:older}]
 data.keepList=['VOO'];data.tagRules=[{id:'retained rule'}]
 const ledgerBefore=structuredClone(data)
 response=await handlePreferences(new Request('https://local/preferences',{method:'PATCH',body:JSON.stringify({targetAlloc:{Growth:60}})}),storage)
 assert.equal(response.status,200,'small shared edits use PATCH to avoid sending the entire ledger')
 assert.deepEqual((await response.json()).preferences,{targetAlloc:{Growth:60}},'PATCH returns an authoritative acknowledgement of the submitted fields only')
 for(const field of ['statementTransactions','transactionOverrides','historicalBalances','keepList','tagRules'])assert.deepEqual(data[field],ledgerBefore[field],`PATCH retains omitted ${field}`)
 response=await handlePreferences(new Request('https://local/preferences',{method:'PATCH',body:JSON.stringify({transactionOverrides:{newReview:{updatedAt:newer,review:{reviewedAt:newer,fingerprint:'new review'}}}})}),storage)
 assert.equal(response.status,200)
 assert.deepEqual(Object.keys((await response.json()).preferences.transactionOverrides),['newReview'],'a review ACK does not retransmit all prior reviews')
 assert.ok(data.transactionOverrides.retained.review);assert.ok(data.transactionOverrides.newReview.review)
 // The request cleaner bounds incoming rows. It must never truncate the stored
 // union when a small new review is merged into an already larger history.
 data.transactionOverrides=Object.fromEntries(Array.from({length:20001},(_,i)=>[`review-${i}`,{updatedAt:older,review:{reviewedAt:older,fingerprint:`review ${i}`}}]))
 response=await handlePreferences(new Request('https://local/preferences',{method:'PATCH',body:JSON.stringify({transactionOverrides:{added:{updatedAt:newer,review:{reviewedAt:newer,fingerprint:'added'}}}})}),storage)
 assert.equal(response.status,200)
 assert.equal(Object.keys(data.transactionOverrides).length,20002,'a new review must retain every previously saved review, including records beyond the input cleaner limit')
 const reviewsBeforeIncome=structuredClone(data.transactionOverrides)
 const fireIncome={annualSalary:48000,salarySource:'manual',salaryFrequency:'biweekly',incomeSources:[{id:'rent',name:'Rental income',amount:500,frequency:'monthly',enabled:true,startMonth:2,endMonth:12}]}
 response=await handlePreferences(new Request('https://local/preferences',{method:'PATCH',body:JSON.stringify({incomePlan:{fireModels:{'account-391':fireIncome}}})}),storage)
 assert.equal(response.status,200)
 const savedIncome=JSON.parse(JSON.stringify(data.incomePlan.fireModels['account-391']))
 assert.equal(savedIncome.annualSalary,48000);assert.equal(savedIncome.salaryFrequency,'biweekly')
 assert.equal(savedIncome.incomeSources[0].amount,500);assert.equal(savedIncome.incomeSources[0].endMonth,12)
 response=await handlePreferences(new Request('https://local/preferences',{method:'PATCH',body:JSON.stringify({incomePlan:{fireModels:{'account-391':{annualSalary:0,monthlyExpenses:800}}}})}),storage)
 assert.equal(response.status,200)
 assert.equal(data.incomePlan.fireModels['account-391'].annualSalary,48000,'older clients cannot erase manually entered income')
 assert.deepEqual(data.incomePlan.fireModels['account-391'].incomeSources,savedIncome.incomeSources)
 assert.deepEqual(data.transactionOverrides,reviewsBeforeIncome,'income edits retain every manual transaction review')
 response=await handlePreferences(new Request('https://local/preferences',{method:'PATCH',body:JSON.stringify({incomePlan:{fireModels:{'account-391':{...fireIncome,incomeSources:[]}}}})}),storage)
 assert.equal(response.status,200);assert.deepEqual(data.incomePlan.fireModels['account-391'].incomeSources,[])
 console.log('allocation shared preferences: compact PATCH ACKs, retained ledgers/reviews, legacy targets, explicit clears, atomic validation and CAS remerge passed')
}
void main().catch(e=>{console.error(e);process.exitCode=1})

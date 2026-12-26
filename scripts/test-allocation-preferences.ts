import assert from 'node:assert/strict'
import {handlePreferences} from '../netlify/functions/preferences'
import {EMPTY_ALLOCATION_WORKSPACE} from '../src/lib/allocation-workspace'
const now=Date.now(),newer=new Date(now-1000).toISOString(),older=new Date(now-60000).toISOString()
let data:any={allocationWorkspaces:{'live:all':{updatedAt:newer,value:EMPTY_ALLOCATION_WORKSPACE}},holdingReferenceElections:{},transactionOverrides:{}}
let etag=1,conflict=false
const storage={
 get:async()=>structuredClone(data),
 getWithMetadata:async()=>({data:structuredClone(data),etag:String(etag)}),
 setJSON:async(_key:string,next:unknown,options:any)=>{
  if(conflict){conflict=false;data.allocationWorkspaces['imported:all']={updatedAt:newer,value:EMPTY_ALLOCATION_WORKSPACE};etag++;return {modified:false}}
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
 console.log('allocation shared preferences: old clients, stale writes, authoritative ACK, atomic validation and ETag retry passed')
}
void main().catch(e=>{console.error(e);process.exitCode=1})

import assert from 'node:assert/strict'
import {loadSharedPreferencesResult,saveSharedPreferencesResult} from '../src/lib/api'
import {handleBackups} from '../netlify/functions/backups'
import {EMPTY_ALLOCATION_WORKSPACE} from '../src/lib/allocation-workspace'
const empty={ok:true,preferences:null}
const payload={allocationWorkspaces:{'live:all':{updatedAt:new Date(Date.now()-1000).toISOString(),value:EMPTY_ALLOCATION_WORKSPACE}},holdingReferenceElections:{}}
const fetchResponse=(body:unknown,status=200):typeof fetch=>async()=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})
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
 console.log('allocation save API: failed load vs empty, acknowledged merges, offline/error feedback and validated backup roundtrip passed')
}
void main().catch(e=>{console.error(e);process.exitCode=1})

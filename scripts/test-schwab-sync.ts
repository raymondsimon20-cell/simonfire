import {strict as a} from 'node:assert'
import {createSchwabSyncManager} from '../src/lib/schwab-sync-manager'
async function main(){
 let requests=0,applied=0,resolve:((value:any)=>void)|undefined
 const notices:string[]=[]
 const payload={accounts:[],positions:[],transactions:[],broker:'Schwab'}
 const manager=createSchwabSyncManager({status:async()=>({connected:true}),sync:async()=>{requests++;return new Promise(r=>{resolve=r})},disconnect:async()=>true,apply:()=>{applied++},notify:m=>notices.push(m)})
 const auto=manager.initialize(),again=manager.initialize()
 await new Promise(r=>setTimeout(r,0))
 a.equal(requests,1,'StrictMode initialization performs one Schwab sync')
 const click=manager.sync()
 resolve!({ok:true,payload});await Promise.all([auto,again,click])
 a.equal(applied,1,'sidebar, account and connection requests share one import')
 a.equal(manager.getSnapshot().phase,'connected')
 const failed=createSchwabSyncManager({status:async()=>({connected:true}),sync:async()=>({ok:false,error:'refresh_expired'}),disconnect:async()=>false,apply:()=>{throw Error('must not change saved data')},notify:()=>{}})
 await failed.initialize();a.equal(failed.getSnapshot().needsReconnect,true);a.equal(failed.getSnapshot().connected,false)
 a.equal(await failed.disconnect(),false,'failed disconnect cannot claim success')
 const unavailable=createSchwabSyncManager({status:async()=>({connected:false,error:'unavailable'}),sync:async()=>{throw Error('must not attempt sync')},disconnect:async()=>true,apply:()=>{},notify:()=>{}})
 await unavailable.initialize();a.equal(unavailable.getSnapshot().phase,'error');a.equal(unavailable.getSnapshot().needsReconnect,false,'network failures are not expired authorization')
 let changed=0
 const disconnected=createSchwabSyncManager({status:async()=>({connected:false}),sync:async()=>{changed++;return{ok:false}},disconnect:async()=>true,apply:()=>{changed++},notify:()=>{}})
 await disconnected.initialize();await disconnected.sync();a.equal(changed,0,'disconnected sync never simulates portfolio prices')
 let lateApply=0,finish:((value:any)=>void)|undefined
 const racing=createSchwabSyncManager({status:async()=>({connected:true}),sync:()=>new Promise(r=>{finish=r}),disconnect:async()=>true,apply:()=>{lateApply++},notify:()=>{}})
 const pending=racing.initialize();await new Promise(r=>setTimeout(r,0));await racing.disconnect();finish!({ok:true,payload});await pending
 a.equal(lateApply,0,'a response arriving after disconnect cannot import data')
 a.equal(racing.getSnapshot().connected,false)
 const kept=createSchwabSyncManager({status:async()=>({connected:true}),sync:async()=>({ok:true,payload}),disconnect:async()=>false,apply:()=>{},notify:()=>{}})
 await kept.initialize();await kept.disconnect();a.equal(kept.getSnapshot().connected,true,'failed disconnect preserves actual connection state')
 console.log('Shared Schwab sync: single-flight, StrictMode, expiry, failed disconnect, unavailable status and saved-data preservation passed')
}
main().catch(e=>{console.error(e);process.exitCode=1})

import type {SchwabStatus,SyncResult} from './api'
export type SchwabSyncPhase='checking'|'disconnected'|'connected'|'syncing'|'error'|'disconnecting'
export interface SchwabSyncState {phase:SchwabSyncPhase;connected:boolean;needsReconnect:boolean;message:string}
interface Dependencies {
  status:()=>Promise<SchwabStatus>;sync:()=>Promise<SyncResult>;disconnect:()=>Promise<boolean>
  apply:(payload:NonNullable<SyncResult['payload']>)=>void
  notify:(message:string,tone:'success'|'error',detail?:string)=>void
}
// One controller per mounted app: every screen observes and joins the same job.
export function createSchwabSyncManager(deps:Dependencies){
  let state:SchwabSyncState={phase:'checking',connected:false,needsReconnect:false,message:''}
  const listeners=new Set<()=>void>()
  let statusJob:Promise<boolean>|null=null,syncJob:Promise<boolean>|null=null,disconnectJob:Promise<boolean>|null=null,initialJob:Promise<boolean>|undefined
  let generation=0
  const set=(patch:Partial<SchwabSyncState>)=>{state={...state,...patch};listeners.forEach(fn=>fn())}
  function check():Promise<boolean>{
    if(disconnectJob)return Promise.resolve(false)
    if(statusJob)return statusJob
    if(state.phase==='syncing')return Promise.resolve(state.connected)
    const epoch=generation
    set({phase:'checking'})
    statusJob=(async()=>{
      try{
        const result=await deps.status()
        if(epoch!==generation)return false
        if(result.error){set({phase:'error',message:'Schwab connection status is unavailable. Try again.',needsReconnect:false});return false}
        const connected=result.connected&&!result.needsReconnect
        set({phase:connected?'connected':'disconnected',connected,needsReconnect:!!result.needsReconnect,message:connected?'':result.needsReconnect?'Reconnect Schwab to resume syncing.':'Connect Schwab to sync your accounts.'})
        return connected
      }catch{if(epoch===generation)set({phase:'error',message:'Schwab connection status is unavailable. Try again.'});return false}
    })().finally(()=>{statusJob=null})
    return statusJob
  }
  function sync():Promise<boolean>{
    if(syncJob)return syncJob
    if(disconnectJob)return Promise.resolve(false)
    const epoch=generation
    syncJob=(async()=>{
      if(!state.connected&&!(await check()))return false
      if(epoch!==generation)return false
      set({phase:'syncing',message:''})
      try{
        const result=await deps.sync()
        if(epoch!==generation)return false
        if(result.ok&&result.payload&&[result.payload.accounts,result.payload.positions,result.payload.transactions].every(Array.isArray)){
          deps.apply(result.payload)
          const count=result.payload.accounts.length
          const message=`${count} Schwab account${count===1?'':'s'} synced.`
          set({phase:'connected',connected:true,needsReconnect:false,message})
          deps.notify('Schwab synced','success',`${count} accounts · ${result.payload.transactions.length} transactions`)
          return true
        }
        const reconnect=result.error==='not_connected'||result.error==='refresh_expired'
        const message=reconnect?'Reconnect Schwab to resume syncing.':'Could not sync Schwab. Your saved data is unchanged. Try again.'
        set({phase:reconnect?'disconnected':'error',connected:reconnect?false:state.connected,needsReconnect:reconnect,message})
        deps.notify(reconnect?'Reconnect Schwab':'Schwab sync failed','error',message)
        return false
      }catch{
        if(epoch===generation){const message='Could not sync Schwab. Your saved data is unchanged. Try again.';set({phase:'error',message});deps.notify('Schwab sync failed','error',message)}
        return false
      }
    })().finally(()=>{syncJob=null})
    return syncJob
  }
  function disconnect():Promise<boolean>{
    if(disconnectJob)return disconnectJob
    const previous=state.connected
    generation++
    set({phase:'disconnecting',message:''})
    disconnectJob=(async()=>{
      try{
        if(!await deps.disconnect())throw new Error('disconnect_failed')
        set({phase:'disconnected',connected:false,needsReconnect:false,message:'Schwab disconnected. Saved accounts and history are kept.'})
        deps.notify('Schwab disconnected','success','Saved accounts and history are kept.')
        return true
      }catch{set({phase:'error',connected:previous,message:'Could not disconnect Schwab. Try again.'});deps.notify('Could not disconnect Schwab','error');return false}
    })().finally(()=>{disconnectJob=null})
    return disconnectJob
  }
  return {getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn)}},check,sync,disconnect,initialize:()=>initialJob??=(check().then(connected=>connected?sync():false))}
}

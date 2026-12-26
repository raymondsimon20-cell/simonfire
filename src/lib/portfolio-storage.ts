import type {AppData} from './types'

export const LEGACY_PORTFOLIO_KEY='simonfire.data.v1'
const DATABASE='simonfire.portfolio.v1',STORE='snapshots',CURRENT='current'
export type DeviceFailure={ok:false;reason:'quota'|'blocked'|'unavailable'|'invalid';message:string}
export type DeviceSaveResult={ok:true}|DeviceFailure
export type DeviceLoadResult={ok:true;data:AppData|null}|DeviceFailure
export interface SnapshotDatabase {read():Promise<unknown>;write(data:AppData):Promise<void>}
interface LegacyStorage {getItem(key:string):string|null;removeItem(key:string):void}
const isPortfolio=(value:unknown):value is AppData=>!!value&&typeof value==='object'&&(value as AppData).version===1&&['accounts','positions','transactions'].every(key=>Array.isArray((value as unknown as Record<string,unknown>)[key]))
function failure(error:unknown):DeviceFailure{
 const name=error&&typeof error==='object'&&'name' in error?String(error.name):''
 if(name==='QuotaExceededError'||name==='NS_ERROR_DOM_QUOTA_REACHED')return {ok:false,reason:'quota',message:'This device has no space for the portfolio save. Export a backup, free device storage, then retry. Your previous saved copy is kept.'}
 if(name==='SecurityError'||name==='BlockedError')return {ok:false,reason:'blocked',message:'Browser access to the portfolio database is blocked. Keep this page open, allow site storage, and retry saving.'}
 if(name==='DataCloneError'||name==='SyntaxError'||name==='InvalidPortfolio')return {ok:false,reason:'invalid',message:'The portfolio could not be saved or opened because its saved format is invalid. Your previous saved copy is kept.'}
 return {ok:false,reason:'unavailable',message:'The portfolio database is unavailable. Keep this page open, export a backup, and retry saving.'}
}
function invalid(){return Object.assign(new Error('Invalid saved portfolio'),{name:'InvalidPortfolio'})}

/** One serialized writer per mounted app. Full history stays intact; a successful
 * save means the database transaction committed, not merely that put() ran. */
export function createPortfolioStorage(database:SnapshotDatabase,legacy:()=>LegacyStorage|null){
 let queue:Promise<unknown>=Promise.resolve()
 let requested:{data:AppData;promise:Promise<DeviceSaveResult>}|undefined
 let loading:Promise<DeviceLoadResult>|undefined
 const cleanup=()=>{try{legacy()?.removeItem(LEGACY_PORTFOLIO_KEY)}catch{/* Database commit is already authoritative. */}}
 const load=():Promise<DeviceLoadResult>=>{
  if(loading)return loading
  const job=queue.then(async():Promise<DeviceLoadResult>=>{
   try{
    const saved=await database.read()
    if(saved!=null){if(!isPortfolio(saved))throw invalid();return {ok:true,data:saved}}
    const raw=legacy()?.getItem(LEGACY_PORTFOLIO_KEY)
    if(raw==null)return {ok:true,data:null}
    const data:unknown=JSON.parse(raw)
    if(!isPortfolio(data))throw invalid()
    await database.write(data)
    cleanup()
    return {ok:true,data}
   }catch(error){return failure(error)}
  })
  loading=job;queue=job.then(()=>undefined)
  void job.then(()=>{if(loading===job)loading=undefined})
  return job
 }
 const save=(data:AppData):Promise<DeviceSaveResult>=>{
  if(requested?.data===data)return requested.promise
  let snapshot:AppData
  try{if(!isPortfolio(data))throw invalid();snapshot=structuredClone(data)}catch(error){return Promise.resolve(failure(error))}
  const job=queue.then(async():Promise<DeviceSaveResult>=>{
   try{await database.write(snapshot);cleanup();return {ok:true}}catch(error){return failure(error)}
  })
  requested={data,promise:job};queue=job.then(()=>undefined)
  void job.then(result=>{if(!result.ok&&requested?.promise===job)requested=undefined})
  return job
 }
 return {load,save}
}

export function createIndexedDbDatabase(factory:()=>IDBFactory=()=>window.indexedDB):SnapshotDatabase{
 let connection:Promise<IDBDatabase>|undefined
 const open=():Promise<IDBDatabase>=>{
  if(connection)return connection
  const job=new Promise<IDBDatabase>((resolve,reject)=>{
   let settled=false
   const timer=setTimeout(()=>fail(new Error('Portfolio database open timed out')),8000)
   const fail=(error:unknown)=>{if(settled)return;settled=true;clearTimeout(timer);reject(error)}
   try{
    const request=factory().open(DATABASE,1)
    request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE)}
    request.onerror=()=>fail(request.error??new Error('Portfolio database open failed'))
    request.onblocked=()=>fail(Object.assign(new Error('Portfolio database upgrade blocked'),{name:'BlockedError'}))
    request.onsuccess=()=>{
     const db=request.result
     if(settled){db.close();return}
     settled=true;clearTimeout(timer)
     db.onversionchange=()=>{db.close();connection=undefined}
     db.onclose=()=>{connection=undefined}
     resolve(db)
    }
   }catch(error){fail(error)}
  })
  connection=job
  void job.catch(()=>{if(connection===job)connection=undefined})
  return job
 }
 const transact=async(mode:IDBTransactionMode,data?:AppData):Promise<unknown>=>{
  const db=await open()
  return new Promise((resolve,reject)=>{
   let tx:IDBTransaction|undefined,result:unknown,settled=false
   const finish=(error?:unknown)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else resolve(result)}
   const timer=setTimeout(()=>{try{tx?.abort()}catch{/* Already settled. */}finish(new Error('Portfolio database transaction timed out'))},15000)
   try{
    tx=db.transaction(STORE,mode)
    tx.oncomplete=()=>finish()
    tx.onabort=()=>finish(tx?.error??new DOMException('Portfolio save aborted','AbortError'))
    tx.onerror=()=>finish(tx?.error??new Error('Portfolio transaction failed'))
    const request=mode==='readwrite'?tx.objectStore(STORE).put(data,CURRENT):tx.objectStore(STORE).get(CURRENT)
    request.onsuccess=()=>{result=request.result}
    request.onerror=()=>finish(request.error??new Error('Portfolio request failed'))
   }catch(error){try{tx?.abort()}catch{/* Failed before a transaction could start. */}db.close();connection=undefined;finish(error)}
  })
 }
 return {read:()=>transact('readonly'),write:async data=>{await transact('readwrite',data)}}
}
// Constructing this service does not access the browser or open a database.
export const portfolioStorage=createPortfolioStorage(createIndexedDbDatabase(),()=>window.localStorage)

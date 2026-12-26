import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createPortfolioStorage,createIndexedDbDatabase,LEGACY_PORTFOLIO_KEY,type SnapshotDatabase} from '../src/lib/portfolio-storage'
import type {AppData} from '../src/lib/types'
const portfolio=(text=''):AppData=>({version:1,accounts:[],positions:[],transactions:[],connections:[],lastSyncAt:'2026-12-26T12:00:00Z',statementTransactions:[],testHistory:text} as AppData)
function fixture(initial:AppData|null=null){
 let current:unknown=initial,writes=0
 const memory=new Map<string,string>()
 const db:SnapshotDatabase={read:async()=>structuredClone(current),write:async(data)=>{writes++;current=structuredClone(data)}}
 const legacy={getItem:(key:string)=>memory.get(key)??null,removeItem:(key:string)=>{memory.delete(key)}}
 return {db,legacy,memory,get current(){return current},get writes(){return writes}}
}
test('large portfolio saves and reopens without Web Storage or dropping any fields',async()=>{
 const f=fixture(),large=portfolio('x'.repeat(5_365_000))
 const store=createPortfolioStorage(f.db,()=>f.legacy)
 assert.equal((await store.save(large)).ok,true)
 const reopened=await createPortfolioStorage(f.db,()=>f.legacy).load()
 assert.equal(reopened.ok,true)
 if(reopened.ok)assert.deepEqual(reopened.data,large)
})
test('legacy snapshot migrates completely and is removed only after database commit',async()=>{
 const f=fixture(),data=portfolio('legacy');f.memory.set(LEGACY_PORTFOLIO_KEY,JSON.stringify(data))
 let commit!:()=>void
 f.db.write=async value=>{assert.ok(f.memory.has(LEGACY_PORTFOLIO_KEY));await new Promise<void>(r=>commit=r);assert.deepEqual(value,data)}
 const pending=createPortfolioStorage(f.db,()=>f.legacy).load()
 await new Promise(setImmediate)
 assert.ok(f.memory.has(LEGACY_PORTFOLIO_KEY));commit()
 assert.deepEqual(await pending,{ok:true,data});assert.equal(f.memory.has(LEGACY_PORTFOLIO_KEY),false)
})
test('failed migration retains the legacy data and returns an error, never fresh sample data',async()=>{
 const f=fixture();const raw=JSON.stringify(portfolio('keep'));f.memory.set(LEGACY_PORTFOLIO_KEY,raw)
 f.db.write=async()=>{throw new DOMException('full','QuotaExceededError')}
 const result=await createPortfolioStorage(f.db,()=>f.legacy).load()
 assert.equal(result.ok,false);assert.equal(f.memory.get(LEGACY_PORTFOLIO_KEY),raw)
 if(!result.ok)assert.equal(result.reason,'quota')
})
test('committed database snapshot wins over a stale legacy copy',async()=>{
 const f=fixture(portfolio('new'));f.memory.set(LEGACY_PORTFOLIO_KEY,JSON.stringify(portfolio('old')))
 const result=await createPortfolioStorage(f.db,()=>f.legacy).load()
 assert.deepEqual(result,{ok:true,data:portfolio('new')});assert.equal(f.writes,0)
})
test('corrupt stored data and database read failures do not silently reset the app',async()=>{
 const f=fixture();f.memory.set(LEGACY_PORTFOLIO_KEY,'broken json')
 assert.equal((await createPortfolioStorage(f.db,()=>f.legacy).load()).ok,false)
 f.db.read=async()=>{throw new DOMException('blocked','SecurityError')}
 assert.equal((await createPortfolioStorage(f.db,()=>f.legacy).load()).ok,false)
 assert.equal(f.memory.get(LEGACY_PORTFOLIO_KEY),'broken json')
})
test('no saved database or legacy data is the only empty successful load',async()=>{
 const f=fixture();assert.deepEqual(await createPortfolioStorage(f.db,()=>f.legacy).load(),{ok:true,data:null})
})
test('queued writes preserve the newest requested state and deduplicate duplicate effects',async()=>{
 const f=fixture(),store=createPortfolioStorage(f.db,()=>f.legacy),first=portfolio('first'),latest=portfolio('latest')
 const a=store.save(first),duplicate=store.save(first),b=store.save(latest)
 assert.deepEqual(await Promise.all([a,duplicate,b]),[{ok:true},{ok:true},{ok:true}])
 assert.deepEqual(f.current,latest);assert.equal(f.writes,2)
 await store.save(first);assert.deepEqual(f.current,first,'undoing to a previously saved object must write again')
})
test('failed writes can be retried and cleanup failures do not misreport a committed save',async()=>{
 const f=fixture(portfolio('old')),store=createPortfolioStorage(f.db,()=>({...f.legacy,removeItem:()=>{throw new Error('cleanup blocked')}}))
 const write=f.db.write;let fail=true;f.db.write=async d=>{if(fail)throw new DOMException('full','QuotaExceededError');await write(d)}
 const value=portfolio('new');assert.equal((await store.save(value)).ok,false);assert.deepEqual(f.current,portfolio('old'))
 fail=false;assert.equal((await store.save(value)).ok,true);assert.deepEqual(f.current,value)
})
test('overlapping initial reads migrate only once',async()=>{
 const f=fixture();f.memory.set(LEGACY_PORTFOLIO_KEY,JSON.stringify(portfolio('legacy')))
 const store=createPortfolioStorage(f.db,()=>f.legacy)
 await Promise.all([store.load(),store.load()]);assert.equal(f.writes,1)
})
test('a transaction request success does not report saved before transaction completion',async()=>{
 let tx:any,request:any
 const db:any={objectStoreNames:{contains:()=>true},close(){},transaction(){tx={objectStore:()=>({put(){request={};queueMicrotask(()=>request.onsuccess?.({}));return request}})};return tx}}
 const factory:any={open(){const open:any={result:db};queueMicrotask(()=>open.onsuccess?.({}));return open}}
 const database=createIndexedDbDatabase(()=>factory)
 let done=false;const save=database.write(portfolio()).then(()=>{done=true})
 await new Promise(setImmediate);assert.equal(done,false)
 tx.oncomplete?.({});await save;assert.equal(done,true)
})
test('a transaction that aborts after request success is a failed write',async()=>{
 let tx:any
 const db:any={objectStoreNames:{contains:()=>true},close(){},transaction(){tx={error:new DOMException('aborted','AbortError'),objectStore:()=>({put(){const request:any={};queueMicrotask(()=>request.onsuccess?.({}));return request}})};return tx}}
 const factory:any={open(){const open:any={result:db};queueMicrotask(()=>open.onsuccess?.({}));return open}}
 const save=createIndexedDbDatabase(()=>factory).write(portfolio())
 await new Promise(setImmediate);tx.onabort?.({});await assert.rejects(save,/aborted/i)
})
test('manual reviews, clearing a review, and funding decisions persist with large history',async()=>{
 const f=fixture(),data=portfolio('x'.repeat(5_365_000))
 data.transactions=[{id:'reviewed',accountId:'a',date:'2026-12-01',type:'Contribution',description:'Synthetic reviewed deposit',amount:100,units:0,tags:[],review:{reviewedAt:'2026-12-26T12:05:00Z',fingerprint:'unchanged'},fundingReview:{kind:'external',purpose:'funding'}}]
 data.transactionOverrides={'stable-identity':{updatedAt:'2026-12-26T12:05:00Z',review:data.transactions[0].review,fundingReview:data.transactions[0].fundingReview}}
 const storage=createPortfolioStorage(f.db,()=>f.legacy)
 assert.equal((await storage.save(data)).ok,true)
 const reopened=await createPortfolioStorage(f.db,()=>f.legacy).load()
 assert.equal(reopened.ok,true)
 if(reopened.ok){assert.deepEqual(reopened.data?.transactions[0].review,data.transactions[0].review);assert.deepEqual(reopened.data?.transactionOverrides,data.transactionOverrides)}
 const unreviewed=structuredClone(data);unreviewed.transactions[0].review=null;unreviewed.transactionOverrides!['stable-identity'].review=null
 assert.equal((await storage.save(unreviewed)).ok,true)
 const afterUndo=await createPortfolioStorage(f.db,()=>f.legacy).load()
 assert.equal(afterUndo.ok,true)
 if(afterUndo.ok)assert.equal(afterUndo.data?.transactions[0].review,null)
})

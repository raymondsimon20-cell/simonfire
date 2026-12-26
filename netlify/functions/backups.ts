import {validateAllocationRecords} from '../../src/lib/allocation-persistence'
import { getStore } from '@netlify/blobs'
import { json } from './lib/schwab'

const store = () => getStore('simonfire-backups')
const indexKey = 'index-v1'

export interface BackupStorage {get(key:string,options:{type:'json'}):Promise<any>;setJSON(key:string,value:unknown):Promise<unknown>;delete(key:string):Promise<void>}
export async function handleBackups(request:Request,storage:BackupStorage=store()):Promise<Response> {
  if (request.method === 'GET') {
    const rawIndex=await storage.get(indexKey,{type:'json'}).catch(()=>null)
    const index=Array.isArray(rawIndex)?rawIndex:[]
    const id = new URL(request.url).searchParams.get('id')
    if (!id) return json({ ok: true, backups: index })
    const backup = await storage.get(`backup-${id}`, { type: 'json' }).catch(() => null)
    return backup ? json({ ok: true, backup }) : json({ ok: false, error: 'not_found' }, 404)
  }
  if (request.method === 'POST') {
    const length = Number(request.headers.get('content-length') ?? 0)
    if (length > 6_000_000) return json({ ok: false, error: 'payload_too_large' }, 413)
    const raw=await request.text().catch(()=>null)
    if(raw&&new TextEncoder().encode(raw).length>6_000_000)return json({ok:false,error:'payload_too_large'},413)
    let body:any;try{body=raw?JSON.parse(raw):null}catch{body=null}
    if (!body?.data || body.data.version !== 1) return json({ ok: false, error: 'invalid_backup' }, 400)
    try{body.data={...body.data,...validateAllocationRecords(body.data)}}catch{return json({ok:false,error:'invalid_allocation_settings_in_backup'},400)}
    const id = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14)
    const metadata = { id, createdAt: new Date().toISOString(), reason: String(body.reason ?? 'Automatic backup').slice(0, 80), positions: body.data.positions?.length ?? 0, transactions: body.data.transactions?.length ?? 0 }
    const rawIndex=await storage.get(indexKey,{type:'json'}).catch(()=>null)
    const index=Array.isArray(rawIndex)?rawIndex:[]
    const next = [metadata, ...index].slice(0, 7)
    await storage.setJSON(`backup-${id}`, body.data)
    await storage.setJSON(indexKey, next)
    for (const old of index.slice(6)) await storage.delete(`backup-${old.id}`).catch(() => undefined)
    return json({ ok: true, backup: metadata })
  }
  return json({ ok: false, error: 'method_not_allowed' }, 405)
}

export default (request:Request)=>handleBackups(request).catch(()=>json({ok:false,error:'backup_unavailable'},503))

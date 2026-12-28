// Client for the Schwab Netlify Functions. These only exist when deployed to
// Netlify (or running `netlify dev`); in a plain Vite/demo build the calls fail
// gracefully and the UI falls back to CSV import.
import type { ImportPayload } from './store'
import {validateAllocationRecords} from './allocation-persistence'
import {cleanTransactionOverrides} from './transaction-overrides'
import type { AppData, HistoricalBalance, MonthlyBalanceSnapshot, SnapshotStatus } from './types'

const FN = '/.netlify/functions'

export async function loadBalanceHistory(): Promise<{ snapshots: MonthlyBalanceSnapshot[]; status?: SnapshotStatus } | null> {
  try {
    const response = await fetch(`${FN}/balance-history`)
    if (!response.ok) return null
    const body = await response.json()
    return body.ok && Array.isArray(body.snapshots) ? { snapshots: body.snapshots, status: body.status ?? undefined } : null
  } catch { return null }
}

export type SharedPreferences = Pick<AppData, 'statementTransactions' | 'bucketOverrides' | 'tagRules' | 'symbolRules' | 'targetAlloc' | 'keepList' | 'soldSymbols' | 'incomePlan' | 'spendingExclusions' | 'realizedPlOverrides' | 'csvPositionAuthority' | 'csvTransactionAuthority' | 'importHistory' | 'freshnessThresholds' | 'savedTransactionViews' | 'transactionOverrides' | 'accountOpenMonths' | 'allocationWorkspaces' | 'holdingReferenceElections'> & { historicalBalances?: HistoricalBalance[] }

export type SharedPreferencesResult = {ok:true;preferences:SharedPreferences|null}|{ok:false;error:string;reason?:'http'|'timeout'|'network'|'validation'|'acknowledgement';status?:number;retryable?:boolean}
function samePreferenceValue(a:unknown,b:unknown):boolean{
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const left=a as Record<string,unknown>,right=b as Record<string,unknown>,keys=Object.keys(left)
  return keys.length===Object.keys(right).length&&keys.every(key=>Object.hasOwn(right,key)&&samePreferenceValue(left[key],right[key]))
}
export async function loadSharedPreferencesResult(fetcher:typeof fetch=fetch):Promise<SharedPreferencesResult>{
  try{
    const response=await fetcher(`${FN}/preferences`,{cache:'no-store',signal:AbortSignal.timeout(15000)})
    const body=await response.json().catch(()=>null)
    if(!response.ok||body?.ok!==true||!(body.preferences===null||body.preferences&&typeof body.preferences==='object'&&!Array.isArray(body.preferences)))return {ok:false,error:'Shared settings could not be loaded. Your local settings are kept; retry before syncing.'}
    return {ok:true,preferences:body.preferences}
  }catch{return {ok:false,error:'Shared settings are unavailable. Your local settings are kept; retry when connected.'}}
}
export async function saveSharedPreferencesResult(preferences:SharedPreferences,fetcher:typeof fetch=fetch):Promise<SharedPreferencesResult>{
  let requested:ReturnType<typeof validateAllocationRecords>
  try{requested=validateAllocationRecords(preferences)}catch(e){return {ok:false,reason:'validation',retryable:false,error:`Shared settings failed validation: ${e instanceof Error?e.message:'invalid allocation settings'}. Your local copy is kept.`}}
  try{
    // PATCH is deliberately distinct from legacy PUT: an older function must
    // fail explicitly rather than reset omitted preferences to its defaults.
    const signal=AbortSignal.timeout(15000)
    const response=await fetcher(`${FN}/preferences`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(preferences),signal})
    const body=await response.json().catch(()=>null)
    if(signal.aborted)throw signal.reason
    if(!response.ok){
      const detail=response.status===413?'The shared update is too large.':response.status===409?'Another device changed shared settings; retry saving.':response.status===503?'Shared storage is temporarily unavailable.':response.status===405?'Update the deployed preferences function to support smaller shared saves.':typeof body?.error==='string'?body.error:'The server rejected the shared update.'
      return {ok:false,reason:'http',status:response.status,retryable:[408,409,429,500,502,503,504].includes(response.status),error:`Shared settings were not saved (HTTP ${response.status}). ${detail} Your local copy is kept.`}
    }
    const unconfirmed=():SharedPreferencesResult=>({ok:false,reason:'acknowledgement',retryable:false,error:'Shared save did not confirm the submitted settings. Update the deployed preferences function and retry. Your local copy is kept.'})
    if(body?.ok!==true||!body.preferences||typeof body.preferences!=='object'||Array.isArray(body.preferences)||Object.keys(preferences).some(field=>!Object.hasOwn(body.preferences,field)))return unconfirmed()
    let acknowledged:ReturnType<typeof validateAllocationRecords>
    try{acknowledged=validateAllocationRecords(body.preferences)}catch{return unconfirmed()}
    for(const field of ['allocationWorkspaces','holdingReferenceElections'] as const)for(const [key,entry] of Object.entries(requested[field])){
      const saved=acknowledged[field][key]
      if(!saved||Date.parse(saved.updatedAt)<Date.parse(entry.updatedAt)||(saved.updatedAt===entry.updatedAt&&!samePreferenceValue(saved.value,entry.value)))return unconfirmed()
    }
    const reviews=cleanTransactionOverrides(body.preferences.transactionOverrides)
    for(const [key,entry] of Object.entries(preferences.transactionOverrides??{})){
      const saved=reviews[key]
      if(!saved||Date.parse(saved.updatedAt)<Date.parse(entry.updatedAt)||(Date.parse(saved.updatedAt)===Date.parse(entry.updatedAt)&&!samePreferenceValue(saved,entry)))return unconfirmed()
    }
    return {ok:true,preferences:body.preferences}
  }catch(e){
    const timeout=e instanceof Error&&(e.name==='TimeoutError'||e.name==='AbortError')
    return {ok:false,reason:timeout?'timeout':'network',retryable:true,error:timeout?'Shared save timed out after 15 seconds; the server may still finish it. Your local copy is kept; retry saving.':'Shared settings could not reach the server. Your local copy is kept; retry when connected.'}
  }
}
export async function loadSharedPreferences():Promise<SharedPreferences|null>{
  const result=await loadSharedPreferencesResult();return result.ok?result.preferences:null
}
export async function saveSharedPreferences(preferences:SharedPreferences):Promise<boolean>{return (await saveSharedPreferencesResult(preferences)).ok}

type SharedSaveState={shared:'saving'|'saved'|'error';message?:string;lastSyncedAt?:string}
interface SharedSaveQueueOptions {
  save?:(preferences:SharedPreferences)=>Promise<SharedPreferencesResult>
  onState:(state:SharedSaveState)=>void
  onAcknowledged:(preferences:SharedPreferences)=>void|string
  debounceMs?:number
  retryDelays?:number[]
}
type PreferenceSnapshot={preferences:SharedPreferences;encoded:Map<string,string|undefined>}
const preferenceSnapshot=(preferences:SharedPreferences):PreferenceSnapshot=>({preferences,encoded:new Map(Object.entries(preferences).map(([field,value])=>[field,JSON.stringify(value)]))})
const sameSnapshot=(a:PreferenceSnapshot,b:PreferenceSnapshot)=>a.encoded.size===b.encoded.size&&[...a.encoded].every(([field,value])=>b.encoded.get(field)===value)
function preferencePatch(baseline:PreferenceSnapshot,next:PreferenceSnapshot):SharedPreferences{
  const patch:Record<string,unknown>={}
  for(const [field,encoded] of next.encoded){
    if(baseline.encoded.get(field)===encoded)continue
    const value=next.preferences[field as keyof SharedPreferences]
    if(['transactionOverrides','allocationWorkspaces','holdingReferenceElections'].includes(field)){
      const old=(baseline.preferences[field as keyof SharedPreferences]??{}) as Record<string,unknown>
      const changed=Object.fromEntries(Object.entries(value??{}).filter(([key,entry])=>!samePreferenceValue(old[key],entry)))
      if(Object.keys(changed).length)patch[field]=changed
    }else patch[field]=value
  }
  return patch as SharedPreferences
}
/** One request at a time, independent of React effect cleanup. Keep the newest
 * immutable local snapshot and compare against the last confirmed local values;
 * authoritative ACKs never become a replacement financial ledger. */
export function createSharedPreferencesSaveQueue(options:SharedSaveQueueOptions){
  const save=options.save??saveSharedPreferencesResult,debounce=options.debounceMs??350,retries=options.retryDelays??[1000,3000]
  let baseline=preferenceSnapshot({}),latest:PreferenceSnapshot|null=null,enabled=false,generation=0,failures=0
  let timer:ReturnType<typeof setTimeout>|undefined,running:Promise<void>|undefined
  const clearTimer=()=>{if(timer!==undefined)clearTimeout(timer);timer=undefined}
  const saved=()=>options.onState({shared:'saved',lastSyncedAt:new Date().toISOString()})
  const schedule=(delay:number)=>{clearTimer();timer=setTimeout(run,delay)}
  function run(){
    timer=undefined
    if(!enabled||running||!latest)return
    const submitted=latest,patch=preferencePatch(baseline,submitted),version=generation
    if(!Object.keys(patch).length){baseline=submitted;saved();return}
    options.onState({shared:'saving'})
    let nextDelay:number|undefined
    running=(async()=>{
      const result=await save(patch).catch(():SharedPreferencesResult=>({ok:false,error:'Shared settings could not reach the server. Your local copy is kept.',reason:'network',retryable:true}))
      if(!enabled||version!==generation)return
      if(!result.ok){
        options.onState({shared:'error',message:result.error})
        failures++
        if(result.retryable&&failures<=retries.length)nextDelay=retries[failures-1]
        else if(latest&&!sameSnapshot(latest,submitted))nextDelay=debounce
        return
      }
      const error=options.onAcknowledged(result.preferences??{})
      if(error){options.onState({shared:'error',message:error});return}
      baseline=submitted;failures=0
      if(latest&&Object.keys(preferencePatch(baseline,latest)).length){options.onState({shared:'saving'});nextDelay=debounce}
      else saved()
    })().finally(()=>{running=undefined;if(enabled&&version===generation&&nextDelay!==undefined)schedule(nextDelay)})
  }
  return {
    // Hydration/retry waits for the outstanding request instead of racing it.
    async pause(){enabled=false;generation++;clearTimer();await running},
    resume(preferences:SharedPreferences){baseline=preferenceSnapshot(preferences);latest=null;failures=0;enabled=true},
    enqueue(preferences:SharedPreferences){
      const snapshot=preferenceSnapshot(preferences)
      if(latest&&sameSnapshot(latest,snapshot))return
      latest=snapshot;failures=0
      if(!enabled)return
      if(running||Object.keys(preferencePatch(baseline,snapshot)).length)options.onState({shared:'saving'})
      if(!running)schedule(debounce)
    },
  }
}

export interface BackupMetadata { id: string; createdAt: string; reason: string; positions: number; transactions: number }
export async function saveBackup(data: AppData, reason = 'Automatic daily backup'): Promise<boolean> {
  try { return (await fetch(`${FN}/backups`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, reason }) })).ok } catch { return false }
}
export async function listBackups(): Promise<BackupMetadata[]> {
  try { const response = await fetch(`${FN}/backups`); return response.ok ? (await response.json()).backups ?? [] : [] } catch { return [] }
}
export async function loadBackup(id: string): Promise<AppData | null> {
  try { const response = await fetch(`${FN}/backups?id=${encodeURIComponent(id)}`); return response.ok ? (await response.json()).backup ?? null : null } catch { return null }
}

export const schwabLoginUrl = `${FN}/schwab-login`

export interface SchwabStatus {
  error?: string
  connected: boolean
  needsReconnect?: boolean
}

export async function schwabStatus(): Promise<SchwabStatus> {
  try {
    const r = await fetch(`${FN}/schwab-status`,{cache:'no-store',signal:AbortSignal.timeout(15000)})
    if (!r.ok) return { connected: false,error:'unavailable' }
    const body=await r.json()
    return typeof body?.connected==='boolean'?body:{connected:false,error:'unavailable'}
  } catch {
    return { connected: false,error:'unavailable' }
  }
}

export interface SyncResult {
  ok: boolean
  error?: string
  payload?: ImportPayload
}

export async function schwabSync(): Promise<SyncResult> {
  try {
    const r = await fetch(`${FN}/schwab-sync`,{cache:'no-store',signal:AbortSignal.timeout(120000)})
    const d = await r.json().catch(() => ({ ok: false, error: 'bad_response' }))
    if (!d.ok) return { ok: false, error: d.error || `HTTP ${r.status}` }
    return {
      ok: true,
      payload: {
        accounts: d.accounts,
        positions: d.positions,
        transactions: d.transactions,
        broker: d.broker || 'Schwab',
        twr: d.twr,
        insights: d.insights,
        balanceSnapshots: d.balanceSnapshots,
        snapshotStatus: d.snapshotStatus,
        accountSyncCoverage: d.accountSyncCoverage,
      },
    }
  } catch {
    return { ok: false, error: 'unreachable' }
  }
}

export async function schwabDisconnect(): Promise<boolean> {
  try {
    const response=await fetch(`${FN}/schwab-disconnect`,{method:'POST',signal:AbortSignal.timeout(15000)})
    return response.ok&&(await response.json()).ok===true
  } catch {return false}
}

export interface EquityOrder {
  session: 'NORMAL'
  duration: 'DAY'
  orderType: 'MARKET' | 'LIMIT'
  price?: string
  orderStrategyType: 'SINGLE'
  orderLegCollection: [{
    instruction: 'BUY'
    quantity: number
    instrument: { symbol: string; assetType: 'EQUITY' }
  }]
}

export interface OptionOrder {
  session: 'NORMAL'
  duration: 'DAY'
  orderType: 'LIMIT'
  price: string
  orderStrategyType: 'SINGLE'
  orderLegCollection: [{
    instruction: 'BUY_TO_OPEN' | 'SELL_TO_CLOSE'
    quantity: number
    instrument: { symbol: string; assetType: 'OPTION' }
  }]
}

export type { SurvivalPolicy } from './survival-policy'
import type { OrderModeledRisk, SurvivalPolicy } from './survival-policy'

export interface SchwabOrderResult {
  ok: boolean
  error?: unknown
  preview?: unknown
  preflight?: {
    waitingForMarket?: boolean
    estimatedSpend?: number | null
    quoteAgeSeconds?: number | null
    quoteSymbol?: string | null
    modeledRisk?: OrderModeledRisk | null
    executable: boolean
    checkedAt: number
    quantity: number
    heldQuantity: number | null
    bid: number | null
    ask: number | null
    quoteTime: number | null
    maintenanceRequirement: number | null
    maintenanceExcess: number | null
    estimatedPremium: number
    issues: string[]
  }
  quantity?: number | null
  filledQuantity?: number | null
  remainingQuantity?: number | null
  orderId?: string
  status?: string
}

async function orderRequest(body: Record<string, unknown>): Promise<SchwabOrderResult> {
  try {
    const r = await fetch(`${FN}/schwab-order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SimonFIRE-Order-Request': '1' },
      body: JSON.stringify(body),
    })
    const data = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }))
    if (data.error === 'trading_session_required') return { ok: false, error: 'Unlock trading before requesting a Schwab preview, placing an order, or checking order status.' }
    return data as SchwabOrderResult
  } catch {
    return { ok: false, error: 'unreachable' }
  }
}

export const schwabPreviewOrder = (accountId: string, requestId: string, order: EquityOrder | OptionOrder, survivalPolicy?: SurvivalPolicy, marketBudget?: number) =>
  orderRequest({ action: 'preview', accountId, requestId, order, survivalPolicy, marketBudget })

export const schwabPreviewOption = (accountId: string, requestId: string, order: OptionOrder, survivalPolicy?: SurvivalPolicy) =>
  orderRequest({ action: 'preview', accountId, requestId, order, survivalPolicy })

export const schwabPlaceOrder = (accountId: string, requestId: string, order: EquityOrder, marketBudget?: number) =>
  orderRequest({ action: 'place', accountId, requestId, order, marketBudget, confirm: true })

export const schwabPlaceOption = (accountId: string, requestId: string, order: OptionOrder, survivalPolicy?: SurvivalPolicy) =>
  orderRequest({ action: 'place', accountId, requestId, order, survivalPolicy, confirm: true })

export const schwabOrderStatus = (accountId: string, orderId: string) =>
  orderRequest({ action: 'status', accountId, orderId })

export interface PutQuote {
  optionMarginTreatment?: string | null
  symbol: string
  expiration: string
  daysToExpiration: number | null
  strike: number
  bid: number | null
  ask: number | null
  mark: number | null
  last: number | null
  delta: number | null
  theta: number | null
  gamma?: number | null
  vega?: number | null
  volatility: number | null
  openInterest: number | null
  volume: number | null
  quoteTime: number | null
  multiplier: number | null
}

export interface PutChainResult {
  ok: boolean
  error?: string
  symbol?: string
  underlyingPrice?: number | null
  delayed?: boolean
  fetchedAt?: string
  contracts?: PutQuote[]
}

export async function schwabPutChain(symbol: string, fromDate?: string, toDate?: string, includeSymbol?: string, strikeCount?: number, includeSymbols?: string[]): Promise<PutChainResult> {
  try {
    const params = new URLSearchParams({ symbol })
    if (fromDate) params.set('fromDate', fromDate)
    if (toDate) params.set('toDate', toDate)
    if (includeSymbol) params.set('includeSymbol', includeSymbol)
    if (includeSymbols?.length) params.set('includeSymbols', includeSymbols.join(','))
    if (strikeCount) params.set('strikeCount', String(strikeCount))
    const response = await fetch(`${FN}/schwab-options?${params}`)
    return await response.json() as PutChainResult
  } catch {
    return { ok: false, error: 'unreachable' }
  }
}

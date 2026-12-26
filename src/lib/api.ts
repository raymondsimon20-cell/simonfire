// Client for the Schwab Netlify Functions. These only exist when deployed to
// Netlify (or running `netlify dev`); in a plain Vite/demo build the calls fail
// gracefully and the UI falls back to CSV import.
import type { ImportPayload } from './store'
import {validateAllocationRecords} from './allocation-persistence'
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

export type SharedPreferencesResult = {ok:true;preferences:SharedPreferences|null}|{ok:false;error:string}
export async function loadSharedPreferencesResult(fetcher:typeof fetch=fetch):Promise<SharedPreferencesResult>{
  try{
    const response=await fetcher(`${FN}/preferences`,{cache:'no-store',signal:AbortSignal.timeout(15000)})
    const body=await response.json().catch(()=>null)
    if(!response.ok||body?.ok!==true||!(body.preferences===null||body.preferences&&typeof body.preferences==='object'&&!Array.isArray(body.preferences)))return {ok:false,error:'Shared settings could not be loaded. Your local settings are kept; retry before syncing.'}
    return {ok:true,preferences:body.preferences}
  }catch{return {ok:false,error:'Shared settings are unavailable. Your local settings are kept; retry when connected.'}}
}
export async function saveSharedPreferencesResult(preferences:SharedPreferences,fetcher:typeof fetch=fetch):Promise<SharedPreferencesResult>{
  try{
    const response=await fetcher(`${FN}/preferences`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(preferences),signal:AbortSignal.timeout(15000)})
    const body=await response.json().catch(()=>null)
    if(!response.ok||body?.ok!==true||!body.preferences||typeof body.preferences!=='object'||Array.isArray(body.preferences))return {ok:false,error:typeof body?.error==='string'?`Shared settings were not saved: ${body.error}`:'Shared settings were not saved. Your local copy is kept; retry syncing.'}
    const requested=validateAllocationRecords(preferences),acknowledged=validateAllocationRecords(body.preferences)
    for(const field of ['allocationWorkspaces','holdingReferenceElections'] as const)for(const [key,entry] of Object.entries(requested[field])){
      const saved=acknowledged[field][key]
      if(!saved||Date.parse(saved.updatedAt)<Date.parse(entry.updatedAt))return {ok:false,error:'Shared save did not confirm allocation settings. Update the deployed preferences function and retry.'}
    }
    return {ok:true,preferences:body.preferences}
  }catch{return {ok:false,error:'Shared settings were not saved. Your local copy is kept; retry when connected.'}}
}
export async function loadSharedPreferences():Promise<SharedPreferences|null>{
  const result=await loadSharedPreferencesResult();return result.ok?result.preferences:null
}
export async function saveSharedPreferences(preferences:SharedPreferences):Promise<boolean>{return (await saveSharedPreferencesResult(preferences)).ok}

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
    return data as SchwabOrderResult
  } catch {
    return { ok: false, error: 'unreachable' }
  }
}

export const schwabPreviewOrder = (accountId: string, requestId: string, order: EquityOrder | OptionOrder, survivalPolicy?: SurvivalPolicy) =>
  orderRequest({ action: 'preview', accountId, requestId, order, survivalPolicy })

export const schwabPreviewOption = (accountId: string, requestId: string, order: OptionOrder, survivalPolicy?: SurvivalPolicy) =>
  orderRequest({ action: 'preview', accountId, requestId, order, survivalPolicy })

export const schwabPlaceOrder = (accountId: string, requestId: string, order: EquityOrder) =>
  orderRequest({ action: 'place', accountId, requestId, order, confirm: true })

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

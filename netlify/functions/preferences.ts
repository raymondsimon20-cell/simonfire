import {cleanAllocationRecords,validateAllocationRecords,mergeAllocationRecords,type AllocationRecords} from '../../src/lib/allocation-persistence'
import { cleanFireModels, mergeFireModels, type FireSettings } from '../../src/lib/fire-model'
import { mergeHistoricalBalances } from '../../src/lib/statement-history'
import type { HistoricalBalance } from '../../src/lib/types'
import { cleanStatementSnapshot } from '../../src/lib/statement-holdings'
import { getStore } from '@netlify/blobs'
import { json } from './lib/schwab'
import { cleanTransactionOverrides, mergeTransactionOverrides } from '../../src/lib/transaction-overrides'
import type { TransactionOverride } from '../../src/lib/types'
import type { StatementTransactions } from '../../src/lib/types'
import { mergeStatementTransactions } from '../../src/lib/statement-transactions'

type SharedPreferences = Partial<AllocationRecords> & {
  statementTransactions?: StatementTransactions[]
  transactionOverrides?: Record<string, TransactionOverride>
  bucketOverrides?: Record<string, string>
  tagRules?: unknown[]
  symbolRules?: unknown[]
  targetAlloc?: Record<string, number>
  keepList?: string[]
  soldSymbols?: string[]
  spendingExclusions?: string[]
  realizedPlOverrides?: Record<string, number>
  csvPositionAuthority?: unknown[]
  csvTransactionAuthority?: unknown[]
  importHistory?: unknown[]
  freshnessThresholds?: { positions: number; transactions: number; realizedPl: number }
  savedTransactionViews?: unknown[]
  historicalBalances?: unknown[]
  accountOpenMonths?: Record<string, string>
  incomePlan?: {
    fireModels?: Record<string, FireSettings>
    allocationExpenseReserve?: boolean
    allocationSizing?: 'priority' | 'gaps' | 'equal' | 'trend'
    annualW2Target: number
    monthlySpending: number
    estimatedTaxRate: number
    distributionCutPct: number
    cashReserveMonths: number
    marginEquityAlertPct: number
    concentrationAlertPct: number
    incomeCoverageAlertPct: number
  }
}

const store = () => getStore({ name: 'simonfire', consistency: 'strong' })
const KEY = 'preferences-v1'
const allowed = new Set(['Growth', 'CEFs', 'High Yield', 'Leveraged'])

function clean(input: any): SharedPreferences {
  const bucketOverrides = Object.fromEntries(
    Object.entries(input?.bucketOverrides ?? {})
      .filter(([key, value]) => key.length <= 160 && allowed.has(String(value)))
      .slice(0, 2_000),
  ) as Record<string, string>
  const tagRules = Array.isArray(input?.tagRules) ? input.tagRules
    .filter((rule: any) => rule && typeof rule === 'object' && typeof rule.id === 'string' && typeof rule.contains === 'string' && typeof rule.tag === 'string' && typeof rule.enabled === 'boolean')
    .slice(0, 500)
    .map((rule: any) => ({
      id: rule.id.slice(0, 80),
      contains: rule.contains.slice(0, 300),
      tag: rule.tag.slice(0, 100),
      ...(typeof rule.setType === 'string' ? { setType: rule.setType.slice(0, 40) } : {}),
      ...(['positive', 'negative', 'zero'].includes(rule.amountDirection) ? { amountDirection: rule.amountDirection } : {}),
      enabled: rule.enabled,
    })) : []
  const symbolRules = Array.isArray(input?.symbolRules) ? input.symbolRules
    .filter((rule: any) => rule && typeof rule.id === 'string' && typeof rule.contains === 'string' && typeof rule.symbol === 'string')
    .slice(0, 500)
    .map((rule: any) => ({ id: rule.id.slice(0, 80), contains: rule.contains.slice(0, 300), symbol: rule.symbol.replace(/[^A-Za-z0-9./-]/g, '').toUpperCase().slice(0, 20), ...(typeof rule.accountId === 'string' ? { accountId: rule.accountId.slice(0, 80) } : {}) })) : []
  const targetAlloc = Object.fromEntries(
    Object.entries(input?.targetAlloc ?? {})
      .filter(([, value]) => Number.isFinite(value) && Number(value) >= 0 && Number(value) <= 100)
      .slice(0, 20),
  ) as Record<string, number>
  const strings = (value: unknown, limit: number) => Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length <= 160).slice(0, limit)
    : []
  const numberIn = (value: unknown, min: number, max: number, fallback: number) => {
    const number = Number(value)
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
  }
  const rawPlan = input?.incomePlan
  const incomePlan = rawPlan && typeof rawPlan === 'object' ? {
    fireModels: cleanFireModels(rawPlan.fireModels),
    allocationExpenseReserve: rawPlan.allocationExpenseReserve !== false,
    allocationSizing: (['priority', 'gaps', 'equal', 'trend'].includes(rawPlan.allocationSizing) ? rawPlan.allocationSizing : 'priority') as 'priority' | 'gaps' | 'equal' | 'trend',
    annualW2Target: numberIn(rawPlan.annualW2Target, 0, 10_000_000, 0),
    monthlySpending: numberIn(rawPlan.monthlySpending, 0, 1_000_000, 0),
    estimatedTaxRate: numberIn(rawPlan.estimatedTaxRate, 0, 60, 20),
    distributionCutPct: numberIn(rawPlan.distributionCutPct, 0, 100, 20),
    cashReserveMonths: numberIn(rawPlan.cashReserveMonths, 0, 60, 6),
    marginEquityAlertPct: numberIn(rawPlan.marginEquityAlertPct, 0, 100, 50),
    concentrationAlertPct: numberIn(rawPlan.concentrationAlertPct, 0, 100, 15),
    incomeCoverageAlertPct: numberIn(rawPlan.incomeCoverageAlertPct, 0, 200, 100),
  } : undefined
  const realizedPlOverrides = Object.fromEntries(Object.entries(input?.realizedPlOverrides ?? {}).filter(([key, value]) => key.length <= 300 && Number.isFinite(value) && Math.abs(Number(value)) <= 100_000_000).slice(0, 5_000)) as Record<string, number>
  const csvPositionAuthority = Array.isArray(input?.csvPositionAuthority) ? input.csvPositionAuthority.filter((row: any) => row && typeof row.accountMask === 'string' && row.position && typeof row.position.symbol === 'string').slice(0, 5_000) : []
  const csvTransactionAuthority = Array.isArray(input?.csvTransactionAuthority) ? input.csvTransactionAuthority.filter((row: any) => row && typeof row.accountMask === 'string' && row.transaction && typeof row.transaction.date === 'string' && typeof row.transaction.amount === 'number').slice(0, 20_000) : []
  const importHistory = Array.isArray(input?.importHistory) ? input.importHistory.filter((row: any) => row && typeof row.id === 'string' && typeof row.importedAt === 'string' && Array.isArray(row.files)).slice(0, 100) : []
  const rawFreshness = input?.freshnessThresholds ?? {}
  const freshnessThresholds = {
    positions: numberIn(rawFreshness.positions, 1, 365, 7),
    transactions: numberIn(rawFreshness.transactions, 1, 365, 14),
    realizedPl: numberIn(rawFreshness.realizedPl, 1, 365, 30),
  }
  const savedTransactionViews = Array.isArray(input?.savedTransactionViews) ? input.savedTransactionViews.filter((row: any) => row && typeof row.name === 'string').slice(0, 100).map((row: any) => ({ name: row.name.slice(0, 80), type: String(row.type ?? 'all').slice(0, 40), symbol: String(row.symbol ?? '').slice(0, 30), from: String(row.from ?? '').slice(0, 10), to: String(row.to ?? '').slice(0, 10), review: String(row.review ?? 'all').slice(0, 30) })) : []
  const historicalBalances = Array.isArray(input?.historicalBalances) ? input.historicalBalances
    .filter((row: any) => row && typeof row.id === 'string' && typeof row.accountMask === 'string' && typeof row.month === 'string' && typeof row.source === 'string' && Number.isFinite(Number(row.closingEquity)))
    .slice(0, 500)
    .map((row: any) => ({
      ...(typeof row.statementSnapshotWarning==='string'?{statementSnapshotWarning:row.statementSnapshotWarning.slice(0,300)}:{}),
      ...(cleanStatementSnapshot(row.statementSnapshot) ? {statementSnapshot: cleanStatementSnapshot(row.statementSnapshot)} : {}),
      id: row.id.slice(0, 160), accountMask: row.accountMask.slice(0, 80), month: row.month.slice(0, 10),
      ...(Number.isFinite(Number(row.openingEquity)) ? { openingEquity: Number(row.openingEquity) } : {}),
      deposits: Number.isFinite(Number(row.deposits)) ? Number(row.deposits) : 0,
      withdrawals: Number.isFinite(Number(row.withdrawals)) ? Number(row.withdrawals) : 0,
      dividendsInterest: Number.isFinite(Number(row.dividendsInterest)) ? Number(row.dividendsInterest) : 0,
      marketChange: Number.isFinite(Number(row.marketChange)) ? Number(row.marketChange) : 0,
      expenses: Number.isFinite(Number(row.expenses)) ? Number(row.expenses) : 0,
      closingEquity: Number(row.closingEquity),
      ...(Number.isFinite(Number(row.marginLoanBalance)) ? { marginLoanBalance: Number(row.marginLoanBalance) } : {}),
      source: ['Schwab statement', 'CSV', 'Automatic snapshot'].includes(row.source) ? row.source : 'CSV',
      fileName: typeof row.fileName === 'string' ? row.fileName.slice(0, 240) : 'Imported statement',
      importedAt: typeof row.importedAt === 'string' ? row.importedAt.slice(0, 40) : new Date().toISOString(),
      ...(typeof row.asOf === 'string' ? { asOf: row.asOf.slice(0, 40) } : {}),
      ...(typeof row.monthEnd === 'boolean' ? { monthEnd: row.monthEnd } : {}),
      ...(typeof row.flowsAvailable === 'boolean' ? { flowsAvailable: row.flowsAvailable } : {}),
      ...(typeof row.coverageNote === 'string' ? { coverageNote: row.coverageNote.slice(0, 300) } : {}),
    })) : []
  return {
    statementTransactions: Array.isArray(input?.statementTransactions) ? input.statementTransactions.filter((group: any) => group && typeof group.accountMask === 'string' && /^20\d{2}-\d{2}$/.test(group.month) && typeof group.importedAt === 'string' && group.complete === true && Array.isArray(group.transactions) && group.transactions.every((row: any) => row && typeof row.date === 'string' && Number.isFinite(row.amount) && Number.isFinite(row.units) && typeof row.statement?.key === 'string')) : [],
    transactionOverrides: cleanTransactionOverrides(input?.transactionOverrides),
    bucketOverrides,
    tagRules,
    symbolRules,
    targetAlloc,
    keepList: strings(input?.keepList, 2_000),
    soldSymbols: strings(input?.soldSymbols, 2_000),
    spendingExclusions: strings(input?.spendingExclusions, 2_000),
    realizedPlOverrides,
    csvPositionAuthority,
    csvTransactionAuthority,
    importHistory,
    freshnessThresholds,
    savedTransactionViews,
    historicalBalances,
    accountOpenMonths: Object.fromEntries(Object.entries(input?.accountOpenMonths ?? {}).filter(([mask, month]) => /^\d{3,4}$/.test(mask) && typeof month === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month)).slice(0, 50)) as Record<string, string>,
    incomePlan,
  }
}

export interface PreferencesStorage {
  get(key:string,options:{type:'json'}):Promise<any>
  getWithMetadata(key:string,options:{type:'json'}):Promise<{data:any;etag?:string}|null>
  setJSON(key:string,value:unknown,options:{onlyIfMatch:string}|{onlyIfNew:true}):Promise<{modified:boolean}>
}
export async function handlePreferences(request:Request,storage:PreferencesStorage=store()):Promise<Response> {
  if (request.method === 'GET') {
    try{const preferences=await storage.get(KEY,{type:'json'});return json({ok:true,preferences:preferences?{...preferences,...cleanAllocationRecords(preferences)}:null})}catch{return json({ok:false,error:'preferences_unavailable'},503)}
  }
  if (request.method === 'PUT' || request.method === 'PATCH') {
    const length = Number(request.headers.get('content-length') ?? 0)
    if (length > 5_000_000) return json({ ok: false, error: 'payload_too_large' }, 413)
    const raw=await request.text().catch(()=>null)
    if(raw&&new TextEncoder().encode(raw).length>5_000_000)return json({ok:false,error:'payload_too_large'},413)
    let body:any;try{body=raw?JSON.parse(raw):null}catch{body=null}
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'invalid_body' }, 400)
    let incoming:SharedPreferences
    try{incoming={...clean(body),...validateAllocationRecords(body)}}catch(e){return json({ok:false,error:e instanceof Error?e.message:'invalid_allocation_settings'},400)}
    const fields=Object.keys(body).filter(field=>Object.hasOwn(incoming,field))
    if(request.method==='PATCH'&&fields.length!==Object.keys(body).length)return json({ok:false,error:'invalid_preference_field'},400)
    // Cleaning supplies defaults for old clients. Omitted fields in an update
    // must retain the current stored value, rather than publishing those defaults.
    const supplied=Object.fromEntries(fields.map(field=>[field,incoming[field as keyof SharedPreferences]]))
    // Older tabs and devices may submit stale preferences. Preserve per-row
    // decisions and use conditional writes so simultaneous saves cannot lose edits.
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await storage.getWithMetadata(KEY, { type: 'json' })
      // Tabs from before open months existed omit the field; keep the saved value.
      const accountOpenMonths = 'accountOpenMonths' in body ? incoming.accountOpenMonths : existing?.data.accountOpenMonths ?? {}
      let allocation:AllocationRecords
      try{
        const prior=cleanAllocationRecords(existing?.data)
        const workspaces=Object.fromEntries(Object.entries(incoming.allocationWorkspaces??{}).map(([scope,entry])=>{
          // An old tab cannot express holding targets. Re-read on every CAS
          // attempt so its weight edit preserves even concurrently changed targets.
          const rawValue=body.allocationWorkspaces?.[scope]?.value
          const saved=prior.allocationWorkspaces[scope]
          return [scope,saved&&rawValue&&!Object.hasOwn(rawValue,'holdingTargets')?{...entry,value:{...entry.value,holdingTargets:saved.value.holdingTargets}}:entry]
        }))
        allocation=mergeAllocationRecords(existing?.data,{...incoming,allocationWorkspaces:workspaces})
      }catch(e){return json({ok:false,error:e instanceof Error?e.message:'allocation_settings_limit'},400)}
      const preferences = { ...existing?.data,...supplied,...allocation, incomePlan: incoming.incomePlan ? { ...incoming.incomePlan, fireModels: mergeFireModels(existing?.data.incomePlan?.fireModels, incoming.incomePlan.fireModels) } : existing?.data.incomePlan, accountOpenMonths, historicalBalances: 'historicalBalances' in body ? mergeHistoricalBalances((existing?.data.historicalBalances??[]) as HistoricalBalance[], (incoming.historicalBalances??[]) as HistoricalBalance[], []) : existing?.data.historicalBalances??[], statementTransactions: 'statementTransactions' in body ? mergeStatementTransactions(existing?.data.statementTransactions, incoming.statementTransactions) : existing?.data.statementTransactions??[], transactionOverrides: 'transactionOverrides' in body ? mergeTransactionOverrides(
        existing?.data.transactionOverrides??{}, incoming.transactionOverrides,
      ) : existing?.data.transactionOverrides??{} }
      if (existing && !existing.etag) return json({ ok: false, error: 'missing_etag' }, 503)
      const result = await storage.setJSON(KEY, preferences, existing ? { onlyIfMatch: existing.etag! } : { onlyIfNew: true })
      if (result.modified) {
        if(request.method==='PUT')return json({ok:true,preferences})
        // A PATCH confirms only what was submitted. Large retained ledger fields
        // stay in storage; per-record acknowledgements use the actual merged rows.
        const acknowledged=Object.fromEntries(fields.map(field=>{
          const value=preferences[field as keyof typeof preferences]
          if(['transactionOverrides','allocationWorkspaces','holdingReferenceElections'].includes(field))return [field,Object.fromEntries(Object.keys(body[field]).filter(key=>Object.hasOwn(value??{},key)).map(key=>[key,(value as Record<string,unknown>)[key]]))]
          return [field,value]
        }))
        return json({ok:true,preferences:acknowledged})
      }
    }
    return json({ ok: false, error: 'write_conflict' }, 409)
  }
  return json({ ok: false, error: 'method_not_allowed' }, 405)
}

export default (request:Request)=>handlePreferences(request).catch(()=>json({ok:false,error:'preferences_unavailable'},503))

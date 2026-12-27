import {portfolioStorage} from './portfolio-storage'
import {prepareAllocationHydration,mergeAllocationRecordsForClient} from './allocation-sync'
import {mergeAllocationRecords,migrateAllocationCaches,restoreAllocationRecords,validateAllocationWorkspace,stampAllocationWorkspace,stampHoldingElection,allocationElectionKey} from './allocation-persistence'
import {EMPTY_ALLOCATION_WORKSPACE,type AllocationWorkspace} from './allocation-workspace'
import type {HoldingElection} from './holding-reference'
import { refreshSamplePrices } from './sample-refresh'
import { saveBankFundingBatch, type BankFundingCandidate } from './funding-cleanup'
import { applyStatementCostBasis, restoreStatementBasis } from './statement-holdings'
import { planAccountImport } from './account-import'
import { transactionReviewFingerprint } from './transaction-review'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Account, AppData, HedgeRoll, HistoricalBalance, StatementTransactions, IncomePlan, Insights, Position, TagRule, Transaction, TwrSeries } from './types'
import { buildSeed } from './seed'
import { DEFAULT_KEEP } from './plan'
import { classifySchwabTransaction, normalizeTransactionPattern, transactionPatternMatches, isPayrollDeposit } from './transaction-classification'
import { createSharedPreferencesSaveQueue, loadBalanceHistory, loadSharedPreferencesResult, saveBackup, type SharedPreferences } from './api'
import { dividendDescriptionKey, hasDividendIdentity, resolveDividendSymbols } from './dividend-symbol'
import { applyRealizedPlOverrides, populateRealizedProfitLoss, realizedPlOverrideKey } from './realized-pl'
import { summarizeSync } from './sync-summary'
import { captureCsvAuthority, mergePositionAuthority, mergeTransactionAuthority, reconcileCsvAuthority } from './csv-authority'
import { mergeHistoricalBalances, statementAccount } from './statement-history'
import { mergeStatementTransactions, reconcileStatementTransactions } from './statement-transactions'
import { createBalanceSnapshot, hydrateSnapshotFlows, mergeSnapshotMonths, snapshotMonth } from './balance-snapshots'
import { transactionOverrideKeys, applyTransactionOverrides, mergeTransactionOverrides, migrateTransactionOverrides, recordTransactionOverride } from './transaction-overrides'
import { applyPositionBuckets } from './position-buckets'
import { fundingTransfers, saveFundingReview, saveFundingGroup } from './funding-review'
import { mergeLiveAccounts } from './live-accounts'

const soldKey = (accountId: string, symbol: string) => `${accountId}|${symbol}`

// Reconcile every tag rule against all transactions in place. Any tag string a
// rule manages is stripped first, then re-applied only where an *enabled* rule
// still matches — so disabling or deleting a rule also removes the tags it added.
// Idempotent: safe to run on load, after each sync, and whenever rules change.
// `extraManaged` lets callers include a just-removed rule's tag in the sweep.
function applyRulesTo(d: AppData, extraManaged?: Iterable<string>) {
  const all = d.tagRules ?? []
  const managed = new Set<string>()
  for (const r of all) if (r.tag) managed.add(r.tag)
  if (extraManaged) for (const t of extraManaged) if (t) managed.add(t)
  // Broad rules run first; the most specific matching description wins.
  const active = all
    .filter((r) => r.enabled && r.contains.trim())
    .sort((a, b) => a.contains.length - b.contains.length)
  for (const t of d.transactions) {
    // Payroll deposits default to W-2. Rules and saved manual changes below still win.
    if (t.type === 'Contribution' && t.classificationSource !== 'manual' && isPayrollDeposit(t.description, t.amount)) t.type = 'W-2'
    if (managed.size && t.tags.some((tg) => managed.has(tg))) {
      t.tags = t.tags.filter((tg) => !managed.has(tg))
    }
    for (const r of active) {
      if (!transactionPatternMatches(t.description, r.contains)) continue
      if (r.amountDirection === 'positive' && t.amount <= 0) continue
      if (r.amountDirection === 'negative' && t.amount >= 0) continue
      if (r.amountDirection === 'zero' && t.amount !== 0) continue
      if (r.tag && !t.tags.includes(r.tag)) t.tags.push(r.tag)
      if (r.setType && t.classificationSource !== 'manual') { t.type = r.setType; t.classificationSource = 'rule' }
    }
  }
  applyTransactionOverrides(d.transactions, d.accounts, d.transactionOverrides)
}

function amountDirection(amount: number): NonNullable<TagRule['amountDirection']> {
  return amount > 0 ? 'positive' : amount < 0 ? 'negative' : 'zero'
}

function upsertRule(d: AppData, rule: Omit<TagRule, 'id'>) {
  const contains = rule.contains.trim()
  const sameMatcher = (r: TagRule) =>
    r.contains.trim().toLowerCase() === contains.toLowerCase() &&
    r.amountDirection === rule.amountDirection
  const matches = (d.tagRules ?? []).filter(sameMatcher)
  const existing = matches.at(-1)
  d.tagRules = (d.tagRules ?? []).filter((r) => !sameMatcher(r))
  d.tagRules.push({
    ...existing,
    ...rule,
    contains,
    tag: rule.tag || existing?.tag || '',
    id: existing?.id ?? uid(),
  })
}

// Upgrade uncategorized records and automatic legacy bank transfers using
// distinctive descriptions. Preserve explicitly assigned transfer categories.
function classifyKnownOthers(d: AppData) {
  for (const t of d.transactions) {
    if (t.classificationSource === 'manual') continue
    if (t.type !== 'Other' && !(t.type === 'Transfer' && !['manual', 'rule'].includes(t.classificationSource ?? ''))) continue
    const classified = classifySchwabTransaction({
      description: t.description,
      amount: t.amount,
      units: t.units,
    })
    if (classified !== 'Other') { t.type = classified; t.classificationSource = 'automatic' }
  }
}

export const DEFAULT_INCOME_PLAN: IncomePlan = { annualW2Target: 0, monthlySpending: 0, estimatedTaxRate: 20, distributionCutPct: 20, cashReserveMonths: 6, marginEquityAlertPct: 50, concentrationAlertPct: 15, incomeCoverageAlertPct: 100 }
export const DEFAULT_FRESHNESS = { positions: 7, transactions: 14, realizedPl: 30 }

// Full device snapshots use IndexedDB; shared preference syncing is separate.
let allocationLoadWarnings:string[]=[]
function allocationStorage(){try{return window.localStorage}catch{return null}}
function prepareStoredData(saved:AppData|null):AppData {
  allocationLoadWarnings=[]
  const parsed=saved??buildSeed()
  parsed.transactionOverrides = migrateTransactionOverrides(parsed.transactions, parsed.accounts, parsed.transactionOverrides)
  parsed.keepList ??= DEFAULT_KEEP
  parsed.soldSymbols ??= []
  parsed.tagRules ??= []
  parsed.bucketOverrides ??= {}
  parsed.incomePlan = {...DEFAULT_INCOME_PLAN,...parsed.incomePlan}
  parsed.spendingExclusions ??= []
  parsed.archivedTransactions ??= []
  parsed.importHistory ??= []
  parsed.freshnessThresholds = {...DEFAULT_FRESHNESS,...parsed.freshnessThresholds}
  applyPositionBuckets(parsed.positions,parsed.bucketOverrides)
  if(parsed.source==='sample'&&(!parsed.twr||!parsed.insights)){
    const seed=buildSeed();parsed.twr ??= seed.twr;parsed.insights ??= seed.insights
  }
  classifyKnownOthers(parsed)
  applyRulesTo(parsed)
  parsed.symbolRules ??= []
  resolveDividendSymbols(parsed.positions,parsed.transactions,parsed.symbolRules)
  populateRealizedProfitLoss(parsed.positions,parsed.transactions)
  applyRealizedPlOverrides(parsed.transactions,parsed.realizedPlOverrides)
  Object.assign(parsed,migrateAllocationCaches(parsed,allocationStorage(),Date.now(),allocationLoadWarnings))
  return parsed
}

function sharedPreferences(data: AppData): SharedPreferences {
  return {
    bucketOverrides: data.bucketOverrides ?? {},
    tagRules: data.tagRules ?? [],
    symbolRules: data.symbolRules ?? [],
    targetAlloc: data.targetAlloc,
    keepList: data.keepList ?? DEFAULT_KEEP,
    soldSymbols: data.soldSymbols ?? [],
    incomePlan: data.incomePlan ?? DEFAULT_INCOME_PLAN,
    spendingExclusions: data.spendingExclusions ?? [],
    realizedPlOverrides: data.realizedPlOverrides ?? {},
    csvPositionAuthority: data.csvPositionAuthority ?? [],
    csvTransactionAuthority: data.csvTransactionAuthority ?? [],
    statementTransactions: data.statementTransactions ?? [],
    importHistory: data.importHistory ?? [],
    freshnessThresholds: data.freshnessThresholds ?? DEFAULT_FRESHNESS,
    savedTransactionViews: data.savedTransactionViews ?? [],
    historicalBalances: data.historicalBalances ?? [],
    transactionOverrides: data.transactionOverrides ?? {},
    accountOpenMonths: data.accountOpenMonths ?? {},
    allocationWorkspaces: data.allocationWorkspaces ?? {},
    holdingReferenceElections: data.holdingReferenceElections ?? {},
  }
}

function applySharedPreferences(data: AppData, preferences: SharedPreferences) {
  Object.assign(data,mergeAllocationRecords(preferences,data))
  data.transactionOverrides = mergeTransactionOverrides(data.transactionOverrides, preferences.transactionOverrides)
  data.bucketOverrides = preferences.bucketOverrides ?? {}
  data.tagRules = preferences.tagRules ?? []
  data.symbolRules = preferences.symbolRules ?? []
  data.targetAlloc = preferences.targetAlloc
  data.keepList = preferences.keepList ?? DEFAULT_KEEP
  data.soldSymbols = preferences.soldSymbols ?? []
  data.incomePlan = { ...DEFAULT_INCOME_PLAN, ...(data.incomePlan ?? {}), ...(preferences.incomePlan ?? {}) }
  data.spendingExclusions = preferences.spendingExclusions ?? []
  data.realizedPlOverrides = preferences.realizedPlOverrides ?? data.realizedPlOverrides ?? {}
  data.csvPositionAuthority = preferences.csvPositionAuthority ?? data.csvPositionAuthority ?? []
  data.csvTransactionAuthority = preferences.csvTransactionAuthority ?? data.csvTransactionAuthority ?? []
  data.importHistory = preferences.importHistory ?? data.importHistory ?? []
  data.freshnessThresholds = { ...DEFAULT_FRESHNESS, ...(preferences.freshnessThresholds ?? data.freshnessThresholds ?? {}) }
  data.savedTransactionViews = preferences.savedTransactionViews ?? data.savedTransactionViews ?? []
  data.accountOpenMonths = preferences.accountOpenMonths ?? data.accountOpenMonths ?? {}
  if (preferences.historicalBalances?.length) {
    data.historicalBalances = mergeHistoricalBalances(data.historicalBalances ?? [], preferences.historicalBalances, data.accounts)
  }
  data.positions = restoreStatementBasis(data.positions)
  if (data.csvPositionAuthority.length || data.csvTransactionAuthority.length) {
    const reconciled = reconcileCsvAuthority(data.accounts, data.positions, data.transactions, data.csvPositionAuthority, data.csvTransactionAuthority, data.source !== 'live')
    data.positions = reconciled.positions
    data.transactions = reconciled.transactions
  }
  data.positions = applyStatementCostBasis(data.accounts, data.positions, data.historicalBalances ?? [], data.csvPositionAuthority)
  data.statementTransactions = mergeStatementTransactions(data.statementTransactions, preferences.statementTransactions)
  data.transactions = reconcileStatementTransactions(data.accounts, data.transactions, data.statementTransactions).transactions
  classifyKnownOthers(data)
  applyPositionBuckets(data.positions, data.bucketOverrides)
  const sold = new Set(data.soldSymbols)
  if (sold.size) data.positions = data.positions.filter((position) => !sold.has(soldKey(position.accountId, position.symbol)))
  applyRulesTo(data)
  resolveDividendSymbols(data.positions, data.transactions, data.symbolRules)
  applyRealizedPlOverrides(data.transactions, data.realizedPlOverrides)
  data.balanceSnapshots = hydrateSnapshotFlows(data.balanceSnapshots ?? [], data.accounts, data.transactions)
}

const uid = () => 'x' + Math.random().toString(36).slice(2, 10)
export type GlobalDateRange = '30' | '90' | '365' | 'all'

export interface SettingsPersistence {
  local:'saving'|'saved'|'error';localMessage?:string;shared:'loading'|'saving'|'saved'|'error';message?:string;lastSyncedAt?:string;warnings:string[]
}
interface StoreCtx {
  settingsPersistence:SettingsPersistence
  retrySettingsSync:()=>void
  setAllocationWorkspace:(scope:string,changes:Partial<AllocationWorkspace>)=>void
  setHoldingReferenceElection:(source:string,value:HoldingElection)=>void
  data: AppData
  scope: string // account id or 'all'
  setScope: (id: string) => void
  dateRange: GlobalDateRange
  setDateRange: (range: GlobalDateRange) => void
  addTransaction: (t: Omit<Transaction, 'id' | 'tags'> & { tags?: string[] }) => void
  setTransactionsReviewed: (ids: string[], reviewed: boolean) => void
  updateTransaction: (id: string, patch: Partial<Transaction>) => void
  confirmBankFunding: (candidates: BankFundingCandidate[]) => void
  reviewFunding: (id: string, kind: 'auto' | 'external' | 'internal' | 'bookkeeping', partnerId?: string, purpose?:'funding'|'spending') => void
  reviewFundingGroup:(ids:string[],fee:number)=>void
  assignTransactionSymbol: (id: string, symbol: string) => void
  enrichDividendSymbols: (matches: { transactionId: string; symbol: string }[]) => void
  applyRealizedPlMatches: (matches: { transactionId: string; pl: number }[], fileName?: string) => void
  deleteTransaction: (id: string) => void
  archiveTransactions: (ids: string[]) => void
  dismissDuplicateFlags: (ids: string[]) => void
  restoreTransaction: (id: string) => void
  undoLabel: string
  undoLast: () => void
  addTag: (id: string, tag: string) => void
  removeTag: (id: string, tag: string) => void
  syncAll: () => void
  syncConnection: (id: string) => void
  addConnection: (broker: string) => void
  removeConnection: (id: string) => void
  updateAccountImport: (result: ImportPayload, accountId: string, fingerprint: string) => void
  applyImport: (result: ImportPayload, mode: 'replace' | 'merge', source?: 'imported' | 'live') => void
  rollbackImport: (id: string) => void
  clearCsvAuthority: (accountMask: string, kind: 'positions' | 'transactions' | 'realizedPl') => void
  applyHistoricalBalances: (balances: HistoricalBalance[], statements?: StatementTransactions[]) => void
  setFreshnessThresholds: (value: AppData['freshnessThresholds']) => void
  setAccountOpenMonth: (mask: string, month: string | undefined) => void
  setSavedTransactionViews: (value: NonNullable<AppData['savedTransactionViews']>) => void
  restoreBackup: (backup: AppData) => void
  reset: () => void
  // Target-plan / rebalance
  setKeepList: (list: string[]) => void
  sellPosition: (accountId: string, symbol: string) => void
  sellOffPlan: (keepSet: Set<string>) => void
  unsell: (accountId: string, symbol: string) => void
  setTargetAlloc: (alloc: Record<string, number>) => void
  setPositionBucket: (accountId: string, symbol: string, bucket: NonNullable<Position['allocationBucket']>) => void
  setIncomePlan: (plan: IncomePlan) => void
  toggleSpendingExclusion: (key: string) => void
  // Tag rules
  addRule: (rule: Omit<TagRule, 'id'>) => void
  updateRule: (id: string, patch: Partial<TagRule>) => void
  removeRule: (id: string) => void
  addHedgeRoll: (roll: Omit<HedgeRoll, 'id' | 'createdAt'>) => void
  updateHedgeRoll: (id: string, patch: Partial<HedgeRoll>) => void
  removeHedgeRoll: (id: string) => void
}

export interface ImportPayload {
  accountSyncCoverage?: AppData['accountSyncCoverage']
  accounts: Account[]
  positions: Position[]
  transactions: Transaction[]
  broker?: string
  twr?: TwrSeries
  insights?: Insights
  importFiles?: string[]
  balanceSnapshots?: AppData['balanceSnapshots']
  snapshotStatus?: AppData['snapshotStatus']
}

const Ctx = createContext<StoreCtx | null>(null)

export function StoreProvider({children}:{children:ReactNode}) {
  const [boot,setBoot]=useState<{data?:AppData;error?:string}>({})
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    let cancelled=false
    void portfolioStorage.load().then(result=>{
      if(cancelled)return
      if(!result.ok){setBoot({error:result.message});return}
      try{setBoot({data:prepareStoredData(result.data)})}
      catch{setBoot({error:'Your saved portfolio could not be opened. It has not been replaced. Retry or use your recovery backup.'})}
    })
    return()=>{cancelled=true}
  },[attempt])
  if(!boot.data)return <main className="grid min-h-screen place-items-center bg-bg p-6 text-ink"><div className="max-w-lg rounded-xl border border-border-soft p-6"><h1 className="text-lg font-semibold">{boot.error?'Saved portfolio unavailable':'Opening your saved portfolio…'}</h1>{boot.error?<><p role="alert" className="mt-3 text-sm leading-6 text-muted">{boot.error}</p><button onClick={()=>{setBoot({});setAttempt(n=>n+1)}} className="mt-4 rounded-lg bg-brand/15 px-4 py-2 text-sm font-semibold text-brand">Retry opening portfolio</button></>:<p role="status" className="mt-2 text-sm text-muted">Loading transactions and saved reviews.</p>}</div></main>
  return <LoadedStoreProvider initialData={boot.data}>{children}</LoadedStoreProvider>
}

function LoadedStoreProvider({children,initialData}:{children:ReactNode;initialData:AppData}) {
  const [data,setData]=useState<AppData>(initialData)
  const currentData=useRef(data)
  useEffect(()=>{currentData.current=data},[data])
  const [savedScope, setSavedScope] = useState<string>(() => localStorage.getItem('simonfire.scope') || 'all')
  // The chosen account survives reloads and syncs; one that no longer exists
  // falls back to every account.
  const scope = savedScope === 'all' || data.accounts.some((account) => account.id === savedScope) ? savedScope : 'all'
  const setScope = useCallback((id: string) => {
    setSavedScope(id)
    localStorage.setItem('simonfire.scope', id)
  }, [])
  const [dateRange, setDateRangeState] = useState<GlobalDateRange>(() => (localStorage.getItem('simonfire.date-range') as GlobalDateRange) || '365')
  const sharedBaseline=useRef<SharedPreferences>(sharedPreferences(data))
  const [sharedReady, setSharedReady] = useState(false)
  const [deviceSave,setDeviceSave]=useState<{status:'saving'|'saved'|'error';message?:string}>({status:'saving'})
  const saveSequence=useRef(0)
  const [sharedState,setSharedState]=useState<Omit<SettingsPersistence,'local'|'localMessage'|'warnings'>>({shared:'loading'})
  const [settingsWarnings]=useState(()=>[...new Set(allocationLoadWarnings)])
  const [syncAttempt,setSyncAttempt]=useState(0)
  const acknowledgeSharedSave=useCallback((preferences:SharedPreferences)=>{
      const outcome=mergeAllocationRecordsForClient(preferences,currentData.current)
      if(!outcome.ok)return outcome.error
      // A small ACK updates the hydration baseline, never the financial ledger.
      sharedBaseline.current={...sharedBaseline.current,...preferences,...mergeAllocationRecords(sharedBaseline.current,preferences),transactionOverrides:mergeTransactionOverrides(sharedBaseline.current.transactionOverrides,preferences.transactionOverrides)}
      if(!preferences.allocationWorkspaces&&!preferences.holdingReferenceElections)return
      setData(previous=>{
        const merged=mergeAllocationRecordsForClient(preferences,previous)
        if(!merged.ok){setSharedState({shared:'error',message:merged.error});return previous}
        if(JSON.stringify(merged.records.allocationWorkspaces)===JSON.stringify(previous.allocationWorkspaces??{})&&JSON.stringify(merged.records.holdingReferenceElections)===JSON.stringify(previous.holdingReferenceElections??{}))return previous
        return {...previous,...merged.records}
      })
  },[])
  const sharedSaveQueue=useRef<ReturnType<typeof createSharedPreferencesSaveQueue>|null>(null)
  useEffect(()=>{
    sharedSaveQueue.current??=createSharedPreferencesSaveQueue({onState:setSharedState,onAcknowledged:acknowledgeSharedSave})
    return()=>{void sharedSaveQueue.current?.pause()}
  },[acknowledgeSharedSave])
  const saveAndReport=useCallback((next:AppData)=>{
    const sequence=++saveSequence.current
    setDeviceSave(previous=>previous.status==='saving'?previous:{status:'saving'})
    return portfolioStorage.save(next).then(result=>{
      if(sequence===saveSequence.current)setDeviceSave(result.ok?{status:'saved'}:{status:'error',message:result.message})
      return result.ok
    })
  },[])
  const retrySettingsSync=useCallback(()=>{void sharedSaveQueue.current?.pause();void saveAndReport(data);setSharedReady(false);setSharedState({shared:'loading'});setSyncAttempt(n=>n+1)},[saveAndReport,data])
  const settingsPersistence=useMemo<SettingsPersistence>(()=>({...sharedState,local:deviceSave.status,localMessage:deviceSave.message,warnings:settingsWarnings}),[sharedState,deviceSave,settingsWarnings])
  const undoRef = useRef<AppData | null>(null)
  const [undoLabel, setUndoLabel] = useState('')
  const setDateRange = useCallback((range: GlobalDateRange) => {
    setDateRangeState(range)
    localStorage.setItem('simonfire.date-range', range)
  }, [])

  useEffect(()=>{void saveAndReport(data)},[data,saveAndReport])
  useEffect(()=>{
    if(deviceSave.status==='saved')return
    const protect=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',protect)
    return()=>window.removeEventListener('beforeunload',protect)
  },[deviceSave.status])

  useEffect(() => {
    if (data.source === 'sample') return
    let cancelled = false
    const refresh = async () => {
      const history = await loadBalanceHistory()
      if (!history || cancelled) return
      setData((previous) => ({ ...previous,
        balanceSnapshots: hydrateSnapshotFlows(mergeSnapshotMonths(previous.balanceSnapshots ?? [], history.snapshots), previous.accounts, previous.transactions),
        snapshotStatus: history.status && (!previous.snapshotStatus || history.status.attemptedAt >= previous.snapshotStatus.attemptedAt) ? history.status : previous.snapshotStatus,
      }))
    }
    void refresh()
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(onFocus, 5 * 60_000)
    return () => { cancelled = true; window.removeEventListener('focus', onFocus); window.clearInterval(timer) }
  }, [data.source])

  useEffect(() => {
    if (!sharedReady || data.source === 'sample') return
    const day = data.lastSyncAt.slice(0, 10)
    const key = 'simonfire.last-server-backup'
    if (localStorage.getItem(key) === day) return
    const timeout = window.setTimeout(() => { void saveBackup(data).then((saved) => { localStorage.setItem('simonfire.last-server-backup-status', `${saved ? 'ok' : 'error'}:${new Date().toISOString()}`); if (saved) localStorage.setItem(key, day) }) }, 1_500)
    return () => window.clearTimeout(timeout)
  }, [data, sharedReady])

  // Category and planning preferences are shared through Netlify Blobs. Do not
  // publish this browser's local copy until the server copy has been hydrated,
  // otherwise a new device could overwrite established preferences on startup.
  useEffect(() => {
    let cancelled = false
    const queue=sharedSaveQueue.current!
    void (async()=>{
      await queue.pause()
      if(cancelled)return
      const result=await loadSharedPreferencesResult()
      if(cancelled)return
      if(!result.ok){setSharedState({shared:'error',message:result.error});return}
      const baseline=sharedBaseline.current
      if(result.preferences){const remote=result.preferences;setData(previous=>{
        const hydration=prepareAllocationHydration(sharedPreferences(previous),remote,baseline)
        if(!hydration.ok){setSharedReady(false);setSharedState({shared:'error',message:hydration.error});return previous}
        const next=structuredClone(previous)
        if(syncAttempt===0)applySharedPreferences(next,hydration.preferences)
        else {
          // Retry/online refresh must not replay remote financial authorities or
          // replace unrelated local edits. Refresh only this planning contract.
          next.allocationWorkspaces=hydration.preferences.allocationWorkspaces
          next.holdingReferenceElections=hydration.preferences.holdingReferenceElections
          next.targetAlloc=hydration.preferences.targetAlloc
          next.bucketOverrides=hydration.preferences.bucketOverrides??{}
          next.incomePlan={...DEFAULT_INCOME_PLAN,...next.incomePlan,...hydration.preferences.incomePlan}
          applyPositionBuckets(next.positions,next.bucketOverrides)
        }
        sharedBaseline.current=remote
        queue.resume(remote)
        setSharedReady(true);setSharedState({shared:'saving'})
        return next
      })}else{queue.resume({});setSharedReady(true);setSharedState({shared:'saving'})}
    })()
    return () => { cancelled = true;void queue.pause() }
  }, [syncAttempt])

  useEffect(()=>{
    const reconnect=()=>retrySettingsSync()
    window.addEventListener('online',reconnect)
    return()=>window.removeEventListener('online',reconnect)
  },[retrySettingsSync])

  useEffect(() => {
    if (!sharedReady) return
    sharedSaveQueue.current?.enqueue(sharedPreferences(data))
  }, [data,sharedReady,syncAttempt])

  const mutate = useCallback((fn: (d: AppData) => AppData, label?: string) => {
    setData((prev) => {
      if (label) { undoRef.current = prev; setUndoLabel(label) }
      const next = fn(structuredClone(prev))
      // Persist in the edit path so a quick reload cannot beat a later effect.
      saveAndReport(next)
      return next
    })
  }, [saveAndReport])
  // For changes that only replace top-level fields. Everything else keeps its
  // identity, so pages do not recalculate thousands of unchanged records.
  // fn must not edit nested objects in place.
  const patch = useCallback((fn: (d: AppData) => AppData, label?: string) => {
    setData((prev) => {
      if (label) { undoRef.current = prev; setUndoLabel(label) }
      const next = fn({ ...prev })
      saveAndReport(next)
      return next
    })
  }, [saveAndReport])
  const undoLast = useCallback(() => {
    if (!undoRef.current) return
    setData(undoRef.current)
    undoRef.current = null
    setUndoLabel('')
  }, [])

  const addTransaction: StoreCtx['addTransaction'] = useCallback(
    (t) => {
      mutate((d) => {
        d.transactions.unshift({ id: uid(), tags: t.tags ?? [], ...t })
        d.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
        return d
      }, 'Add transaction')
    },
    [mutate],
  )

  const updateTransaction: StoreCtx['updateTransaction'] = useCallback(
    (id, patch) => {
      mutate((d) => {
        const i = d.transactions.findIndex((t) => t.id === id)
        if (i >= 0) {
          d.transactions[i] = { ...d.transactions[i], ...patch }
          if (Object.prototype.hasOwnProperty.call(patch, 'pl')) {
            const transaction = d.transactions[i]
            d.realizedPlOverrides = d.realizedPlOverrides ?? {}
            const key = realizedPlOverrideKey(transaction)
            if (patch.pl == null) {
              delete d.realizedPlOverrides[key]
              transaction.pl = undefined
              transaction.plEstimated = undefined
              transaction.plSource = undefined
              populateRealizedProfitLoss(d.positions, d.transactions)
            } else {
              d.realizedPlOverrides[key] = patch.pl
              transaction.plEstimated = false
              transaction.plSource = 'manual'
            }
          }
          // Category edits are intended classifications, not ephemeral row edits.
          // Keep the edit scoped to this transaction. A description-wide rule can
          // incorrectly reclassify distinct same-ticker payments and trades.
          if (patch.type) {
            const t = d.transactions[i]
            d.transactionOverrides = recordTransactionOverride(d.transactions, d.accounts, d.transactionOverrides ?? {}, id, { type: patch.type })
            t.classificationSource = 'manual'
            const contains = normalizeTransactionPattern(t.description) || t.description.trim()
            d.tagRules = (d.tagRules ?? []).filter((rule) => !(rule.setType && rule.contains.trim().toLowerCase() === contains.toLowerCase() && rule.amountDirection === amountDirection(t.amount)))
            applyRulesTo(d)
            d.balanceSnapshots = hydrateSnapshotFlows(d.balanceSnapshots ?? [], d.accounts, d.transactions)
          }
        }
        return d
      }, 'Transaction edit')
    },
    [mutate],
  )

  const setTransactionsReviewed: StoreCtx['setTransactionsReviewed'] = useCallback((ids, reviewed) => patch((d) => {
    const selected = new Set(ids)
    const reviewedAt = new Date().toISOString()
    const keys = transactionOverrideKeys(d.transactions, d.accounts)
    const overrides = { ...d.transactionOverrides }
    d.transactions = d.transactions.map((row, index) => {
      if (!selected.has(row.id)) return row
      const review = reviewed ? { reviewedAt, fingerprint: transactionReviewFingerprint(row) } : null
      const { primary, statement, legacy } = keys[index]
      const previous = [overrides[primary], overrides[statement], overrides[legacy]]
        .filter((value) => !!value).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      const edit = { ...previous, review, updatedAt: reviewedAt }
      overrides[primary] = edit
      if (statement) overrides[statement] = edit
      return { ...row, review }
    })
    d.transactionOverrides = overrides
    return d
  }, reviewed ? 'Mark transactions reviewed' : 'Undo transaction review'), [patch])

  const reviewFunding: StoreCtx['reviewFunding'] = useCallback((id, kind, partnerId,purpose) => mutate((d) => {
    if (saveFundingReview(d, id, kind, partnerId,undefined,purpose)) {
      applyRulesTo(d)
      d.balanceSnapshots = hydrateSnapshotFlows(d.balanceSnapshots ?? [], d.accounts, d.transactions)
    }
    return d
  }, 'Funding review'), [mutate])
  const reviewFundingGroup:StoreCtx['reviewFundingGroup']=useCallback((ids,fee)=>mutate(d=>{
    if(saveFundingGroup(d,ids,fee))d.balanceSnapshots=hydrateSnapshotFlows(d.balanceSnapshots??[],d.accounts,d.transactions)
    return d
  },'Match account transfer'),[mutate])

  const confirmBankFunding: StoreCtx['confirmBankFunding'] = useCallback((candidates) => mutate(d => {
    if (saveBankFundingBatch(d, candidates)) {
      applyRulesTo(d)
      d.balanceSnapshots = hydrateSnapshotFlows(d.balanceSnapshots ?? [], d.accounts, d.transactions)
    }
    return d
  }, 'Confirm bank transfers as outside funding'), [mutate])

  const assignTransactionSymbol: StoreCtx['assignTransactionSymbol'] = useCallback(
    (id, rawSymbol) => mutate((d) => {
      const transaction = d.transactions.find((item) => item.id === id)
      const symbol = rawSymbol.trim().toUpperCase()
      if (!transaction || !symbol) return d
      d.transactionOverrides = recordTransactionOverride(d.transactions, d.accounts, d.transactionOverrides ?? {}, id, { symbol })
      transaction.symbol = symbol
      transaction.symbolSource = 'manual'
      const contains = dividendDescriptionKey(transaction.description)
      if (contains && hasDividendIdentity(transaction.description)) {
        d.symbolRules = (d.symbolRules ?? []).filter((rule) => !(rule.accountId === transaction.accountId && rule.contains === contains))
        d.symbolRules.push({ id: uid(), contains, symbol, accountId: transaction.accountId })
        resolveDividendSymbols(d.positions, d.transactions, d.symbolRules)
      }
      return d
    }, 'Symbol assignment'),
    [mutate],
  )

  const enrichDividendSymbols: StoreCtx['enrichDividendSymbols'] = useCallback(
    (matches) => mutate((d) => {
      for (const match of matches) {
        const transaction = d.transactions.find((item) => item.id === match.transactionId)
        const symbol = match.symbol.trim().toUpperCase()
        if (!transaction || !symbol) continue
        transaction.symbol = symbol
        transaction.symbolSource = 'manual'
        const contains = dividendDescriptionKey(transaction.description)
        if (!contains || !hasDividendIdentity(transaction.description)) continue
        d.symbolRules = (d.symbolRules ?? []).filter((rule) => !(rule.accountId === transaction.accountId && rule.contains === contains))
        d.symbolRules.push({ id: uid(), contains, symbol, accountId: transaction.accountId })
      }
      resolveDividendSymbols(d.positions, d.transactions, d.symbolRules)
      return d
    }),
    [mutate],
  )

  const applyRealizedPlMatches: StoreCtx['applyRealizedPlMatches'] = useCallback(
    (matches, fileName) => mutate((d) => {
      const batchId = uid()
      const importedAt = new Date().toISOString()
      const realizedPlKeys: string[] = []
      d.realizedPlOverrides = d.realizedPlOverrides ?? {}
      for (const match of matches) {
        const transaction = d.transactions.find((row) => row.id === match.transactionId)
        if (!transaction) continue
        transaction.pl = match.pl
        transaction.plEstimated = false
        transaction.plSource = 'csv'
        transaction.dataSource = 'csv'
        const overrideKey = realizedPlOverrideKey(transaction)
        d.realizedPlOverrides[overrideKey] = match.pl
        realizedPlKeys.push(overrideKey)
        const captured = captureCsvAuthority(d.accounts, [], [transaction], importedAt, batchId)
        d.csvTransactionAuthority = mergeTransactionAuthority(d.csvTransactionAuthority ?? [], captured.transactions)
      }
      d.importHistory = [{ id: batchId, importedAt, files: [fileName ?? 'Schwab Realized Gain/Loss CSV'], positions: 0, transactions: 0, realizedPl: matches.length, realizedPlKeys, status: 'active' as const }, ...(d.importHistory ?? [])].slice(0, 100)
      return d
    }, `Import realized P/L for ${matches.length} sale${matches.length === 1 ? '' : 's'}`), [mutate],
  )

  const deleteTransaction: StoreCtx['deleteTransaction'] = useCallback(
    (id) => {
      mutate((d) => {
        const transaction = d.transactions.find((t) => t.id === id)
        if (transaction) d.archivedTransactions = [transaction, ...(d.archivedTransactions ?? [])]
        d.transactions = d.transactions.filter((t) => t.id !== id)
        return d
      }, 'Archive transaction')
    },
    [mutate],
  )

  const restoreTransaction: StoreCtx['restoreTransaction'] = useCallback(
    (id) => mutate((d) => {
      const transaction = (d.archivedTransactions ?? []).find((t) => t.id === id)
      if (transaction) d.transactions = [transaction, ...d.transactions].sort((a, b) => b.date.localeCompare(a.date))
      d.archivedTransactions = (d.archivedTransactions ?? []).filter((t) => t.id !== id)
      return d
    }, 'Restore transaction'), [mutate],
  )

  const archiveTransactions: StoreCtx['archiveTransactions'] = useCallback(
    (ids) => mutate((d) => {
      const selected = new Set(ids)
      const archived = d.transactions.filter((transaction) => selected.has(transaction.id))
      d.archivedTransactions = [...archived, ...(d.archivedTransactions ?? [])]
      d.transactions = d.transactions.filter((transaction) => !selected.has(transaction.id))
      return d
    }, `Archive ${ids.length} duplicate transaction${ids.length === 1 ? '' : 's'}`), [mutate],
  )

  const dismissDuplicateFlags: StoreCtx['dismissDuplicateFlags'] = useCallback((ids) => mutate((d) => {
    d.transactionOverrides = recordTransactionOverride(d.transactions, d.accounts, d.transactionOverrides ?? {}, ids, { duplicateReviewed: true })
    const selected = new Set(ids)
    for (const transaction of d.transactions) if (selected.has(transaction.id)) transaction.duplicateReviewed = true
    return d
  }, 'Clear duplicate flags'), [mutate])

  const addTag: StoreCtx['addTag'] = useCallback(
    (id, tag) => {
      const clean = tag.trim()
      if (!clean) return
      mutate((d) => {
        const t = d.transactions.find((x) => x.id === id)
        if (t && !t.tags.includes(clean)) t.tags.push(clean)
        if (t) d.transactionOverrides = recordTransactionOverride(d.transactions, d.accounts, d.transactionOverrides ?? {}, id, { tags: [...t.tags] })
        return d
      })
    },
    [mutate],
  )

  const removeTag: StoreCtx['removeTag'] = useCallback(
    (id, tag) => {
      mutate((d) => {
        const t = d.transactions.find((x) => x.id === id)
        if (t) t.tags = t.tags.filter((x) => x !== tag)
        if (t) d.transactionOverrides = recordTransactionOverride(d.transactions, d.accounts, d.transactionOverrides ?? {}, id, { tags: [...t.tags] })
        return d
      })
    },
    [mutate],
  )

  const syncAll: StoreCtx['syncAll'] = useCallback(() => {
    mutate(d=>{refreshSamplePrices(d,new Date().toISOString());return d})
  }, [mutate])

  const syncConnection: StoreCtx['syncConnection'] = useCallback(id=>{
    mutate(d=>{refreshSamplePrices(d,new Date().toISOString(),Math.random,id);return d})
  },[mutate])

  const addConnection: StoreCtx['addConnection'] = useCallback(
    (broker) => {
      mutate((d) => {
        const now = new Date().toISOString()
        d.connections.push({
          id: uid(),
          broker,
          status: 'Active',
          accountIds: [],
          lastSynced: now,
          events: [{ at: now, kind: 'connect', message: `Connection established with ${broker}` }],
        })
        return d
      })
    },
    [mutate],
  )

  const removeConnection: StoreCtx['removeConnection'] = useCallback(
    (id) => {
      mutate((d) => {
        d.connections = d.connections.filter((c) => c.id !== id)
        return d
      })
    },
    [mutate],
  )

  const updateAccountImport: StoreCtx['updateAccountImport'] = useCallback((result, accountId, fingerprint) => {
    mutate(d => {
      // A sync or edit after preview must never silently change the approved plan.
      if (JSON.stringify([d.accounts, d.positions, d.transactions, d.archivedTransactions]) !== fingerprint) return d
      const account = d.accounts.find(a => a.id === accountId)
      if (!account) return d
      const plan = planAccountImport(account, d.positions, d.transactions, result, d.archivedTransactions)
      d.positions = plan.positions
      d.transactions = plan.transactions
      const importedAt = new Date().toISOString(), batchId = uid()
      const accepted = plan.authorityTransactions
      const captured = captureCsvAuthority(d.accounts, plan.positionUpdates, accepted, importedAt, batchId)
      d.csvPositionAuthority = mergePositionAuthority(d.csvPositionAuthority ?? [], captured.positions)
      d.csvTransactionAuthority = mergeTransactionAuthority(d.csvTransactionAuthority ?? [], captured.transactions)
      d.importHistory = [{id: batchId, importedAt, files: result.importFiles ?? ['Account CSV update'], positions: plan.positionUpdates.length, transactions: accepted.length, realizedPl: accepted.filter(t => t.plSource === 'csv').length, status: 'active' as const}, ...(d.importHistory ?? [])].slice(0, 100)
      applyTransactionOverrides(d.transactions, d.accounts, d.transactionOverrides ?? {})
      applyRulesTo(d)
      applyRealizedPlOverrides(d.transactions, d.realizedPlOverrides)
      if (d.balanceSnapshots?.length) d.balanceSnapshots = hydrateSnapshotFlows(d.balanceSnapshots, d.accounts, d.transactions)
      return d
    }, 'Update existing account from CSV')
  }, [mutate])

  const applyImport: StoreCtx['applyImport'] = useCallback(
    (result, mode, source = 'imported') => {
      const now = new Date().toISOString()
      mutate((d) => {
        const wasSample = d.source === 'sample'
        const previousPositions = d.positions
        const previousTransactions = d.transactions
        let nextPositions = result.positions
        let nextTransactions = result.transactions
        let csvConflicts = 0
        let csvConflictDetails: NonNullable<AppData['lastSyncChanges']>['csvConflictDetails'] = []
        if (source === 'imported') {
          const batchId = uid()
          const captured = captureCsvAuthority(result.accounts, result.positions, result.transactions, now, batchId)
          d.importHistory = [{ id: batchId, importedAt: now, files: result.importFiles ?? ['Schwab CSV'], positions: result.positions.length, transactions: result.transactions.length, realizedPl: result.transactions.filter((row) => row.pl != null).length, status: 'active' as const }, ...(d.importHistory ?? [])].slice(0, 100)
          if (mode === 'replace') {
            if (captured.positions.length) d.csvPositionAuthority = captured.positions
            if (captured.transactions.length) d.csvTransactionAuthority = captured.transactions
          } else {
            d.csvPositionAuthority = mergePositionAuthority(d.csvPositionAuthority ?? [], captured.positions)
            d.csvTransactionAuthority = mergeTransactionAuthority(d.csvTransactionAuthority ?? [], captured.transactions)
          }
          nextPositions = result.positions.map((position) => ({ ...position, dataSource: 'csv' }))
          nextTransactions = result.transactions.map((transaction) => ({ ...transaction, dataSource: 'csv' }))
        } else {
          const reconciled = reconcileCsvAuthority(result.accounts, result.positions, result.transactions, d.csvPositionAuthority ?? [], d.csvTransactionAuthority ?? [])
          nextPositions = reconciled.positions
          nextTransactions = reconcileStatementTransactions(result.accounts, reconciled.transactions, d.statementTransactions ?? []).transactions
          csvConflicts = reconciled.conflicts
          csvConflictDetails = reconciled.conflictDetails
        }
        nextPositions = applyStatementCostBasis(result.accounts, nextPositions, d.historicalBalances ?? [], d.csvPositionAuthority)
        d.source = source
        if (source === 'live') {
          const clientSnapshots = result.accounts
            .map((account) => createBalanceSnapshot(account, result.transactions, now, 'sync', true))
            .filter((snapshot): snapshot is NonNullable<typeof snapshot> => !!snapshot)
            .map(snapshotMonth)
          d.balanceSnapshots = mergeSnapshotMonths(d.balanceSnapshots ?? [], [...(result.balanceSnapshots ?? []), ...clientSnapshots])
          if (result.snapshotStatus && (!d.snapshotStatus || result.snapshotStatus.attemptedAt >= d.snapshotStatus.attemptedAt)) d.snapshotStatus = result.snapshotStatus
        }
        if (mode === 'replace') {
          const merged = source === 'live' ? mergeLiveAccounts(wasSample ? { accounts: [], positions: [], transactions: [] } : d, { ...result, positions: nextPositions, transactions: nextTransactions }) : { accounts: result.accounts, positions: nextPositions, transactions: nextTransactions }
          if ('accountAliases' in merged) for (const [oldId, newId] of Object.entries(merged.accountAliases)) {
            for (const [key, bucket] of Object.entries(d.bucketOverrides ?? {})) if (key.startsWith(`${oldId}|`)) {
              const newKey = `${newId}|${key.slice(oldId.length + 1)}`
              d.bucketOverrides ??= {}
              d.bucketOverrides[newKey] ??= bucket
              delete d.bucketOverrides[key]
            }
            for (const rule of d.symbolRules ?? []) if (rule.accountId === oldId) rule.accountId = newId
            for (const connection of d.connections) connection.accountIds = connection.accountIds.map((id) => id === oldId ? newId : id)
            d.soldSymbols = d.soldSymbols?.map((key) => key.startsWith(`${oldId}|`) ? `${newId}|${key.slice(oldId.length + 1)}` : key)
          }
          d.accounts = merged.accounts
          d.positions = merged.positions
          d.transactions = merged.transactions
        } else {
          const existingIds = new Set(d.accounts.map((a) => a.id))
          d.accounts.push(...result.accounts.filter((a) => !existingIds.has(a.id)))
          d.positions.push(...nextPositions)
          d.transactions.unshift(...nextTransactions)
          d.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
        }
        d.bucketOverrides = d.bucketOverrides ?? {}
        applyPositionBuckets(d.positions, d.bucketOverrides)
        // Keep positions marked sold in the tracker out of the synced set.
        const sold = new Set(d.soldSymbols ?? [])
        if (sold.size) d.positions = d.positions.filter((p) => !sold.has(soldKey(p.accountId, p.symbol)))
        // Daily value series for time-weighted return (from the live sync).
        if (result.twr) d.twr = d.accounts.length > result.accounts.length ? { ...result.twr, byAccount: { ...d.twr?.byAccount, ...result.twr.byAccount }, all: [], note: 'Some saved accounts were not returned by the latest sync; combined history is unavailable.' } : result.twr
        if (result.insights) d.insights = result.insights
        if (source === 'live') d.accountSyncCoverage = result.accountSyncCoverage
        // Classify known Schwab descriptions, then let user rules take precedence.
        classifyKnownOthers(d)
        applyRulesTo(d)
        resolveDividendSymbols(d.positions, d.transactions, d.symbolRules)
        populateRealizedProfitLoss(d.positions, d.transactions)
        applyRealizedPlOverrides(d.transactions, d.realizedPlOverrides)
        if (source === 'live' && d.balanceSnapshots?.length) d.balanceSnapshots = hydrateSnapshotFlows(d.balanceSnapshots, d.accounts, d.transactions)
        // Reflect the import as a connection so the Connections page shows it.
        const broker = result.broker || 'Schwab'
        d.connections = [
          {
            id: 'conn_' + uid(),
            broker,
            status: 'Active',
            accountIds: result.accounts.map((a) => a.id),
            lastSynced: now,
            events: [{ at: now, kind: source === 'live' ? 'sync' : 'connect', message: `${source === 'live' ? 'Synced' : 'Imported'} ${result.accounts.length} account(s) from ${source === 'live' ? 'Schwab API' : 'CSV'}` }],
          },
          ...(mode === 'merge' ? d.connections : source === 'live' && !wasSample ? d.connections.map((connection) => ({ ...connection, accountIds: connection.accountIds.filter((id) => !result.accounts.some((account) => account.id === id)) })).filter((connection) => connection.accountIds.length) : []),
        ]
        d.lastSyncAt = now
        const syncChanges = summarizeSync(previousPositions, previousTransactions, d.positions, d.transactions, now)
        syncChanges.csvConflicts = csvConflicts
        syncChanges.csvConflictDetails = csvConflictDetails
        d.lastSyncChanges = syncChanges
        return d
      })
      if (source !== 'live') setScope('all')
    },
    [mutate, setScope],
  )

  const applyHistoricalBalances: StoreCtx['applyHistoricalBalances'] = useCallback((balances, statements = []) => {
    mutate((d) => {
      d.historicalBalances = mergeHistoricalBalances(d.historicalBalances ?? [], balances, d.accounts)
      const canonical = statements.filter((group) => group.complete).map((group) => {
        const accountMask = statementAccount(group, d.accounts)?.mask ?? group.accountMask
        return { ...group, accountMask, transactions: group.transactions.map((row) => ({ ...row, statement: row.statement ? { ...row.statement, key: `${accountMask}|${row.statement.key.split('|').slice(1).join('|')}` } : undefined })) }
      })
      d.positions = applyStatementCostBasis(d.accounts, d.positions, d.historicalBalances ?? [], d.csvPositionAuthority)
      d.statementTransactions = mergeStatementTransactions(d.statementTransactions, canonical)
      d.transactions = reconcileStatementTransactions(d.accounts, d.transactions, d.statementTransactions).transactions
      applyRulesTo(d)
      resolveDividendSymbols(d.positions, d.transactions, d.symbolRules)
      populateRealizedProfitLoss(d.positions, d.transactions)
      applyRealizedPlOverrides(d.transactions, d.realizedPlOverrides)
      d.balanceSnapshots = hydrateSnapshotFlows(d.balanceSnapshots ?? [], d.accounts, d.transactions)
      return d
    }, 'Import Schwab statements')
  }, [mutate])

  const reset: StoreCtx['reset'] = useCallback(() => {
    const seed = buildSeed()
    applyRulesTo(seed)
    setData(seed)
    setScope('all')
  }, [setScope])

  const rollbackImport: StoreCtx['rollbackImport'] = useCallback((id) => mutate((d) => {
    const entry = (d.importHistory ?? []).find((row) => row.id === id)
    d.csvPositionAuthority = (d.csvPositionAuthority ?? []).filter((row) => row.importBatchId !== id)
    d.csvTransactionAuthority = (d.csvTransactionAuthority ?? []).filter((row) => row.importBatchId !== id)
    for (const key of entry?.realizedPlKeys ?? []) delete d.realizedPlOverrides?.[key]
    d.importHistory = (d.importHistory ?? []).map((row) => row.id === id ? { ...row, status: 'rolled_back' } : row)
    return d
  }, 'CSV import rollback'), [mutate])

  const clearCsvAuthority: StoreCtx['clearCsvAuthority'] = useCallback((accountMask, kind) => mutate((d) => {
    if (kind === 'positions') d.csvPositionAuthority = (d.csvPositionAuthority ?? []).filter((row) => row.accountMask !== accountMask)
    else if (kind === 'transactions') d.csvTransactionAuthority = (d.csvTransactionAuthority ?? []).filter((row) => row.accountMask !== accountMask)
    else {
      d.csvTransactionAuthority = (d.csvTransactionAuthority ?? []).filter((row) => row.accountMask !== accountMask || row.transaction.pl == null)
      const accountIds = new Set(d.accounts.filter((account) => account.mask === accountMask).map((account) => account.id))
      d.realizedPlOverrides = Object.fromEntries(Object.entries(d.realizedPlOverrides ?? {}).filter(([key]) => !accountIds.has(key.split('|')[0])))
    }
    return d
  }, `Clear ${kind} CSV authority`), [mutate])

  const setFreshnessThresholds: StoreCtx['setFreshnessThresholds'] = useCallback((value) => patch((d) => {
    d.freshnessThresholds = { ...DEFAULT_FRESHNESS, ...(value ?? {}) }
    return d
  }), [patch])
  const setAccountOpenMonth: StoreCtx['setAccountOpenMonth'] = useCallback((mask, month) => patch((d) => {
    const next = { ...(d.accountOpenMonths ?? {}) }
    if (month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) next[mask] = month
    else delete next[mask]
    d.accountOpenMonths = next
    return d
  }), [patch])
  const setAllocationWorkspace:StoreCtx['setAllocationWorkspace']=useCallback((scope,changes)=>{
    validateAllocationWorkspace({...EMPTY_ALLOCATION_WORKSPACE,...data.allocationWorkspaces?.[scope]?.value,...changes},scope)
    if(sharedReady)setSharedState(previous=>({...previous,shared:'saving',message:undefined}))
    patch(d=>{const previous=d.allocationWorkspaces?.[scope];const value={...(previous?.value??EMPTY_ALLOCATION_WORKSPACE),...changes};d.allocationWorkspaces={...d.allocationWorkspaces,[scope]:stampAllocationWorkspace(scope,value,previous)};return d})
  },[patch,data.allocationWorkspaces,sharedReady])
  const setHoldingReferenceElection:StoreCtx['setHoldingReferenceElection']=useCallback((source,value)=>{
    const key=allocationElectionKey(source,value.accountId,value.symbol)
    stampHoldingElection(source,value)
    if(sharedReady)setSharedState(previous=>({...previous,shared:'saving',message:undefined}))
    patch(d=>{d.holdingReferenceElections={...d.holdingReferenceElections,[key]:stampHoldingElection(source,value,d.holdingReferenceElections?.[key])};return d})
  },[patch,sharedReady])

  const setSavedTransactionViews: StoreCtx['setSavedTransactionViews'] = useCallback((value) => patch((d) => { d.savedTransactionViews = value; return d }), [patch])

  const restoreBackup: StoreCtx['restoreBackup'] = useCallback((backup) => {
    if (!backup || backup.version !== 1 || !Array.isArray(backup.accounts) || !Array.isArray(backup.positions) || !Array.isArray(backup.transactions)) throw new Error('Invalid SimonFIRE backup')
    const restored={...structuredClone(backup),...restoreAllocationRecords(backup,data)}
    saveAndReport(restored)
    setData(restored)
    setScope('all')
  }, [setScope,saveAndReport,data])

  const setKeepList: StoreCtx['setKeepList'] = useCallback(
    (list) => patch((d) => {
      d.keepList = list
      return d
    }),
    [patch],
  )

  const setIncomePlan: StoreCtx['setIncomePlan'] = useCallback(
    (plan) => patch((d) => { d.incomePlan = plan; return d }),
    [patch],
  )

  const toggleSpendingExclusion: StoreCtx['toggleSpendingExclusion'] = useCallback(
    (key) => patch((d) => {
      const excluded = new Set(d.spendingExclusions ?? [])
      if (excluded.has(key)) excluded.delete(key)
      else excluded.add(key)
      d.spendingExclusions = [...excluded]
      return d
    }, 'Spending exclusion'),
    [patch],
  )

  // Mark a holding sold: log the realized sale and drop it from the tracker.
  // Does NOT place a brokerage order — that's done at Schwab.
  const sellOne = (d: AppData, accountId: string, symbol: string) => {
    const i = d.positions.findIndex((p) => p.accountId === accountId && p.symbol === symbol)
    if (i < 0) return
    const p = d.positions[i]
    const proceeds = +(p.shares * p.lastPrice).toFixed(2)
    const pl = +(p.shares * (p.lastPrice - p.avgCost)).toFixed(2)
    d.transactions.unshift({
      id: uid(),
      accountId,
      date: new Date().toISOString().slice(0, 10),
      type: 'Sell',
      symbol,
      description: `Sold ${p.shares} ${symbol} (off-plan)`,
      amount: proceeds,
      units: -p.shares,
      pl,
      tags: ['rebalance'],
    })
    d.positions.splice(i, 1)
    d.soldSymbols = d.soldSymbols ?? []
    const key = soldKey(accountId, symbol)
    if (!d.soldSymbols.includes(key)) d.soldSymbols.push(key)
  }

  const sellPosition: StoreCtx['sellPosition'] = useCallback(
    (accountId, symbol) => mutate((d) => {
      sellOne(d, accountId, symbol)
      d.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      return d
    }),
    [mutate],
  )

  const sellOffPlan: StoreCtx['sellOffPlan'] = useCallback(
    (keepSet) => mutate((d) => {
      const off = d.positions.filter(
        (p) => !keepSet.has(String(p.symbol).toUpperCase().replace(/[^A-Z0-9]/g, '')),
      )
      for (const p of off) sellOne(d, p.accountId, p.symbol)
      d.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      return d
    }),
    [mutate],
  )

  const unsell: StoreCtx['unsell'] = useCallback(
    (accountId, symbol) => mutate((d) => {
      const key = soldKey(accountId, symbol)
      d.soldSymbols = (d.soldSymbols ?? []).filter((k) => k !== key)
      return d
    }),
    [mutate],
  )

  const setTargetAlloc: StoreCtx['setTargetAlloc'] = useCallback(
    (alloc) => patch((d) => {
      d.targetAlloc = alloc
      return d
    }),
    [patch],
  )

  const setPositionBucket: StoreCtx['setPositionBucket'] = useCallback(
    (accountId, symbol, bucket) => mutate((d) => {
      const key = `${accountId}|${symbol}`
      d.bucketOverrides = { ...(d.bucketOverrides ?? {}), [key]: bucket }
      applyPositionBuckets(d.positions, d.bucketOverrides)
      return d
    }), [mutate],
  )

  const addRule: StoreCtx['addRule'] = useCallback(
    (rule) => mutate((d) => {
      upsertRule(d, rule)
      applyRulesTo(d)
      return d
    }),
    [mutate],
  )

  const updateRule: StoreCtx['updateRule'] = useCallback(
    (id, patch) => mutate((d) => {
      d.tagRules = (d.tagRules ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r))
      applyRulesTo(d)
      return d
    }),
    [mutate],
  )

  const removeRule: StoreCtx['removeRule'] = useCallback(
    (id) => mutate((d) => {
      const gone = (d.tagRules ?? []).find((r) => r.id === id)
      d.tagRules = (d.tagRules ?? []).filter((r) => r.id !== id)
      applyRulesTo(d, gone?.tag ? [gone.tag] : undefined)
      return d
    }),
    [mutate],
  )

  const addHedgeRoll: StoreCtx['addHedgeRoll'] = useCallback(
    (roll) => patch((d) => { d.hedgeRolls = [...(d.hedgeRolls ?? []), { ...roll, id: uid(), createdAt: new Date().toISOString() }]; return d }),
    [patch],
  )
  const updateHedgeRoll: StoreCtx['updateHedgeRoll'] = useCallback(
    (id, changes) => patch((d) => { d.hedgeRolls = (d.hedgeRolls ?? []).map((r) => r.id === id ? { ...r, ...changes } : r); return d }),
    [patch],
  )
  const removeHedgeRoll: StoreCtx['removeHedgeRoll'] = useCallback(
    (id) => patch((d) => { d.hedgeRolls = (d.hedgeRolls ?? []).filter((r) => r.id !== id); return d }),
    [patch],
  )

  const value = useMemo<StoreCtx>(
    () => ({
      data,
      scope,
      setScope,
      dateRange,
      setDateRange,
      settingsPersistence,
      retrySettingsSync,
      setAllocationWorkspace,
      setHoldingReferenceElection,
      addTransaction,
      setTransactionsReviewed,
      updateTransaction,
      reviewFunding,
      reviewFundingGroup,
      confirmBankFunding,
      assignTransactionSymbol,
      enrichDividendSymbols,
      applyRealizedPlMatches,
      deleteTransaction,
      archiveTransactions,
      dismissDuplicateFlags,
      restoreTransaction,
      undoLabel,
      undoLast,
      addTag,
      removeTag,
      syncAll,
      syncConnection,
      addConnection,
      removeConnection,
      applyImport,
      updateAccountImport,
      rollbackImport,
      clearCsvAuthority,
      applyHistoricalBalances,
      setFreshnessThresholds,
      setAccountOpenMonth,
      setSavedTransactionViews,
      restoreBackup,
      reset,
      setKeepList,
      sellPosition,
      sellOffPlan,
      unsell,
      setTargetAlloc,
      setPositionBucket,
      setIncomePlan,
      toggleSpendingExclusion,
      addRule,
      updateRule,
      removeRule,
      addHedgeRoll,
      updateHedgeRoll,
      removeHedgeRoll,
    }),
    [
      data,
      scope,
      setScope,
      dateRange,
      setDateRange,
      settingsPersistence,
      retrySettingsSync,
      setAllocationWorkspace,
      setHoldingReferenceElection,
      addTransaction,
      setTransactionsReviewed,
      updateTransaction,
      reviewFunding,
      reviewFundingGroup,
      confirmBankFunding,
      assignTransactionSymbol,
      enrichDividendSymbols,
      applyRealizedPlMatches,
      deleteTransaction,
      archiveTransactions,
      dismissDuplicateFlags,
      restoreTransaction,
      undoLabel,
      undoLast,
      addTag,
      removeTag,
      syncAll,
      syncConnection,
      addConnection,
      removeConnection,
      applyImport,
      updateAccountImport,
      rollbackImport,
      clearCsvAuthority,
      setFreshnessThresholds,
      setAccountOpenMonth,
      setSavedTransactionViews,
      restoreBackup,
      reset,
      setKeepList,
      sellPosition,
      sellOffPlan,
      unsell,
      setTargetAlloc,
      setPositionBucket,
      setIncomePlan,
      toggleSpendingExclusion,
      addRule,
      updateRule,
      removeRule,
      addHedgeRoll,
      updateHedgeRoll,
      removeHedgeRoll,
      applyHistoricalBalances,
    ],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useStore must be used within StoreProvider')
  return c
}

// Convenience: positions/transactions filtered by current account scope.
/** Ids of both legs of every matched transfer between your own accounts. */
export function useInternalTransferIds(): ReadonlySet<string> {
  const { data } = useStore()
  return useMemo(() => fundingTransfers(data.transactions).ids, [data.transactions])
}

export function useScoped() {
  const { data, scope } = useStore()
  const positions = useMemo(
    () => scope === 'all' ? data.positions : data.positions.filter((p) => p.accountId === scope),
    [data.positions, scope],
  )
  const transactions = useMemo(
    () => scope === 'all' ? data.transactions : data.transactions.filter((t) => t.accountId === scope),
    [data.transactions, scope],
  )
  return useMemo(() => ({
    accounts: data.accounts,
    positions,
    transactions,
    connections: data.connections,
    lastSyncAt: data.lastSyncAt,
    scope,
  }), [data.accounts, positions, transactions, data.connections, data.lastSyncAt, scope])
}

import type { Account, Transaction, TransactionOverride, TxnType } from './types'

type Overrides = Record<string, TransactionOverride>
const normalize = (text: string) => text.trim().toUpperCase().replace(/\s+/g, ' ')

// Type is intentionally absent: changing a category must not change identity.
// Occurrence distinguishes identical CSV rows; broker IDs distinguish live fills
// even when Schwab returns them in a different order on the next sync.
export function transactionOverrideKeys(transactions: Transaction[], accounts: Account[]) {
  const counts = new Map<string, number>()
  const accountKeys = new Map<string, string>()
  for (const account of accounts) if (!accountKeys.has(account.id)) accountKeys.set(account.id, `${account.broker}:${account.mask.replace(/\D/g, '')}`)
  return transactions.map((row) => {
    const accountKey = accountKeys.get(row.accountId) ?? row.accountId
    const fingerprint = JSON.stringify([accountKey, row.date, normalize(row.symbol ?? ''), normalize(row.description), row.amount.toFixed(2), row.units.toFixed(6)])
    const occurrence = counts.get(fingerprint) ?? 0
    counts.set(fingerprint, occurrence + 1)
    return {
      primary: row.brokerTransactionId ? JSON.stringify([accountKey, row.brokerTransactionId]) : row.statement ? JSON.stringify([accountKey, 'statement', row.statement.key]) : `${fingerprint}:${occurrence}`,
      statement: row.statement ? JSON.stringify([accountKey, 'statement', row.statement.key]) : '',
      legacy: `${fingerprint}:${occurrence}`,
    }
  })
}

export function mergeTransactionOverrides(current: Overrides = {}, incoming: Overrides = {}): Overrides {
  const merged = { ...current }
  for (const [key, value] of Object.entries(incoming)) {
    if (!merged[key] || value.updatedAt > merged[key].updatedAt) merged[key] = value
  }
  return merged
}

export function recordTransactionOverride(transactions: Transaction[], accounts: Account[], overrides: Overrides, ids: string | string[], patch: Omit<TransactionOverride, 'updatedAt'>, updatedAt = new Date().toISOString()): Overrides {
  const selected = new Set(typeof ids === 'string' ? [ids] : ids)
  const keys = transactionOverrideKeys(transactions, accounts)
  const next = { ...overrides }
  transactions.forEach((row, index) => {
    if (!selected.has(row.id)) return
    const { primary, legacy, statement } = keys[index]
    next[primary] = { ...(overrides[primary] ?? overrides[statement] ?? overrides[legacy]), ...patch, updatedAt }
    if (statement) next[statement] = next[primary]
  })
  return next
}

export function applyTransactionOverrides(transactions: Transaction[], accounts: Account[], overrides: Overrides = {}) {
  if (!Object.keys(overrides).length) return
  const keys = transactionOverrideKeys(transactions, accounts)
  transactions.forEach((row, index) => {
    const { primary, legacy, statement } = keys[index]
    const edit = [overrides[primary], overrides[statement], overrides[legacy]].filter((value): value is TransactionOverride => !!value)
      .reduce<TransactionOverride | undefined>((latest, value) => !latest || value.updatedAt > latest.updatedAt ? value : latest, undefined)
    if (!edit) return
    if (edit.type) { row.type = edit.type; row.classificationSource = 'manual' }
    if (edit.symbol) { row.symbol = edit.symbol; row.symbolSource = 'manual' }
    if (edit.duplicateReviewed != null) row.duplicateReviewed = edit.duplicateReviewed
    if (edit.review !== undefined) row.review = edit.review ? { ...edit.review } : null
    if (edit.tags) row.tags = [...edit.tags]
    if (edit.fundingReview) row.fundingReview = { ...edit.fundingReview }
  })
}

// Recover edits still present in browsers that used the old row-only format.
export function migrateTransactionOverrides(transactions: Transaction[], accounts: Account[], overrides: Overrides = {}): Overrides {
  const migrated = { ...overrides }
  const edited = (row: Transaction) => row.classificationSource === 'manual' || row.symbolSource === 'manual' || row.duplicateReviewed || row.fundingReview
  if (!transactions.some(edited)) return migrated
  const keys = transactionOverrideKeys(transactions, accounts)
  transactions.forEach((row, index) => {
    const { primary, legacy } = keys[index]
    if (migrated[primary] || migrated[legacy]) return
    if (!edited(row)) return
    migrated[primary] = { updatedAt: '1970-01-01T00:00:00.000Z',
      ...(row.classificationSource === 'manual' ? { type: row.type } : {}),
      ...(row.symbolSource === 'manual' && row.symbol ? { symbol: row.symbol } : {}),
      ...(row.duplicateReviewed ? { duplicateReviewed: true } : {}),
      ...(row.fundingReview ? { fundingReview: { ...row.fundingReview } } : {}),
    }
  })
  return migrated
}

const categories = new Set<TxnType>(['Buy', 'Sell', 'Dividend', 'Interest', 'Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Transfer', 'Fee', 'Tax Withholding', 'Corporate Action', 'Other'])

export function cleanTransactionOverrides(input: unknown): Overrides {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const result: Overrides = {}
  for (const [key, value] of Object.entries(input).slice(0, 20_000)) {
    if (key.length > 2_000 || !value || typeof value !== 'object') continue
    const row = value as TransactionOverride
    if (typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) continue
    const cleaned: TransactionOverride = { updatedAt: new Date(row.updatedAt).toISOString() }
    if (row.review === null) cleaned.review = null
    else if (row.review && typeof row.review.fingerprint === 'string' && row.review.fingerprint.length <= 10000 && typeof row.review.reviewedAt === 'string' && Number.isFinite(Date.parse(row.review.reviewedAt))) cleaned.review = { fingerprint: row.review.fingerprint, reviewedAt: new Date(row.review.reviewedAt).toISOString() }
    if (row.type && categories.has(row.type)) cleaned.type = row.type
    if (typeof row.symbol === 'string' && /^[A-Z0-9./^-]{1,32}$/i.test(row.symbol.trim())) cleaned.symbol = row.symbol.trim().toUpperCase()
    if (typeof row.duplicateReviewed === 'boolean') cleaned.duplicateReviewed = row.duplicateReviewed
    const baseType=row.fundingReview&&'baseType' in row.fundingReview&&row.fundingReview.baseType&&categories.has(row.fundingReview.baseType)?row.fundingReview.baseType:undefined
    if (row.fundingReview?.kind === 'auto') cleaned.fundingReview = { kind: 'auto' }
    else if(row.fundingReview?.kind==='bookkeeping')cleaned.fundingReview={kind:'bookkeeping',...(baseType?{baseType}:{})}
    else if(row.fundingReview?.kind==='external')cleaned.fundingReview={kind:'external',...(baseType?{baseType}:{}),...(row.fundingReview.purpose==='funding'||row.fundingReview.purpose==='spending'?{purpose:row.fundingReview.purpose}:{})}
    else if (row.fundingReview?.kind === 'internal' && typeof row.fundingReview.pairId === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(row.fundingReview.pairId)) cleaned.fundingReview = { kind: 'internal', pairId: row.fundingReview.pairId,...(baseType?{baseType}:{}),...(Number.isFinite(row.fundingReview.fee)&&row.fundingReview.fee!>=0&&row.fundingReview.fee!<=1e9?{fee:row.fundingReview.fee}:{}) }
    if (Array.isArray(row.tags)) cleaned.tags = row.tags.filter((tag) => typeof tag === 'string' && tag.length <= 160).slice(0, 100)
    if (cleaned.review !== undefined || cleaned.type || cleaned.symbol || cleaned.duplicateReviewed != null || cleaned.tags || cleaned.fundingReview) Object.defineProperty(result, key, { value: cleaned, enumerable: true, configurable: true, writable: true })
  }
  return result
}

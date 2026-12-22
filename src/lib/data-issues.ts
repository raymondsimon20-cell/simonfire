import type { Transaction } from './types'
import { duplicateTransactionIds, isClosingSale } from './transaction-review'

export type DataIssueKey = 'duplicates' | 'missing-symbol' | 'missing-pl' | 'uncategorized'

// The only records worth interrupting for: each one can make a total wrong.
// Ordinary records are never flagged just because nobody has marked them reviewed.
export const isMissingSymbol = (row: Transaction) => row.type === 'Dividend' && !row.symbol
export const isMissingPl = (row: Transaction) => isClosingSale(row) && row.pl == null
// A record with no cash cannot change income, spending, or returns.
export const isUncategorized = (row: Transaction) => row.type === 'Other' && row.amount !== 0

const LABELS: Record<DataIssueKey, [one: string, many: string]> = {
  duplicates: ['possible duplicate', 'possible duplicates'],
  'missing-symbol': ['dividend missing a symbol', 'dividends missing a symbol'],
  'missing-pl': ['sale missing P/L', 'sales missing P/L'],
  uncategorized: ['uncategorized transaction', 'uncategorized transactions'],
}

export function dataIssues(transactions: Transaction[]) {
  const counts: Record<DataIssueKey, number> = {
    duplicates: duplicateTransactionIds(transactions).size,
    'missing-symbol': transactions.filter(isMissingSymbol).length,
    'missing-pl': transactions.filter(isMissingPl).length,
    uncategorized: transactions.filter(isUncategorized).length,
  }
  return (Object.keys(LABELS) as DataIssueKey[]).filter((key) => counts[key] > 0)
    .map((key) => ({ key, count: counts[key], label: LABELS[key][counts[key] === 1 ? 0 : 1], to: `/transactions?review=${key}` }))
}

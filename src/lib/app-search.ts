import type { Position, Transaction } from './types'

export const APP_SEARCH_LIMIT = 30
export const APP_SEARCH_PAGES = [
  ['Today', '/', 'dashboard overview'], ['Positions', '/positions', 'holdings stocks'],
  ['Transactions', '/transactions', 'activity records'], ['Dividends', '/dividends', 'income'],
  ['Cash Flow', '/cash-flow', 'spending funding'], ['Historical Value', '/history', 'balances'],
  ['Allocation', '/allocation', 'portfolio buckets'], ['Protection', '/protection', 'protective puts hedges roll'],
  ['FIRE Model', '/fire-model', 'retirement'], ['Reports', '/reports', 'exports'],
  ['Month Close', '/month-close', 'reconciliation'], ['Ledger', '/ledger', 'accounting'],
  ['Data Quality', '/data-quality', 'review errors'], ['Preferences', '/preferences', 'settings'],
  ['Schwab', '/connections', 'connections connect sync accounts import statements'],
] as const

export type AppSearchResult = { label: string; detail: string; to: string }
type SearchData = { positions: readonly Position[]; transactions: readonly Transaction[] }

/** Full-history search with bounded retained results; blank queries never scan records. */
export function searchApp(data: SearchData, scope: string, query: string, limit = APP_SEARCH_LIMIT): AppSearchResult[] {
  const cap = Number.isFinite(limit) ? Math.max(0, Math.min(APP_SEARCH_LIMIT, Math.floor(limit))) : APP_SEARCH_LIMIT
  if (!cap) return []
  const q = query.trim().toLowerCase()
  if (!q) return APP_SEARCH_PAGES.slice(0, cap).map(([label, to]) => ({ label, to, detail: 'Page' }))
  const tokens = q.split(/\s+/)
  const results: { item: AppSearchResult; rank: number }[] = []
  const rank = (label: string, text: string) => {
    const normalized = label.toLowerCase()
    const haystack = text.toLowerCase()
    if (!tokens.every((token) => haystack.includes(token))) return -1
    return normalized === q ? 0 : normalized.startsWith(q) ? 1 : 2
  }
  const retain = (score: number, item: () => AppSearchResult) => {
    if (score < 0) return
    const index = results.findIndex((result) => result.rank > score)
    if (index < 0 && results.length >= cap) return
    results.splice(index < 0 ? results.length : index, 0, { rank: score, item: item() })
    if (results.length > cap) results.pop()
  }
  for (const row of data.positions) {
    if (scope !== 'all' && row.accountId !== scope) continue
    retain(rank(row.symbol, `${row.symbol} ${row.name} ${row.underlying ?? ''}`), () => ({
      label: row.symbol, detail: `${row.name} · Holding`, to: `/positions?holding=${encodeURIComponent(row.id)}`,
    }))
  }
  for (const row of data.transactions) {
    if (scope !== 'all' && row.accountId !== scope) continue
    retain(rank(row.symbol ?? row.type, `${row.symbol ?? ''} ${row.type} ${row.date} ${row.description} ${row.securityName ?? ''} ${row.tags.join(' ')}`), () => ({
      label: row.symbol ?? row.type, detail: `${row.date} · ${row.description}`, to: `/transactions?transaction=${encodeURIComponent(row.id)}`,
    }))
  }
  for (const [label, to, keywords] of APP_SEARCH_PAGES) {
    const score = rank(label, `${label} ${keywords}`)
    retain(score < 0 ? -1 : score + 3, () => ({ label, to, detail: 'Page' }))
  }
  return results.map(({ item }) => item)
}

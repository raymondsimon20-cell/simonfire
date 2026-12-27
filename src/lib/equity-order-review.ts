import { marginCapacity, type MarginCapacity } from './margin'

export interface EquityBuyOrder {
  session: 'NORMAL'
  duration: 'DAY'
  orderType: 'LIMIT'
  price: string
  orderStrategyType: 'SINGLE'
  orderLegCollection: [{ instruction: 'BUY'; quantity: number; instrument: { symbol: string; assetType: 'EQUITY' } }]
}

export interface EquityReview {
  key: string
  accountId: string
  planKey: string
  requestId: string
  order: EquityBuyOrder
  state: 'edit' | 'previewing' | 'ready' | 'submitting' | 'accepted' | 'failed' | 'not_attempted'
  preview?: { data: unknown; checkedAt: number; fingerprint: string; executable: boolean; issues: string[] }
  attempted?: boolean
  orderId?: string
  status?: string
  error?: string
}

export interface EquityReviewContext {
  accountId: string
  planKey: string
  live: boolean
  wholeShares: boolean
  connected: boolean | null
  orderPlacementEnabled: boolean | null
  tradingUnlocked: boolean
  capacity: MarginCapacity | null
}

export function validEquityLimit(value: unknown): boolean {
  return (typeof value === 'string' || typeof value === 'number')
    && /^\d+(?:\.\d{1,2})?$/.test(String(value))
    && Number(value) >= .01 && Number(value) <= 1_000_000
}

export function createEquityReview(input: {
  key: string; accountId: string; planKey: string; requestId: string; symbol: string; quantity: number; price: number
}): EquityReview {
  return {
    key: input.key, accountId: input.accountId, planKey: input.planKey, requestId: input.requestId, state: 'edit',
    order: {
      session: 'NORMAL', duration: 'DAY', orderType: 'LIMIT', price: Number.isFinite(input.price) ? input.price.toFixed(2) : '',
      orderStrategyType: 'SINGLE',
      orderLegCollection: [{ instruction: 'BUY', quantity: input.quantity, instrument: { symbol: input.symbol.trim().toUpperCase(), assetType: 'EQUITY' } }],
    },
  }
}

export function editEquityLimit(review: EquityReview, price: string, requestId: string): EquityReview {
  if (review.attempted) return review
  return { ...review, order: { ...review.order, price }, requestId, state: 'edit', preview: undefined, error: undefined }
}

export const equitySpend = (review: EquityReview) => review.order.orderLegCollection[0].quantity * Number(review.order.price)
export const equityFingerprint = (review: EquityReview) => JSON.stringify([review.accountId, review.planKey, review.requestId, review.order])

export function equityReviewIssue(review: EquityReview, context: EquityReviewContext, totalSpend = equitySpend(review)): string | undefined {
  if (review.accountId !== context.accountId || review.planKey !== context.planKey) return 'The account or plan changed. Open a new review.'
  if (!context.live) return 'Load a live Schwab sync before requesting a preview.'
  if (!context.accountId) return 'Choose a Schwab account.'
  if (!context.wholeShares) return 'Choose whole shares before requesting a preview.'
  if (context.connected !== true) return 'Connect Schwab before requesting a preview.'
  if (!context.tradingUnlocked) return 'Unlock trading before requesting a preview or placing an order.'
  const leg = review.order.orderLegCollection[0]
  if (!/^[A-Z0-9][A-Z0-9./-]{0,14}$/.test(leg.instrument.symbol)) return 'The stock symbol is invalid.'
  if (!Number.isSafeInteger(leg.quantity) || leg.quantity < 1 || leg.quantity > 10_000) return 'Quantity must be 1–10,000 whole shares.'
  if (review.order.orderType !== 'LIMIT' || !validEquityLimit(review.order.price)) return 'Enter a limit price from $0.01 to $1,000,000 with at most two decimal places.'
  if (!Number.isFinite(totalSpend) || totalSpend <= 0) return 'The order total is invalid.'
  if (context.capacity && (!Number.isFinite(context.capacity.maxOrderSpend) || context.capacity.maxOrderSpend < 0)) return 'The account spending limit is unavailable. Refresh the account.'
  if (context.capacity && (context.capacity.alreadyOverLimit || totalSpend > context.capacity.maxOrderSpend + .000001)) return 'The order total exceeds the account spending limit, including the 50% minimum equity rule.'
}

export function equityConfirmationIssue(review: EquityReview, context: EquityReviewContext, now: number, totalSpend = equitySpend(review)): string | undefined {
  const issue = equityReviewIssue(review, context, totalSpend)
  if (issue) return issue
  if (context.orderPlacementEnabled !== true) return 'Order placement is disabled or could not be verified on the server.'
  if (review.attempted) return 'This order was already attempted. Check Schwab orders before creating another order.'
  const preview = review.preview
  if (!preview || preview.fingerprint !== equityFingerprint(review)) return 'Preview these exact order details with Schwab first.'
  if (!Number.isFinite(preview.checkedAt) || !Number.isFinite(now) || now < preview.checkedAt || now - preview.checkedAt >= 600_000) return 'The preview expired. Preview again before confirming.'
  if (!preview.executable) return preview.issues.join(' ') || 'Current broker balances could not be verified. Placement is unavailable.'
}

interface EquityResult {
  ok: boolean; preview?: unknown; error?: unknown; orderId?: string; status?: string
  preflight?: { executable: boolean; issues: string[] }
}
export interface EquityOrderDependencies {
  context: () => EquityReviewContext
  now: () => number
  isActive: () => boolean
  preview: (accountId: string, requestId: string, order: EquityBuyOrder) => Promise<EquityResult>
  place: (accountId: string, requestId: string, order: EquityBuyOrder) => Promise<EquityResult>
  onUpdate: (row: EquityReview) => void
}

export function equityOrderError(error: unknown): string {
  if (typeof error === 'string') return error.replaceAll('_', ' ')
  try { return error == null ? 'Order request failed' : JSON.stringify(error) } catch { return 'Order request failed' }
}

// Both the single-order and batch buttons use this gate. Every request uses its
// own captured account/order/request ID; context is checked again between calls.
export async function runEquityOrders(input: EquityReview[], phase: 'preview' | 'place', deps: EquityOrderDependencies): Promise<EquityReview[]> {
  const rows = structuredClone(input)
  const totalSpend = rows.reduce((sum, row) => sum + equitySpend(row), 0)
  const issueFor = (row: EquityReview) => phase === 'place'
    ? equityConfirmationIssue(row, deps.context(), deps.now(), totalSpend)
    : equityReviewIssue(row, deps.context(), totalSpend) || (row.attempted ? 'This order was already attempted. Check Schwab orders.' : undefined)
  const initialIssue = !deps.isActive() ? 'The review changed. No requests were sent.' : rows.map(issueFor).find(Boolean)
  if (initialIssue) {
    for (const row of rows) { row.state = 'not_attempted'; row.error = initialIssue; deps.onUpdate({ ...row }) }
    return rows
  }
  let stopped = false
  for (const row of rows) {
    const issue = stopped ? 'Stopped after the previous order. No request was sent.'
      : !deps.isActive() ? 'The review changed. No further requests were sent.'
        : issueFor(row)
    if (issue) {
      row.state = 'not_attempted'; row.error = issue; stopped = true; deps.onUpdate({ ...row }); continue
    }
    row.state = phase === 'preview' ? 'previewing' : 'submitting'
    row.error = undefined
    if (phase === 'preview') row.preview = undefined
    else row.attempted = true
    deps.onUpdate({ ...row })
    const requestedAt = deps.now()
    try {
      const result = await deps[phase](row.accountId, row.requestId, row.order)
      if (phase === 'place') {
        if (!result.ok || !result.orderId) throw new Error(equityOrderError(result.error) + '. Check Schwab orders before creating another order.')
        row.state = 'accepted'; row.orderId = result.orderId; row.status = result.status ?? 'ACCEPTED'
      } else {
        if (!deps.isActive() || equityReviewIssue(row, deps.context(), totalSpend)) throw new Error('The account or plan changed. Preview again.')
        if (!result.ok) throw new Error(equityOrderError(result.error))
        const executable = result.preflight?.executable === true
        const issues = result.preflight?.issues ?? ['The server did not verify current balances. Update the Schwab order function before placing orders.']
        row.preview = { data: result.preview ?? {}, checkedAt: requestedAt, fingerprint: equityFingerprint(row), executable, issues }
        row.state = executable ? 'ready' : 'failed'
        if (!executable) { row.error = issues.join(' '); stopped = true }
      }
    } catch (error) {
      row.state = 'failed'; row.error = error instanceof Error ? error.message : equityOrderError(error); stopped = true
    }
    deps.onUpdate({ ...row })
  }
  return rows
}

// Normalize only actual, finite broker balances, using the same debt sign and
// cash-first calculation as sync + marginCapacity. Missing fields stay unknown.
export function schwabEquityCapacity(raw: unknown): { capacity: MarginCapacity | null; issues: string[] } {
  const account = raw as { type?: unknown; currentBalances?: Record<string, unknown> } | null
  const balances = account?.currentBalances
  const issues: string[] = []
  const read = (field: string, value: unknown): number | undefined => {
    if (typeof value !== 'number' || !Number.isFinite(value)) { issues.push(`Current broker ${field} is unavailable.`); return undefined }
    return value
  }
  if (account?.type !== 'MARGIN' && account?.type !== 'CASH') return { capacity: null, issues: ['The broker account type is unavailable or unsupported.'] }
  const cash = read('cash balance', balances?.cashBalance)
  const buyingPower = read('buying power', balances?.buyingPower ?? balances?.buyingPowerNonMarginableTrade)
  if (buyingPower != null && buyingPower < 0) issues.push('Current broker buying power is negative.')
  const isMargin = account.type === 'MARGIN'
  const debt = isMargin ? read('margin debit', balances?.marginBalance) : 0
  const equity = isMargin ? read('equity', balances?.liquidationValue ?? balances?.equity) : undefined
  if (equity != null && equity < 0) issues.push('Current broker equity is negative.')
  const sma = isMargin && balances?.sma != null ? read('SMA', balances.sma) : undefined
  if (sma != null && sma < 0) issues.push('Current broker SMA is negative.')
  if (issues.length) return { capacity: null, issues }
  const capacity = marginCapacity({
    id: 'selected', broker: 'Schwab', name: '', fullName: '', mask: '', type: isMargin ? 'Margin' : 'Individual',
    isMargin, cash: cash!, marginBalance: Math.abs(debt!), equity, buyingPower, sma,
  }, 0)
  return { capacity, issues }
}

// Preview and place one reviewed equity or option order. Live placement is disabled unless
// SCHWAB_ORDER_PLACEMENT_ENABLED=true is set in the Netlify environment.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { accessToken, accountHash, API_BASE, MARKET_BASE, fetchDailyCloses, env, json } from './lib/schwab'

import { validateSurvivalPolicy, type SurvivalPolicy } from '../../src/lib/survival-policy'
import { optionPreflight } from './lib/option-preflight'
import { schwabEquityCapacity, validEquityLimit, validEquityQuantity } from '../../src/lib/equity-order-review'
import { requireTradingSession } from './lib/trading-auth'

type OrderRequest = {
  action?: 'preview' | 'place' | 'status'
  accountId?: string
  requestId?: string
  orderId?: string
  order?: unknown
  confirm?: boolean
  survivalPolicy?: unknown
  marketBudget?: unknown
}

const requestIdPattern = /^[a-f0-9-]{20,64}$/i
const symbolPattern = /^[A-Z0-9][A-Z0-9./-]{0,14}$/
const optionSymbolPattern = /^[A-Z]{1,6}\d{6}[CP]\d{8}$/

function sameOrigin(req: Request, appUrl: string) {
  const origin = req.headers.get('origin')
  const allowed = appUrl || new URL(req.url).origin
  return !!origin && origin === allowed.replace(/\/$/, '') && req.headers.get('x-simonfire-order-request') === '1'
}

function validateOrder(value: any) {
  if (!value || typeof value !== 'object') throw new Error('INVALID_ORDER')
  if (value.session !== 'NORMAL' || value.duration !== 'DAY' || value.orderStrategyType !== 'SINGLE')
    throw new Error('UNSUPPORTED_ORDER')
  if (value.orderType !== 'MARKET' && value.orderType !== 'LIMIT') throw new Error('UNSUPPORTED_ORDER')
  if (!Array.isArray(value.orderLegCollection) || value.orderLegCollection.length !== 1)
    throw new Error('INVALID_ORDER')

  const leg = value.orderLegCollection[0]
  const symbol = String(leg?.instrument?.symbol ?? '').trim().toUpperCase()
  const quantity = leg?.quantity
  const assetType = String(leg?.instrument?.assetType ?? '').toUpperCase()
  const optionKey = symbol.replace(/\s+/g, '')
  const isEquity = assetType === 'EQUITY' && leg?.instruction === 'BUY' && symbolPattern.test(symbol)
  const optionInstruction = leg?.instruction === 'BUY_TO_OPEN' || leg?.instruction === 'SELL_TO_CLOSE'
  const isOption = assetType === 'OPTION' && optionInstruction && optionSymbolPattern.test(optionKey)
  if (!isEquity && !isOption) throw new Error('INVALID_ORDER_LEG')
  if (isOption && value.orderType !== 'LIMIT') throw new Error('OPTION_LIMIT_ORDERS_ONLY')
  if (isOption ? !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100 : !validEquityQuantity(quantity))
    throw new Error('INVALID_QUANTITY')
  if (isEquity && value.orderType === 'LIMIT' && quantity < 1) throw new Error('FRACTION_BELOW_ONE_REQUIRES_MARKET')

  const normalized: any = {
    session: 'NORMAL',
    duration: 'DAY',
    orderType: value.orderType,
    orderStrategyType: 'SINGLE',
    orderLegCollection: [{
      instruction: isOption ? leg.instruction : 'BUY',
      quantity,
      instrument: { symbol, assetType },
    }],
  }
  if (value.orderType === 'LIMIT') {
    const price = Number(value.price)
    if (!Number.isFinite(price) || price <= 0 || price > 1_000_000) throw new Error('INVALID_PRICE')
    if (isEquity && !validEquityLimit(value.price)) throw new Error('INVALID_PRICE')
    normalized.price = price.toFixed(2)
  }
  return normalized
}

function fingerprint(accountId: string, order: unknown, survivalPolicy?: SurvivalPolicy, marketBudget?: number) {
  return createHash('sha256').update(JSON.stringify({ accountId, order, survivalPolicy, marketBudget })).digest('hex')
}

async function schwabError(res: Response) {
  const text = await res.text()
  try {
    const parsed = JSON.parse(text)
    return parsed?.message || parsed?.error || parsed?.errors || parsed
  } catch {
    return text || `Schwab returned HTTP ${res.status}`
  }
}

export interface OrderDependencies {
  appUrl: string
  placementEnabled: boolean
  // Omitted authorization fails closed. Fixtures must explicitly authorize.
  authorize?: (req: Request) => Promise<boolean>
  accessToken: typeof accessToken
  accountHash: typeof accountHash
  store: () => Pick<ReturnType<typeof getStore>, 'get' | 'setJSON'>
  fetch: typeof fetch
  now: () => number
  fetchDailyCloses?: typeof fetchDailyCloses
}

class MarketEvidenceError extends Error {}
const canonicalEquitySymbol = (symbol: string) => symbol.trim().toUpperCase().replace(/^BRK[./-]([AB])$/, 'BRK.$1')

async function equityPreflight(deps: OrderDependencies, hash: string, token: string, order: any, marketBudget?: number) {
  const issues: string[] = []
  let maxOrderSpend: number | null = null
  const startedAt = deps.now()
  const leg = order.orderLegCollection[0]
  const market = order.orderType === 'MARKET'
  const spend = !market ? Number(order.price) * leg.quantity : marketBudget ?? null
  let estimatedSpend: number | null = null
  let quoteTime: number | null = null
  let regularSessionEnd: number | null = null
  let marketOpensAt: number | null = null
  let marketClosedIssue: string | undefined
  let quoteVerified = false
  const quoteSymbol = canonicalEquitySymbol(leg.instrument.symbol).replace(/^BRK\.([AB])$/, 'BRK/$1')
  if (!market && !Number.isInteger(leg.quantity) && spend != null && spend < 1) issues.push('Fractional purchases require at least $1. Adjust the plan and preview again.')
  if (market) {
    if (Number.isInteger(leg.quantity) || !validEquityLimit(marketBudget)) issues.push('Use a limit order for whole shares. Fractional market buys require a reviewed spending reserve.')
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(startedAt)
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    const [quoteResponse, hoursResponse] = await Promise.allSettled([
      deps.fetch(`${MARKET_BASE}/quotes?${new URLSearchParams({ symbols: quoteSymbol, fields: 'quote' })}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(12_000) }),
      deps.fetch(`${MARKET_BASE}/markets/equity?${new URLSearchParams({ date })}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(12_000) }),
    ])
    try {
      if (quoteResponse.status !== 'fulfilled') throw new Error('quote request failed')
      if (!quoteResponse.value.ok) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab could not load the live quote (HTTP ${quoteResponse.value.status}). Preview again.`)
      const quotes = await quoteResponse.value.json()
      const entry = quotes?.[quoteSymbol] ?? quotes?.[leg.instrument.symbol]
      if (!entry) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab returned no quote for ${quoteSymbol}. Refresh and preview again.`)
      if (entry.symbol != null && canonicalEquitySymbol(String(entry.symbol)) !== canonicalEquitySymbol(leg.instrument.symbol)) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab returned a quote for a different security. Preview again.`)
      if (entry.assetMainType != null && entry.assetMainType !== 'EQUITY') throw new MarketEvidenceError(`${leg.instrument.symbol}: The returned quote is not an equity quote. Preview again.`)
      const quote = entry?.quote
      quoteTime = typeof quote?.quoteTime === 'number' && Number.isFinite(quote.quoteTime) && quote.quoteTime > 0 ? quote.quoteTime : null
      if (entry.realtime !== true) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab's quote is delayed or not verified real-time. Refresh the quote before placing a market order.`)
      if (quoteTime == null) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab's quote has no usable timestamp. Preview again.`)
      if (deps.now() < quoteTime) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab's quote timestamp is in the future. Preview again.`)
      if (deps.now() - quoteTime > 60_000) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab's quote is ${Math.floor((deps.now() - quoteTime) / 1000)} seconds old (60-second limit). Preview again.`)
      if (typeof quote?.askPrice !== 'number' || !Number.isFinite(quote.askPrice) || quote.askPrice <= 0 || typeof quote?.bidPrice !== 'number' || !Number.isFinite(quote.bidPrice) || quote.bidPrice <= 0 || quote.askPrice < quote.bidPrice) throw new MarketEvidenceError(`${leg.instrument.symbol}: Schwab returned a missing or invalid bid/ask. Preview again.`)
      quoteVerified = true
      estimatedSpend = quote.askPrice * leg.quantity
      if (estimatedSpend < 1) issues.push('Schwab fractional purchases require at least $1 at the current ask. Adjust the plan and preview again.')
      // The reviewed reserve already includes 5%. Let price movement consume
      // that buffer instead of requiring a second buffer at the current ask.
      if (spend != null && estimatedSpend > spend + .000001) issues.push(`The live ask estimate of $${estimatedSpend.toFixed(2)} exceeds your reviewed $${spend.toFixed(2)} market reserve. Sync and review an updated plan.`)
    } catch (error) { issues.push(error instanceof MarketEvidenceError ? error.message : `${leg.instrument.symbol}: Schwab's live quote could not be loaded. Preview again.`) }
    try {
      if (hoursResponse.status !== 'fulfilled') throw new Error('hours request failed')
      if (!hoursResponse.value.ok) throw new MarketEvidenceError(`Schwab regular-session hours could not be loaded (HTTP ${hoursResponse.value.status}). Preview again.`)
      const hours = (await hoursResponse.value.json()).equity
      const entries = hours && typeof hours === 'object' ? Object.values(hours).filter((value: any) => value?.date === date && typeof value.isOpen === 'boolean') as any[] : []
      if (!entries.length) throw new Error('market hours unavailable')
      const sessions = entries.filter(value => value.isOpen).flatMap(value => Array.isArray(value.sessionHours?.regularMarket) ? value.sessionHours.regularMarket : [])
        .map((session: any) => ({ start: Date.parse(session.start), end: Date.parse(session.end) }))
        .filter(session => Number.isFinite(session.start) && Number.isFinite(session.end) && session.start < session.end)
      if (entries.some(value => value.isOpen) && !sessions.length) throw new Error('regular sessions unavailable')
      const regularOpen = sessions.find(session => deps.now() >= session.start && deps.now() < session.end)
      regularSessionEnd = regularOpen?.end ?? null
      marketOpensAt = sessions.filter(session => session.start > deps.now()).sort((a, b) => a.start - b.start)[0]?.start ?? null
      if (!regularOpen) {
        const opening = marketOpensAt == null ? null : new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(marketOpensAt)
        marketClosedIssue = opening ? `The regular market session opens ${opening}. Request a fresh preview then.` : 'The regular market session is closed. Request a fresh preview during the next regular session.'
        issues.push(marketClosedIssue)
      }
    } catch (error) { issues.push(error instanceof MarketEvidenceError ? error.message : 'Schwab regular-session hours could not be verified. Preview again.') }
  }
  try {
    const response = await deps.fetch(`${API_BASE}/accounts/${encodeURIComponent(hash)}?fields=positions`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, cache: 'no-store',
    })
    if (!response.ok) throw new Error('balances unavailable')
    const result = schwabEquityCapacity((await response.json()).securitiesAccount)
    issues.push(...result.issues)
    if (result.capacity) {
      maxOrderSpend = result.capacity.maxOrderSpend
      if (result.capacity.alreadyOverLimit || (spend != null && spend > maxOrderSpend + .000001)) issues.push('Order exceeds current broker buying power, cash, SMA, or the 50% minimum equity spending limit.')
    }
  } catch { issues.push('Fresh balances for the selected Schwab account are unavailable. No order can be placed.') }
  if (market && quoteVerified && (deps.now() < startedAt || deps.now() - startedAt > 60_000 || quoteTime == null || deps.now() - quoteTime > 60_000)) issues.push(`${leg.instrument.symbol}: The quote became stale during account checks. Preview again.`)
  if (market && regularSessionEnd != null && deps.now() >= regularSessionEnd) issues.push('The regular market session ended. Preview again when the market is open.')
  const quoteAgeSeconds = quoteTime != null && deps.now() >= quoteTime ? Math.floor((deps.now() - quoteTime) / 1000) : null
  return { executable: issues.length === 0 && maxOrderSpend != null && spend != null, waitingForMarket: marketClosedIssue != null && issues.length === 1, marketOpensAt, checkedAt: deps.now(), spend, maxOrderSpend, estimatedSpend, quoteTime, quoteAgeSeconds, quoteSymbol: market ? quoteSymbol : null, issues }
}

// A successful HTTP response can still contain a refusal. A matching accepted
// projection can also verify a preview; an empty reply cannot.
function matchingAcceptedProjection(preview: any, order: any): boolean {
  const projected = preview?.orderStrategy
  const legs = projected?.orderLegs ?? projected?.orderLegCollection
  if (projected?.status !== 'ACCEPTED' || !Array.isArray(legs) || legs.length !== 1) return false
  const leg = legs[0], expected = order.orderLegCollection[0]
  const numericMatch = (actual: unknown, wanted: number) => (typeof actual === 'number' || (typeof actual === 'string' && /^\d+(?:\.\d+)?$/.test(actual))) && Number.isFinite(Number(actual)) && Math.abs(Number(actual) - wanted) < .00000001
  const symbol = String(leg?.finalSymbol ?? leg?.instrument?.symbol ?? '').trim().toUpperCase().replaceAll('/', '.')
  return projected.orderType === order.orderType && projected.session === order.session && projected.duration === order.duration
    && (projected.orderStrategyType == null || projected.orderStrategyType === 'SINGLE')
    && leg?.instruction === expected.instruction && (leg?.assetType ?? leg?.instrument?.assetType) === expected.instrument.assetType
    && symbol === expected.instrument.symbol.replaceAll('/', '.') && numericMatch(leg?.quantity, expected.quantity)
    && (projected.quantity == null || numericMatch(projected.quantity, expected.quantity))
    && (order.orderType !== 'LIMIT' || numericMatch(projected.price, Number(order.price)))
}

function brokerPreviewIssues(preview: any, fractional: boolean, order: any): string[] {
  const validation = preview?.orderValidationResult
  // The validation object and its lists are optional in Schwab's response model.
  // An existing validation with no rejects is valid. When validation itself is
  // omitted, require an explicitly accepted projection matching the order.
  const hasValidation = validation != null && typeof validation === 'object' && !Array.isArray(validation)
  if (validation?.rejects != null && !Array.isArray(validation.rejects)) return ['Schwab returned an unrecognized order rejection. Review the preview details.']
  const rejects = validation?.rejects ?? []
  if (rejects.length) return rejects.slice(0, 50).map((reject: any) => `Schwab: ${typeof reject === 'string' ? reject : String(reject?.message ?? reject?.description ?? reject?.activityMessage ?? JSON.stringify(reject))}`)
  if (preview?.error || preview?.errors?.length || preview?.status === 'REJECTED' || preview?.orderStrategy?.status === 'REJECTED') return ['Schwab rejected the preview. Review the broker details before changing the order.']
  if (validation != null && !hasValidation) return ['Schwab returned an unrecognized validation result. Expand Broker preview details.']
  if (fractional && !hasValidation && !matchingAcceptedProjection(preview, order)) return ['Schwab returned no readable fractional-order validation. Expand Broker preview details to see the response. No order was submitted.']
  return []
}

export function createSchwabOrderHandler(deps: OrderDependencies) {
  return async (req: Request) => {
    if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
    if (!sameOrigin(req, deps.appUrl)) return json({ ok: false, error: 'forbidden' }, 403)

    try {
      if (!await deps.authorize?.(req)) return json({ ok: false, error: 'trading_session_required' }, 401)
      const body = (await req.json()) as OrderRequest
      const action = body.action
      if (!body.accountId) return json({ ok: false, error: 'account_required' }, 400)
      if (action === 'place') {
        if (!deps.placementEnabled) return json({ ok: false, error: 'placement_disabled' }, 503)
        if (body.confirm !== true) return json({ ok: false, error: 'confirmation_required' }, 400)
      }

      let validatedOrder: any
      let validatedPolicy: SurvivalPolicy | undefined
      let marketBudget: number | undefined
      if (action === 'preview' || action === 'place') {
        validatedOrder = validateOrder(body.order)
        if (validatedOrder.orderLegCollection[0].instrument.assetType === 'OPTION') validatedPolicy = validateSurvivalPolicy(body.survivalPolicy)
        else if (validatedOrder.orderType === 'MARKET' && !Number.isInteger(validatedOrder.orderLegCollection[0].quantity)) {
          if (!validEquityLimit(body.marketBudget) || typeof body.marketBudget !== 'number') return json({ ok: false, error: 'invalid_market_budget' }, 400)
          marketBudget = body.marketBudget
        }
      }
      const token = await deps.accessToken()
      const hash = await deps.accountHash(body.accountId, token)

      if (action === 'status') {
        if (!/^\d+$/.test(String(body.orderId ?? ''))) return json({ ok: false, error: 'invalid_order_id' }, 400)
        const res = await deps.fetch(`${API_BASE}/accounts/${encodeURIComponent(hash)}/orders/${body.orderId}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        })
        if (!res.ok) return json({ ok: false, error: await schwabError(res) }, res.status)
        const order: any = await res.json()
        return json({ ok: true, orderId: String(body.orderId), status: order.status ?? 'UNKNOWN', quantity: typeof order.quantity === 'number' ? order.quantity : null, filledQuantity: typeof order.filledQuantity === 'number' ? order.filledQuantity : null, remainingQuantity: typeof order.remainingQuantity === 'number' ? order.remainingQuantity : null })
      }

      if (action !== 'preview' && action !== 'place') return json({ ok: false, error: 'invalid_action' }, 400)
      if (!requestIdPattern.test(String(body.requestId ?? ''))) return json({ ok: false, error: 'invalid_request_id' }, 400)
      const order = validatedOrder
      const isOption = order.orderLegCollection[0].instrument.assetType === 'OPTION'
      const survivalPolicy = validatedPolicy
      const digest = fingerprint(body.accountId, order, survivalPolicy, marketBudget)
      const orderStore = deps.store()

      if (action === 'preview') {
        const preflight = isOption ? await optionPreflight(deps, hash, token, order, survivalPolicy!) : await equityPreflight(deps, hash, token, order, marketBudget)
        const res = await deps.fetch(`${API_BASE}/accounts/${encodeURIComponent(hash)}/previewOrder`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(order),
        })
        if (!res.ok) return json({ ok: false, error: await schwabError(res) }, res.status)
        const text = await res.text()
        const preview = text ? (() => { try { return JSON.parse(text) } catch { return { message: text } } })() : {}
        const brokerIssues = brokerPreviewIssues(preview, !isOption && !Number.isInteger(order.orderLegCollection[0].quantity), order)
        preflight.issues.push(...brokerIssues)
        if ('waitingForMarket' in preflight && brokerIssues.length) preflight.waitingForMarket = false
        preflight.executable = preflight.executable && preflight.issues.length === 0
        await orderStore.setJSON(`previews/${body.requestId}`, { digest, previewedAt: deps.now(), optionExecutable: isOption && preflight.executable === true, equityExecutable: !isOption && preflight.executable === true })
        return json({ ok: true, preview, preflight })
      }

      const preview: any = await orderStore.get(`previews/${body.requestId}`, { type: 'json' })
      const previewLife = !isOption && order.orderType === 'MARKET' ? 60_000 : 10 * 60_000
      if (!preview || preview.digest !== digest || !Number.isFinite(preview.previewedAt) || deps.now() < preview.previewedAt || deps.now() - preview.previewedAt >= previewLife)
        return json({ ok: false, error: 'preview_required' }, 409)

      let placementPreflight: Awaited<ReturnType<typeof optionPreflight>> | Awaited<ReturnType<typeof equityPreflight>> | undefined
      if (isOption) {
        const preflight = await optionPreflight(deps, hash, token, order, survivalPolicy!)
        if (!preflight.executable) return json({ ok: false, error: 'option_preflight_unverified', preflight }, 409)
        if (preview.optionExecutable !== true) return json({ ok: false, error: 'preview_required', preflight }, 409)
        placementPreflight = preflight
      } else {
        const preflight = await equityPreflight(deps, hash, token, order, marketBudget)
        if (!preflight.executable) return json({ ok: false, error: 'equity_preflight_unverified', preflight }, 409)
        if (preview.equityExecutable !== true) return json({ ok: false, error: 'preview_required', preflight }, 409)
        placementPreflight = preflight
      }

      const claim = await orderStore.setJSON(
        `placements/${body.requestId}`,
        { digest, state: 'submitting', createdAt: deps.now(), preflight: placementPreflight },
        { onlyIfNew: true },
      )
      if (!claim.modified) return json({ ok: false, error: 'duplicate_request' }, 409)

      const res = await deps.fetch(`${API_BASE}/accounts/${encodeURIComponent(hash)}/orders`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(order),
      })
      if (!res.ok) {
        const error = await schwabError(res)
        await orderStore.setJSON(`placements/${body.requestId}`, { digest, state: 'rejected', error, createdAt: deps.now() })
        return json({ ok: false, error }, res.status)
      }

      const location = res.headers.get('location') ?? ''
      const orderId = location.split('/').filter(Boolean).pop()
      if (!orderId) {
        await orderStore.setJSON(`placements/${body.requestId}`, { digest, state: 'accepted_unknown_id', createdAt: deps.now() })
        return json({ ok: false, error: 'accepted_but_order_id_missing' }, 502)
      }
      await orderStore.setJSON(`placements/${body.requestId}`, { digest, state: 'accepted', orderId, createdAt: deps.now(), preflight: placementPreflight })
      return json({ ok: true, orderId, status: 'ACCEPTED', preflight: placementPreflight }, 201)
    } catch (e: any) {
      const message = String(e?.message ?? e)
      const known = ['SURVIVAL_POLICY_REQUIRED', 'INVALID_SURVIVAL_POLICY', 'INVALID_ACCOUNT', 'ACCOUNT_NOT_FOUND', 'AMBIGUOUS_ACCOUNT', 'INVALID_ORDER', 'UNSUPPORTED_ORDER', 'INVALID_ORDER_LEG', 'OPTION_LIMIT_ORDERS_ONLY', 'BUY_ORDERS_ONLY', 'INVALID_SYMBOL', 'INVALID_QUANTITY', 'INVALID_PRICE', 'FRACTION_BELOW_ONE_REQUIRES_MARKET']
      if (known.includes(message)) return json({ ok: false, error: message.toLowerCase() }, 400)
      if (message.includes('NOT_CONNECTED')) return json({ ok: false, error: 'not_connected' }, 401)
      if (message.includes('REFRESH_EXPIRED')) return json({ ok: false, error: 'refresh_expired' }, 401)
      return json({ ok: false, error: 'order_request_failed' }, 500)
    }
  }
}

export default (req: Request) => createSchwabOrderHandler({
  appUrl: env().appUrl,
  placementEnabled: process.env.SCHWAB_ORDER_PLACEMENT_ENABLED === 'true',
  authorize: requireTradingSession,
  accessToken,
  accountHash,
  store: () => getStore('schwab-orders'),
  fetch,
  now: Date.now,
  fetchDailyCloses,
})(req)

// Preview and place one reviewed equity or option order. Live placement is disabled unless
// SCHWAB_ORDER_PLACEMENT_ENABLED=true is set in the Netlify environment.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { accessToken, accountHash, API_BASE, fetchDailyCloses, env, json } from './lib/schwab'

import { validateSurvivalPolicy, type SurvivalPolicy } from '../../src/lib/survival-policy'
import { optionPreflight } from './lib/option-preflight'
import { schwabEquityCapacity, validEquityLimit } from '../../src/lib/equity-order-review'
import { requireTradingSession } from './lib/trading-auth'

type OrderRequest = {
  action?: 'preview' | 'place' | 'status'
  accountId?: string
  requestId?: string
  orderId?: string
  order?: unknown
  confirm?: boolean
  survivalPolicy?: unknown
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
  const quantity = Number(leg?.quantity)
  const assetType = String(leg?.instrument?.assetType ?? '').toUpperCase()
  const optionKey = symbol.replace(/\s+/g, '')
  const isEquity = assetType === 'EQUITY' && leg?.instruction === 'BUY' && symbolPattern.test(symbol)
  const optionInstruction = leg?.instruction === 'BUY_TO_OPEN' || leg?.instruction === 'SELL_TO_CLOSE'
  const isOption = assetType === 'OPTION' && optionInstruction && optionSymbolPattern.test(optionKey)
  if (!isEquity && !isOption) throw new Error('INVALID_ORDER_LEG')
  if (isOption && value.orderType !== 'LIMIT') throw new Error('OPTION_LIMIT_ORDERS_ONLY')
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > (isOption ? 100 : 10_000))
    throw new Error('INVALID_QUANTITY')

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

function fingerprint(accountId: string, order: unknown, survivalPolicy?: SurvivalPolicy) {
  return createHash('sha256').update(JSON.stringify({ accountId, order, survivalPolicy })).digest('hex')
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

async function equityPreflight(deps: OrderDependencies, hash: string, token: string, order: any) {
  const issues: string[] = []
  let maxOrderSpend: number | null = null
  const spend = order.orderType === 'LIMIT' ? Number(order.price) * order.orderLegCollection[0].quantity : null
  if (spend == null) issues.push('Use a limit order so the maximum purchase amount can be checked.')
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
  return { executable: issues.length === 0 && maxOrderSpend != null && spend != null, checkedAt: deps.now(), spend, maxOrderSpend, issues }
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
      if (action === 'preview' || action === 'place') {
        validatedOrder = validateOrder(body.order)
        if (validatedOrder.orderLegCollection[0].instrument.assetType === 'OPTION') validatedPolicy = validateSurvivalPolicy(body.survivalPolicy)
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
      const digest = fingerprint(body.accountId, order, survivalPolicy)
      const orderStore = deps.store()

      if (action === 'preview') {
        const preflight = isOption ? await optionPreflight(deps, hash, token, order, survivalPolicy!) : await equityPreflight(deps, hash, token, order)
        const res = await deps.fetch(`${API_BASE}/accounts/${encodeURIComponent(hash)}/previewOrder`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(order),
        })
        if (!res.ok) return json({ ok: false, error: await schwabError(res) }, res.status)
        const text = await res.text()
        const preview = text ? (() => { try { return JSON.parse(text) } catch { return { message: text } } })() : {}
        await orderStore.setJSON(`previews/${body.requestId}`, { digest, previewedAt: deps.now(), optionExecutable: isOption && preflight.executable === true, equityExecutable: !isOption && preflight.executable === true })
        return json({ ok: true, preview, preflight })
      }

      const preview: any = await orderStore.get(`previews/${body.requestId}`, { type: 'json' })
      if (!preview || preview.digest !== digest || !Number.isFinite(preview.previewedAt) || deps.now() < preview.previewedAt || deps.now() - preview.previewedAt >= 10 * 60_000)
        return json({ ok: false, error: 'preview_required' }, 409)

      let placementPreflight: Awaited<ReturnType<typeof optionPreflight>> | Awaited<ReturnType<typeof equityPreflight>> | undefined
      if (isOption) {
        const preflight = await optionPreflight(deps, hash, token, order, survivalPolicy!)
        if (!preflight.executable) return json({ ok: false, error: 'option_preflight_unverified', preflight }, 409)
        if (preview.optionExecutable !== true) return json({ ok: false, error: 'preview_required', preflight }, 409)
        placementPreflight = preflight
      } else {
        const preflight = await equityPreflight(deps, hash, token, order)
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
      const known = ['SURVIVAL_POLICY_REQUIRED', 'INVALID_SURVIVAL_POLICY', 'INVALID_ACCOUNT', 'ACCOUNT_NOT_FOUND', 'AMBIGUOUS_ACCOUNT', 'INVALID_ORDER', 'UNSUPPORTED_ORDER', 'INVALID_ORDER_LEG', 'OPTION_LIMIT_ORDERS_ONLY', 'BUY_ORDERS_ONLY', 'INVALID_SYMBOL', 'INVALID_QUANTITY', 'INVALID_PRICE']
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

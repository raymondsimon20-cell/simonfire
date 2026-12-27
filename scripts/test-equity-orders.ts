// Synthetic broker/store fixtures only. No credentials or live network calls.
import { strict as assert } from 'node:assert'
import { createSchwabOrderHandler, type OrderDependencies } from '../netlify/functions/schwab-order'
import { createSchwabStatusHandler } from '../netlify/functions/schwab-status'
import { createEquityReview, editEquityLimit, equityConfirmationIssue, equityReviewIssue, runEquityOrders, schwabEquityCapacity, type EquityOrderDependencies, type EquityReview, type EquityReviewContext } from '../src/lib/equity-order-review'
import { loadSchwabTradingStatus, schwabTradingLabel } from '../src/lib/schwab-trading'

const order = (price = '10.00', quantity = 2) => ({
  session: 'NORMAL', duration: 'DAY', orderStrategyType: 'SINGLE', orderType: 'LIMIT', price,
  orderLegCollection: [{ instruction: 'BUY', quantity, instrument: { symbol: 'SYNTH', assetType: 'EQUITY' } }],
})

function fixture(enabled = true) {
  const records = new Map<string, unknown>()
  let now = 1_800_000_000_000
  let submissions = 0
  let previews = 0
  let balances: Record<string, unknown> = { cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1000 }
  let type: unknown = 'MARGIN'
  let available = true
  let authorized = true
  let tokenCalls = 0
  const deps: OrderDependencies = {
    appUrl: 'https://example.test', placementEnabled: enabled,
    authorize: async () => authorized,
    accessToken: async () => { tokenCalls++; return 'fixture-token' }, accountHash: async (id) => `hash-${id}`,
    now: () => now,
    store: () => ({
      get: async (key: string) => records.get(key) ?? null,
      setJSON: async (key: string, value: unknown, options?: { onlyIfNew?: boolean }) => {
        if (options?.onlyIfNew && records.has(key)) return { modified: false }
        records.set(key, value)
        return { modified: true }
      },
    }) as ReturnType<OrderDependencies['store']>,
    fetch: async (url, init) => {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-token')
      const path = String(url)
      if (/\/accounts\/hash-[^/?]+(?:\?fields=positions)?$/.test(path)) {
        if (!available) return new Response(null, { status: 503 })
        return Response.json({ securitiesAccount: { type, currentBalances: balances } })
      }
      if (path.endsWith('/previewOrder')) { previews++; return Response.json({ estimatedCommission: 0 }) }
      assert.ok(path.endsWith('/orders'))
      assert.equal(init?.method, 'POST')
      submissions++
      return new Response(null, { status: 201, headers: { location: 'https://example.test/orders/123' } })
    },
  }
  const handler = createSchwabOrderHandler(deps)
  const call = async (action: string, changes: Record<string, unknown> = {}) => {
    const response = await handler(new Request('https://example.test/.netlify/functions/schwab-order', {
      method: 'POST', headers: { origin: 'https://example.test', 'x-simonfire-order-request': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ action, accountId: 'selected', requestId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', order: order(), confirm: true, ...changes }),
    }))
    return { status: response.status, body: await response.json() }
  }
  return { call, records, deps, get tokenCalls() { return tokenCalls }, get submissions() { return submissions }, get previews() { return previews },
    setBalances: (value: Record<string, unknown>) => { balances = value }, setType: (value: unknown) => { type = value },
    unavailable: () => { available = false }, advance: (ms: number) => { now += ms },
    lock: () => { authorized = false },
  }
}

async function main() {
  for (const action of ['preview', 'place', 'status']) {
    const locked = fixture(); locked.lock()
    assert.equal((await locked.call(action)).body.error, 'trading_session_required')
    assert.equal(locked.tokenCalls, 0, 'Locked requests must not access broker tokens')
    assert.equal(locked.previews, 0); assert.equal(locked.submissions, 0)
    const missing = createSchwabOrderHandler({ ...locked.deps, authorize: undefined })
    const response = await missing(new Request('https://example.test/.netlify/functions/schwab-order', {
      method: 'POST', headers: { origin: 'https://example.test', 'x-simonfire-order-request': '1' }, body: JSON.stringify({ action, accountId: 'selected' }),
    }))
    assert.equal(response.status, 401, 'Missing injected authorization must fail closed')
    assert.equal(locked.tokenCalls, 0)
  }
  const floor = fixture()
  await floor.call('preview', { order: order('151.00', 2) })
  const rejected = await floor.call('place', { order: order('151.00', 2) })
  assert.equal(rejected.body.error, 'equity_preflight_unverified', 'Spending $302 must fail the $300 cash + 50% equity capacity')
  assert.equal(floor.submissions, 0)
  const atFloor = fixture()
  assert.equal((await atFloor.call('preview', { order: order('150.00', 2) })).body.preflight.maxOrderSpend, 300)
  assert.equal((await atFloor.call('place', { order: order('150.00', 2) })).status, 201, 'Exactly 50% equity is allowed')
  assert.equal(atFloor.submissions, 1)

  const refresh = fixture()
  assert.equal((await refresh.call('preview')).body.preflight.executable, true)
  refresh.setBalances({ cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 19 })
  assert.equal((await refresh.call('place')).body.error, 'equity_preflight_unverified', 'Buying power must be fetched again after preview')
  assert.equal(refresh.submissions, 0)

  for (const [balances, expected] of [
    [{ cashBalance: 100, marginBalance: 400, liquidationValue: 600, buyingPower: 1000 }, 300],
    [{ cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1000, sma: 0 }, 0],
    [{ cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 0 }, 0],
    [{ cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1000, sma: 12 }, 12],
    [{ cashBalance: 100, marginBalance: -600, liquidationValue: 400, buyingPower: 1000 }, 0],
  ] as const) {
    assert.equal(schwabEquityCapacity({ type: 'MARGIN', currentBalances: balances }).capacity?.maxOrderSpend, expected)
  }
  const full = { cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1000 }
  for (const field of Object.keys(full)) {
    for (const invalid of [undefined, null, '', false, NaN, Infinity]) {
      const result = schwabEquityCapacity({ type: 'MARGIN', currentBalances: { ...full, [field]: invalid } })
      assert.equal(result.capacity, null, `${field}=${String(invalid)} must stay unknown`)
      assert.ok(result.issues.length)
    }
    const missing = fixture()
    missing.setBalances({ ...full, [field]: null })
    const preview = await missing.call('preview')
    assert.equal(preview.status, 200, 'Unknown balances do not prevent a connected broker preview')
    assert.equal(preview.body.preflight.executable, false)
    assert.equal(missing.previews, 1)
    assert.equal((await missing.call('place')).body.error, 'equity_preflight_unverified')
    assert.equal(missing.submissions, 0)
  }
  const cash = fixture()
  cash.setType('CASH'); cash.setBalances({ cashBalance: 25, buyingPowerNonMarginableTrade: 20 })
  assert.equal((await cash.call('preview')).body.preflight.maxOrderSpend, 20)
  assert.equal((await cash.call('place')).status, 201, 'A supported cash account does not require margin-only fields')
  const noType = fixture(); noType.setType(undefined)
  assert.equal((await noType.call('preview')).body.preflight.executable, false)
  const failedRead = fixture(); await failedRead.call('preview'); failedRead.unavailable()
  assert.equal((await failedRead.call('place')).body.error, 'equity_preflight_unverified')
  assert.equal(failedRead.submissions, 0)

  const disabled = fixture(false)
  assert.equal((await disabled.call('preview')).status, 200)
  assert.equal((await disabled.call('place')).body.error, 'placement_disabled')
  assert.equal(disabled.submissions, 0)
  const unconfirmed = fixture(); await unconfirmed.call('preview')
  assert.equal((await unconfirmed.call('place', { confirm: false })).body.error, 'confirmation_required')
  for (const invalid of ['', '0', '-1', '0.001', '2.345', 'NaN', 'Infinity', '1e2', '1000000.01']) {
    const f = fixture()
    assert.equal((await f.call('preview', { order: order(invalid) })).body.error, 'invalid_price', invalid)
    assert.equal(f.previews, 0)
  }
  const market = fixture(); const marketOrder = { ...order(), orderType: 'MARKET', price: undefined }
  assert.equal((await market.call('preview', { order: marketOrder })).body.preflight.executable, false)
  assert.equal((await market.call('place', { order: marketOrder })).body.error, 'equity_preflight_unverified')
  assert.equal(market.submissions, 0)

  for (const changes of [{ accountId: 'other' }, { order: order('10.01') }, { order: order('10.00', 3) }, { order: { ...order(), orderLegCollection: [{ instruction: 'BUY', quantity: 2, instrument: { symbol: 'OTHER', assetType: 'EQUITY' } }] } }]) {
    const exact = fixture(); await exact.call('preview')
    assert.equal((await exact.call('place', changes)).body.error, 'preview_required')
    assert.equal(exact.submissions, 0)
  }
  for (const age of [600_000, 600_001, -1]) {
    const stale = fixture(); await stale.call('preview'); stale.advance(age)
    assert.equal((await stale.call('place')).body.error, 'preview_required')
    assert.equal(stale.submissions, 0)
  }
  const duplicate = fixture(); await duplicate.call('preview')
  assert.deepEqual((await Promise.all([duplicate.call('place'), duplicate.call('place')])).map(value => value.status).sort(), [201, 409])
  assert.equal(duplicate.submissions, 1)

  await clientGates()
  await tradingStatus()
  console.log('Equity order gates passed: current selected-account balances, 50% floor, buying power/SMA/cash, unknown data, exact preview binding/expiry, confirmation, concurrent idempotency; shared single/batch gates, edited prices, account/plan changes, failures and capability status. Fixtures only.')
}

async function clientGates() {
  let now = 1_800_000_000_000
  let context: EquityReviewContext = {
    accountId: 'selected', planKey: 'original-plan', live: true, wholeShares: true, connected: true, orderPlacementEnabled: true, tradingUnlocked: true,
    capacity: schwabEquityCapacity({ type: 'MARGIN', currentBalances: { cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1000 } }).capacity,
  }
  const make = (key = 'SYNTH', quantity = 2, price = 10) => createEquityReview({ key, symbol: key, accountId: 'selected', planKey: 'original-plan', requestId: key + '-aaaaaaaa-aaaa-aaaa-aaaa', quantity, price })
  const sent: { phase: string; accountId: string; requestId: string; price: string; quantity: number }[] = []
  let failPreview = false, failPlace = false, active = true
  let afterPreview: (() => void) | undefined, afterPlace: (() => void) | undefined
  const deps: EquityOrderDependencies = {
    context: () => context, now: () => now, isActive: () => active, onUpdate: () => {},
    preview: async (accountId, requestId, order) => {
      sent.push({ phase: 'preview', accountId, requestId, price: order.price, quantity: order.orderLegCollection[0].quantity })
      afterPreview?.()
      return { ok: !failPreview, error: 'preview_failed', preview: {}, preflight: { executable: true, issues: [] } }
    },
    place: async (accountId, requestId, order) => {
      sent.push({ phase: 'place', accountId, requestId, price: order.price, quantity: order.orderLegCollection[0].quantity })
      afterPlace?.()
      return { ok: !failPlace, error: 'placement_failed', orderId: failPlace ? undefined : '123' }
    },
  }
  const reset = () => { sent.length = 0; failPreview = false; failPlace = false; afterPreview = undefined; afterPlace = undefined; active = true }
  const ready = (rows: EquityReview[]) => runEquityOrders(rows, 'preview', deps)
  const place = (rows: EquityReview[]) => runEquityOrders(rows, 'place', deps)
  const [single] = await ready([make()])
  assert.equal(sent.length, 1, 'Preview never calls placement')
  assert.equal(sent[0].phase, 'preview')
  assert.equal(equityConfirmationIssue(single, context, now), undefined)
  reset()
  await place([make()]); assert.equal(sent.length, 0, 'Missing preview must not call the broker')
  for (const value of [false, null] as const) {
    context = { ...context, orderPlacementEnabled: value }; reset()
    assert.equal((await ready([make()]))[0].state, 'ready', 'Connected previews remain available when server placement is disabled or unknown')
    sent.length = 0; await place([single]); assert.equal(sent.length, 0)
  }
  context = { ...context, orderPlacementEnabled: true }
  for (const patch of [{ accountId: 'other' }, { planKey: 'changed' }, { wholeShares: false }, { live: false }, { connected: null }, { connected: false }, { tradingUnlocked: false }]) {
    const previous = context; context = { ...context, ...patch }; reset()
    await place([single]); assert.equal(sent.length, 0, JSON.stringify(patch))
    await ready([make()]); assert.equal(sent.length, 0, `Preview: ${JSON.stringify(patch)}`)
    context = previous
  }
  for (const field of ['price', 'quantity', 'symbol'] as const) {
    const changed = structuredClone(single)
    if (field === 'price') changed.order.price = '11.00'
    else if (field === 'quantity') changed.order.orderLegCollection[0].quantity = 3
    else changed.order.orderLegCollection[0].instrument.symbol = 'OTHER'
    reset(); await place([changed]); assert.equal(sent.length, 0, `Changed ${field} must invalidate the preview`)
  }
  for (const offset of [600_000, -1]) {
    now += offset; reset(); await place([single]); assert.equal(sent.length, 0); now -= offset
  }
  const edited = editEquityLimit(single, '151.00', 'new-aaaaaaaa-aaaa-aaaa-aaaa')
  assert.equal(edited.preview, undefined)
  reset(); await ready([edited]); assert.equal(sent.length, 0, 'Single edited prices cannot bypass the 50% cap')
  assert.ok(equityReviewIssue(edited, context))
  reset(); await ready([make('ONE', 2, 80), make('TWO', 2, 80)])
  assert.equal(sent.length, 0, 'The combined $320 batch must fail the $300 cap even though each order fits')
  const batch = await ready([make('ONE', 2, 50), make('TWO', 2, 50)])
  const staleMember = structuredClone(batch)
  staleMember[1].preview!.checkedAt = now - 600_000
  reset(); await place(staleMember); assert.equal(sent.length, 0, 'Every batch preview must be valid before placing the first order')
  const invalidMember = [make('ONE'), make('TWO', 1.5)]
  reset(); await ready(invalidMember); assert.equal(sent.length, 0, 'Validate every quantity before previewing any batch row')
  const expensiveBatch = [batch[0], editEquityLimit(batch[1], '101.00', 'edit-aaaaaaaa-aaaa-aaaa-aaaa')]
  reset(); await ready(expensiveBatch); assert.equal(sent.length, 0, 'An edited batch limit must update combined spend')
  for (const price of ['', '0', '-1', 'NaN', 'Infinity', '0.001', '1.234']) {
    reset(); await ready([editEquityLimit(single, price, 'edit-aaaaaaaa-aaaa-aaaa-aaaa')]); assert.equal(sent.length, 0)
  }
  const unknownCapacity = context; context = { ...context, capacity: null }; reset()
  assert.equal((await ready([make()]))[0].state, 'ready', 'Unknown local capacity delegates verification to the authoritative server')
  context = unknownCapacity
  reset(); failPreview = true
  const previewFailed = await ready([make('ONE'), make('TWO')])
  assert.equal(sent.length, 1); assert.equal(previewFailed[1].state, 'not_attempted')
  reset(); afterPreview = () => { context = { ...context, accountId: 'other' } }
  const switched = await ready([make('ONE'), make('TWO')])
  assert.equal(sent.length, 1); assert.equal(switched[0].preview, undefined); assert.equal(switched[1].state, 'not_attempted')
  context = { ...context, accountId: 'selected' }
  reset(); failPlace = true
  const failed = await place(batch)
  assert.equal(sent.length, 1); assert.equal(failed[0].attempted, true); assert.equal(failed[1].state, 'not_attempted')
  assert.equal(sent[0].requestId, batch[0].requestId, 'Placement must retain the preview request ID')
  reset(); await place([failed[0]]); assert.equal(sent.length, 0, 'An uncertain placement is never automatically retried')
  reset(); afterPlace = () => { context = { ...context, planKey: 'changed' } }
  const interrupted = await place(batch)
  assert.equal(sent.length, 1); assert.equal(interrupted[0].state, 'accepted'); assert.equal(interrupted[1].state, 'not_attempted')
  context = { ...context, planKey: 'original-plan' }
  reset(); afterPlace = () => { now += 600_000 }
  const expiresDuringBatch = await place(batch)
  assert.equal(sent.length, 1); assert.equal(expiresDuringBatch[1].state, 'not_attempted', 'Recheck expiry between sequential placements')
  now -= 600_000
  reset(); active = false; await place(batch); assert.equal(sent.length, 0, 'Unmounted reviews cannot submit')
  reset()
  const accepted = await place(batch)
  assert.deepEqual(accepted.map(row => row.state), ['accepted', 'accepted'])
  assert.deepEqual(sent.map(row => [row.accountId, row.requestId, row.price, row.quantity]), [
    ['selected', 'ONE-aaaaaaaa-aaaa-aaaa-aaaa', '50.00', 2], ['selected', 'TWO-aaaaaaaa-aaaa-aaaa-aaaa', '50.00', 2],
  ])
  reset()
  const noPreflight: EquityOrderDependencies = { ...deps, preview: async () => ({ ok: true, preview: {} }) }
  const [legacy] = await runEquityOrders([make()], 'preview', noPreflight)
  assert.ok(equityConfirmationIssue(legacy, context, now), 'A legacy server without equity balance verification cannot authorize placement')
}

async function tradingStatus() {
  const day = 86400000, now = 1_800_000_000_000
  for (const enabled of [true, false]) for (const age of [null, 0, 7 * day]) {
    const handler = createSchwabStatusHandler({ orderPlacementEnabled: enabled, now: () => now,
      readTokens: async () => age == null ? null : { refresh_saved_at: now - age } as never })
    const result = await (await handler()).json()
    assert.equal(result.orderPlacementEnabled, enabled, 'Capability must be returned on connected and disconnected responses')
    assert.equal(result.connected, age === 0)
  }
  for (const enabled of [true, false, undefined]) {
    const status = await loadSchwabTradingStatus(async () => Response.json({ connected: true, orderPlacementEnabled: enabled }))
    assert.equal(status.connected, true)
    assert.equal(status.orderPlacementEnabled, enabled ?? null)
    assert.match(schwabTradingLabel(status), enabled === true ? /Trading enabled/ : enabled === false ? /Server disabled/ : /unavailable/)
  }
  for (const fetcher of [async () => new Response('', { status: 503 }), async () => Response.json({ connected: 'yes', orderPlacementEnabled: true }), async () => { throw new Error('offline') }]) {
    const result = await loadSchwabTradingStatus(fetcher)
    assert.equal(result.connected, null); assert.equal(result.orderPlacementEnabled, null)
    assert.equal(schwabTradingLabel(result), 'Unavailable')
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })

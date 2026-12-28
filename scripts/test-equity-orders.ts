// Synthetic broker/store fixtures only. No credentials or live network calls.
import { strict as assert } from 'node:assert'
import { createSchwabOrderHandler, type OrderDependencies } from '../netlify/functions/schwab-order'
import { createSchwabStatusHandler } from '../netlify/functions/schwab-status'
import { createEquityReview, editEquityLimit, editEquityOrderType, equityConfirmationIssue, equityReviewIssue, runEquityOrders, schwabEquityCapacity, type EquityOrderDependencies, type EquityReview, type EquityReviewContext } from '../src/lib/equity-order-review'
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
  let previewBody: unknown = { estimatedCommission: 0, orderValidationResult: { rejects: [] } }
  let quote: Record<string, unknown> = { bidPrice: 9.99, askPrice: 10, quoteTime: now }
  let realtime = true, sessionOpen = true
  let marketWindow: { start: number; end: number } | undefined
  let quotePayload: unknown
  const requestedQuoteSymbols: string[] = []
  const submittedOrders: unknown[] = []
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
      if (path.includes('/quotes?')) { requestedQuoteSymbols.push(new URL(path).searchParams.get('symbols')!); return Response.json(quotePayload ?? { SYNTH: { realtime, quote } }) }
      if (path.includes('/markets/equity?')) return Response.json({ equity: { EQ: { date: new URL(path).searchParams.get('date'), isOpen: sessionOpen, sessionHours: { regularMarket: [{ start: new Date(marketWindow?.start ?? now - 1000).toISOString(), end: new Date(marketWindow?.end ?? now + 1000).toISOString() }] } } } })
      if (/\/accounts\/hash-[^/?]+(?:\?fields=positions)?$/.test(path)) {
        if (!available) return new Response(null, { status: 503 })
        return Response.json({ securitiesAccount: { type, currentBalances: balances } })
      }
      if (path.endsWith('/previewOrder')) { previews++; submittedOrders.push(JSON.parse(String(init?.body))); return Response.json(previewBody) }
      assert.ok(path.endsWith('/orders'))
      assert.equal(init?.method, 'POST')
      submissions++
      submittedOrders.push(JSON.parse(String(init?.body)))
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
    submittedOrders, requestedQuoteSymbols, setPreview: (value: unknown) => { previewBody = value },
    setQuotePayload: (value: unknown) => { quotePayload = value },
    setQuote: (value: Record<string, unknown>) => { quote = { ...quote, ...value } },
    delayed: () => { realtime = false }, closeSession: () => { sessionOpen = false },
    setMarketWindow: (start: number, end: number) => { marketWindow = { start, end } },
    setBalances: (value: Record<string, unknown>) => { balances = value }, setType: (value: unknown) => { type = value },
    unavailable: () => { available = false }, advance: (ms: number) => { now += ms },
    lock: () => { authorized = false },
  }
}

async function main() {
  const fractional = fixture()
  const fractionalOrder = order('10.00', 3.125)
  assert.equal((await fractional.call('preview', { order: fractionalOrder })).body.preflight?.executable, true, 'Preserve a fractional limit buy of at least one share')
  assert.equal((await fractional.call('place', { order: fractionalOrder })).status, 201)
  assert.equal((fractional.submittedOrders[1] as ReturnType<typeof order>).orderLegCollection[0].quantity, 3.125)
  await fractionalCases()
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

async function fractionalCases() {
  const berkshire = fixture()
  const berkshireOrder = { ...order('10.00', .168), orderType: 'MARKET', price: undefined,
    orderLegCollection: [{ instruction: 'BUY', quantity: .168, instrument: { symbol: 'BRK.B', assetType: 'EQUITY' } }] }
  berkshire.setQuotePayload({ 'BRK/B': { symbol: 'BRK/B', realtime: true, quote: { bidPrice: 9.99, askPrice: 10, quoteTime: berkshire.deps.now() } } })
  const berkshirePreview = await berkshire.call('preview', { order: berkshireOrder, marketBudget: 1.77 })
  assert.equal(berkshirePreview.body.preflight.executable, true, 'The order quote lookup must use Schwab\'s BRK/B spelling for displayed BRK.B')
  assert.equal(berkshire.requestedQuoteSymbols[0], 'BRK/B')
  assert.equal(berkshirePreview.body.preflight.quoteAgeSeconds, 0)
  assert.equal((await berkshire.call('place', { order: berkshireOrder, marketBudget: 1.77 })).status, 201)
  assert.equal((berkshire.submittedOrders.at(-1) as ReturnType<typeof order>).orderLegCollection[0].instrument.symbol, 'BRK.B', 'The display/order identity is preserved')
  const alternateKey = fixture(); alternateKey.setQuotePayload({ 'BRK.B': { symbol: 'BRK/B', realtime: true, quote: { bidPrice: 9.99, askPrice: 10, quoteTime: alternateKey.deps.now() } } })
  assert.equal((await alternateKey.call('preview', { order: berkshireOrder, marketBudget: 1.77 })).body.preflight.executable, true)
  const wrongClass = fixture(); wrongClass.setQuotePayload({ 'BRK/B': { symbol: 'BRK/A', realtime: true, quote: { bidPrice: 9.99, askPrice: 10, quoteTime: wrongClass.deps.now() } } })
  const wrongClassPreview = await wrongClass.call('preview', { order: berkshireOrder, marketBudget: 1.77 })
  assert.equal(wrongClassPreview.body.preflight.executable, false)
  assert.match(wrongClassPreview.body.preflight.issues.join(' '), /different security/)
  const projected = {
    status: 'ACCEPTED', session: 'NORMAL', duration: 'DAY', orderType: 'LIMIT', price: 10, quantity: 3.125,
    orderLegs: [{ finalSymbol: 'SYNTH', assetType: 'EQUITY', instruction: 'BUY', quantity: 3.125 }],
  }
  for (const validation of [undefined, null]) {
    const native = fixture(); native.setPreview({ orderValidationResult: validation, orderStrategy: projected })
    assert.equal((await native.call('preview', { order: order('10.00', 3.125) })).body.preflight.executable, true, 'A matching explicitly accepted broker projection is valid when validation is absent')
    assert.equal((await native.call('place', { order: order('10.00', 3.125) })).status, 201)
  }
  for (const patch of [
    { status: 'REJECTED' }, { status: 'UNKNOWN' }, { quantity: 3 }, { quantity: null, orderLegs: [] },
    { price: 10.01 }, { session: 'AM' }, { duration: 'GOOD_TILL_CANCEL' }, { orderType: 'MARKET' },
    { orderLegs: [{ ...projected.orderLegs[0], quantity: 3 }] },
    { orderLegs: [{ ...projected.orderLegs[0], finalSymbol: 'OTHER' }] },
    { orderLegs: [{ ...projected.orderLegs[0], instruction: 'SELL' }] },
  ]) {
    const mismatched = fixture(); mismatched.setPreview({ orderStrategy: { ...projected, ...patch } })
    assert.equal((await mismatched.call('preview', { order: order('10.00', 3.125) })).body.preflight.executable, false, 'A mismatched, rounded or unaccepted projection cannot substitute for validation')
    assert.equal((await mismatched.call('place', { order: order('10.00', 3.125) })).status, 409)
    assert.equal(mismatched.submissions, 0)
  }
  const echoed = fixture(); echoed.setPreview({ orderStrategy: { ...order('10.00', 3.125), status: 'ACCEPTED' } })
  assert.equal((await echoed.call('preview', { order: order('10.00', 3.125) })).body.preflight.executable, true, 'Recognize the standard orderLegCollection projection too')
  for (const validation of [{}, { accepts: [] }, { rejects: null, warns: [] }]) {
    const native = fixture()
    native.setPreview({ orderValidationResult: validation })
    const result = await native.call('preview', { order: order('10.00', 3.125) })
    assert.equal(result.body.preflight.executable, true, 'An omitted or null rejection list inside a validation result is not a refusal')
    assert.equal((await native.call('place', { order: order('10.00', 3.125) })).status, 201)
  }
  const marketOrder = { ...order('10.00', .125), orderType: 'MARKET', price: undefined }
  const changes = { order: marketOrder, marketBudget: 1.32 }
  for (const [configure, message] of [
    [(x: ReturnType<typeof fixture>) => x.setQuotePayload({ OTHER: { realtime: true, quote: { bidPrice: 9.99, askPrice: 10, quoteTime: x.deps.now() } } }), /returned no quote/],
    [(x: ReturnType<typeof fixture>) => x.setQuote({ quoteTime: null }), /no usable timestamp/],
    [(x: ReturnType<typeof fixture>) => x.setQuote({ quoteTime: x.deps.now() - 61_000 }), /61 seconds old/],
    [(x: ReturnType<typeof fixture>) => x.setQuote({ quoteTime: x.deps.now() + 1 }), /in the future/],
    [(x: ReturnType<typeof fixture>) => x.delayed(), /delayed or not verified real-time/],
    [(x: ReturnType<typeof fixture>) => x.setQuote({ bidPrice: 11 }), /invalid bid\/ask/],
  ] as const) {
    const badQuote = fixture(); configure(badQuote)
    const result = await badQuote.call('preview', changes)
    assert.equal(result.body.preflight.executable, false)
    assert.match(result.body.preflight.issues.join(' '), message)
    assert.doesNotMatch(result.body.preflight.issues.join(' '), /Market evidence expired|hours could not/, 'Missing or stale quotes must not be mislabeled as expired previews or missing hours')
    assert.equal((await badQuote.call('place', changes)).status, 409)
    assert.equal(badQuote.submissions, 0)
  }
  for (const [path, message, unrelated] of [['/quotes?', /live quote \(HTTP 403\)/, /hours could not/], ['/markets/equity?', /hours could not be loaded \(HTTP 403\)/, /live quote could not/]] as const) {
    const denied = fixture(), read = denied.deps.fetch
    denied.deps.fetch = async (url, init) => String(url).includes(path) ? Response.json({ error: 'Not entitled' }, { status: 403 }) : read(url, init)
    const result = await denied.call('preview', changes)
    assert.equal(result.body.preflight.executable, false)
    assert.match(result.body.preflight.issues.join(' '), message)
    assert.doesNotMatch(result.body.preflight.issues.join(' '), unrelated)
  }
  const slowCheck = fixture(), readSlow = slowCheck.deps.fetch
  slowCheck.setMarketWindow(slowCheck.deps.now() - 1000, slowCheck.deps.now() + 3_600_000)
  slowCheck.deps.fetch = async (url, init) => { if (String(url).includes('?fields=positions')) slowCheck.advance(61_000); return readSlow(url, init) }
  const slowPreview = await slowCheck.call('preview', changes)
  assert.equal(slowPreview.body.preflight.executable, false)
  assert.equal(slowPreview.body.preflight.quoteAgeSeconds, 61)
  assert.match(slowPreview.body.preflight.issues.join(' '), /became stale during account checks/)
  const movedInsideReserve = fixture(); movedInsideReserve.setQuote({ askPrice: 10.2 })
  assert.equal((await movedInsideReserve.call('preview', changes)).body.preflight.executable, true, 'The reviewed 5% reserve absorbs a small ask increase; do not add another 5%')
  assert.equal((await movedInsideReserve.call('place', changes)).status, 201)
  for (const [askPrice, allowed] of [[10.56, true], [10.5601, false]] as const) {
    const boundary = fixture(); boundary.setQuote({ askPrice })
    assert.equal((await boundary.call('preview', changes)).body.preflight.executable, allowed, 'The live ask must fit the existing reserve exactly')
  }
  const beforeOpen = fixture()
  const opening = beforeOpen.deps.now() + 600_000
  beforeOpen.setMarketWindow(opening, opening + 6.5 * 3_600_000)
  const waiting = await beforeOpen.call('preview', changes)
  assert.equal(waiting.body.preflight.executable, false)
  assert.equal(waiting.body.preflight.waitingForMarket, true, 'A verified closed regular session is a waiting condition')
  assert.equal(waiting.body.preflight.marketOpensAt, opening)
  assert.match(waiting.body.preflight.issues.join(' '), /opens .*EST|opens .*EDT/)
  assert.equal((await beforeOpen.call('place', changes)).status, 409)
  assert.equal(beforeOpen.submissions, 0)
  const rejectedBeforeOpen = fixture(); rejectedBeforeOpen.setMarketWindow(opening, opening + 6.5 * 3_600_000)
  rejectedBeforeOpen.setPreview({ orderValidationResult: { rejects: ['Not eligible'] } })
  assert.equal((await rejectedBeforeOpen.call('preview', changes)).body.preflight.waitingForMarket, false, 'A broker refusal remains a failure when the market is closed')
  const pastClose = fixture(); pastClose.setMarketWindow(pastClose.deps.now() - 7 * 3_600_000, pastClose.deps.now() - 1)
  assert.equal((await pastClose.call('preview', changes)).body.preflight.waitingForMarket, true)
  const lowCapacityBeforeOpen = fixture(); lowCapacityBeforeOpen.setMarketWindow(opening, opening + 6.5 * 3_600_000)
  lowCapacityBeforeOpen.setBalances({ cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1 })
  assert.equal((await lowCapacityBeforeOpen.call('preview', changes)).body.preflight.waitingForMarket, false, 'Account-capacity failures cannot be disguised as waiting')
  const unknownHours = fixture(), read = unknownHours.deps.fetch
  unknownHours.deps.fetch = async (url, init) => String(url).includes('/markets/equity?') ? Response.json({ equity: { EQ: { date: '1900-01-01', isOpen: true } } }) : read(url, init)
  const unknown = await unknownHours.call('preview', changes)
  assert.equal(unknown.body.preflight.executable, false)
  assert.equal(unknown.body.preflight.waitingForMarket, false, 'Unverified hours cannot be treated as a known market wait')
  const nativeMarket = fixture(); nativeMarket.setPreview({ orderStrategy: { ...projected, orderType: 'MARKET', quantity: .125, price: undefined, orderLegs: [{ ...projected.orderLegs[0], quantity: .125 }] } })
  assert.equal((await nativeMarket.call('preview', changes)).body.preflight.executable, true)
  assert.equal((await nativeMarket.call('place', changes)).status, 201)
  const f = fixture()
  const preview = await f.call('preview', changes)
  assert.equal(preview.body.preflight.executable, true)
  assert.equal(preview.body.preflight.estimatedSpend, 1.25)
  assert.equal(preview.body.preflight.spend, 1.32)
  assert.equal((await f.call('place', changes)).status, 201)
  assert.deepEqual(f.submittedOrders[1], JSON.parse(JSON.stringify(marketOrder)), 'Normalized broker payload must preserve quantity and omit app budget')
  assert.equal(Object.hasOwn(f.submittedOrders[1] as object, 'marketBudget'), false)
  for (const quantity of [0, -1, .00001, 1.23456, 10000.0001, NaN, Infinity, '1.25', null]) {
    const invalid = fixture()
    assert.equal((await invalid.call('preview', { order: order('10.00', quantity as number) })).body.error, 'invalid_quantity')
    assert.equal(invalid.previews, 0)
  }
  assert.equal((await fixture().call('preview', { order: order('10.00', .5) })).body.error, 'fraction_below_one_requires_market')
  assert.equal((await fixture().call('preview', { order: order('0.01', 1.25) })).body.preflight.executable, false)
  for (const value of [undefined, 0, -1, 1.234, '1.32']) {
    const invalid = fixture()
    assert.equal((await invalid.call('preview', { ...changes, marketBudget: value })).body.error, 'invalid_market_budget')
    assert.equal(invalid.previews, 0)
  }
  for (const configure of [
    (x: ReturnType<typeof fixture>) => x.delayed(),
    (x: ReturnType<typeof fixture>) => x.closeSession(),
    (x: ReturnType<typeof fixture>) => x.setQuote({ quoteTime: x.deps.now() - 60_001 }),
    (x: ReturnType<typeof fixture>) => x.setQuote({ quoteTime: x.deps.now() + 1 }),
    (x: ReturnType<typeof fixture>) => x.setQuote({ askPrice: 11 }),
    (x: ReturnType<typeof fixture>) => x.setQuote({ askPrice: 0 }),
    (x: ReturnType<typeof fixture>) => x.setQuote({ bidPrice: 11 }),
    (x: ReturnType<typeof fixture>) => x.setQuote({ askPrice: 7, bidPrice: 6.99 }),
    (x: ReturnType<typeof fixture>) => x.setBalances({ cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1.3 }),
  ]) {
    const invalid = fixture(); configure(invalid)
    assert.equal((await invalid.call('preview', changes)).body.preflight.executable, false)
    assert.equal((await invalid.call('place', changes)).status, 409)
    assert.equal(invalid.submissions, 0)
  }
  for (const body of [{}, { orderValidationResult: { rejects: [{ message: 'Security not eligible for fractional trading' }] } }]) {
    const rejected = fixture(); rejected.setPreview(body)
    assert.equal((await rejected.call('preview', changes)).body.preflight.executable, false, 'A 200 preview with rejection or unknown validation cannot authorize fractional placement')
    assert.equal((await rejected.call('place', changes)).status, 409)
    assert.equal(rejected.submissions, 0)
  }
  for (const validation of [null, [], true, 'accepted', { rejects: {} }, { rejects: 'No fractional orders' }]) {
    const malformed = fixture(); malformed.setPreview({ orderValidationResult: validation })
    assert.equal((await malformed.call('preview', changes)).body.preflight.executable, false, 'Missing and malformed validation still block placement')
    assert.equal((await malformed.call('place', changes)).status, 409)
    assert.equal(malformed.submissions, 0)
  }
  for (const response of [
    { error: 'Order ineligible' }, { errors: [{ message: 'Not permitted' }] },
    { status: 'REJECTED' }, { orderStrategy: { status: 'REJECTED' } },
  ]) {
    const rejected = fixture(); rejected.setPreview({ orderValidationResult: { accepts: [] }, ...response })
    const preview = await rejected.call('preview', changes)
    assert.equal(preview.body.preflight.executable, false)
    assert.match(preview.body.preflight.issues.join(' '), /Schwab rejected/, 'Show the broker rejection before any missing-list diagnostic')
    assert.equal((await rejected.call('place', changes)).status, 409)
    assert.equal(rejected.submissions, 0)
  }
  const refused = fixture(); refused.setPreview({ orderValidationResult: { rejects: [{ activityMessage: 'Fractional limit orders are unavailable for this security' }] } })
  const refusal = await refused.call('preview', { order: order('10.00', 3.125) })
  assert.match(refusal.body.preflight.issues.join(' '), /Fractional limit orders are unavailable/)
  assert.equal((await refused.call('place', { order: order('10.00', 3.125) })).status, 409)
  assert.equal(refused.submissions, 0)
  const repriced = fixture(); await repriced.call('preview', changes); repriced.setQuote({ askPrice: 11 })
  assert.equal((await repriced.call('place', changes)).body.error, 'equity_preflight_unverified')
  assert.equal(repriced.submissions, 0)
  const rebalanced = fixture(); await rebalanced.call('preview', changes)
  assert.equal((await rebalanced.call('place', { ...changes, marketBudget: 1.33 })).body.error, 'preview_required')
  const stale = fixture(); await stale.call('preview', changes); stale.advance(60_000)
  assert.equal((await stale.call('place', changes)).body.error, 'preview_required')
  const limits = fixture(); limits.setPreview({ orderValidationResult: { rejects: ['Not eligible'] } })
  assert.equal((await limits.call('preview', { order: order('10.00', 3.125) })).body.preflight.executable, false)
  assert.equal((await limits.call('place', { order: order('10.00', 3.125) })).status, 409)
}

async function clientGates() {
  let now = 1_800_000_000_000
  let context: EquityReviewContext = {
    accountId: 'selected', planKey: 'original-plan', live: true, wholeShares: true, connected: true, orderPlacementEnabled: true, tradingUnlocked: true,
    capacity: schwabEquityCapacity({ type: 'MARGIN', currentBalances: { cashBalance: 100, marginBalance: -400, liquidationValue: 600, buyingPower: 1000 } }).capacity,
  }
  const make = (key = 'SYNTH', quantity = 2, price = 10) => createEquityReview({ key, symbol: key, accountId: 'selected', planKey: 'original-plan', requestId: key + '-aaaaaaaa-aaaa-aaaa-aaaa', quantity, price })
  const sent: { phase: string; accountId: string; requestId: string; price?: string; quantity: number; marketBudget?: number }[] = []
  let failPreview = false, failPlace = false, active = true
  let afterPreview: (() => void) | undefined, afterPlace: (() => void) | undefined
  const deps: EquityOrderDependencies = {
    context: () => context, now: () => now, isActive: () => active, onUpdate: () => {},
    preview: async (accountId, requestId, order, marketBudget) => {
      sent.push({ phase: 'preview', accountId, requestId, price: order.price, quantity: order.orderLegCollection[0].quantity, marketBudget })
      afterPreview?.()
      return { ok: !failPreview, error: 'preview_failed', preview: {}, preflight: { executable: true, issues: [] } }
    },
    place: async (accountId, requestId, order, marketBudget) => {
      sent.push({ phase: 'place', accountId, requestId, price: order.price, quantity: order.orderLegCollection[0].quantity, marketBudget })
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
  for (const patch of [{ accountId: 'other' }, { planKey: 'changed' }, { live: false }, { connected: null }, { connected: false }, { tradingUnlocked: false }]) {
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
  reset(); context = { ...context, wholeShares: false }
  const [fraction] = await ready([make('SYNTH', 3.125)])
  assert.equal(fraction.state, 'ready')
  assert.equal(fraction.order.orderLegCollection[0].quantity, 3.125)
  const [small] = await ready([make('SYNTH', .125)])
  assert.equal(small.order.orderType, 'MARKET'); assert.equal(small.order.price, undefined)
  assert.equal(small.marketBudget, 1.32); assert.equal(sent.at(-1)?.marketBudget, 1.32)
  const changedType = editEquityOrderType(fraction, 'MARKET', 'new-id')
  assert.equal(changedType.preview, undefined); assert.equal(changedType.order.price, undefined)
  assert.equal(changedType.marketBudget, 32.82)
  reset()
  const marketWaitingDeps: EquityOrderDependencies = { ...deps, preview: async (accountId, id, order, budget) => {
    sent.push({ phase: 'preview', accountId, requestId: id, price: order.price, quantity: order.orderLegCollection[0].quantity, marketBudget: budget })
    return { ok: true, preview: { orderValidationResult: {} }, preflight: order.orderType === 'MARKET'
      ? { executable: false, waitingForMarket: true, estimatedSpend: 1.27, issues: ['The regular market session opens at 9:30 AM EST. Request a fresh preview then.'] }
      : { executable: true, issues: [] } }
  } }
  const waitingBatch = await runEquityOrders([make('LIMIT'), make('FIRST', .125), make('SECOND', .125)], 'preview', marketWaitingDeps)
  assert.deepEqual(waitingBatch.map(row => row.state), ['ready', 'waiting', 'waiting'])
  assert.equal(sent.length, 3, 'Closed-market previews do not hide the remaining rows; true failures still stop the batch')
  assert.equal(waitingBatch[1].preview?.estimatedSpend, 1.27)
  reset(); await place(waitingBatch); assert.equal(sent.length, 0, 'No member of a batch can submit while another is waiting')
  const reopened = await ready(waitingBatch)
  assert.deepEqual(reopened.map(row => row.state), ['ready', 'ready', 'ready'], 'A deliberate fresh preview can clear waiting status')
  assert.ok(reopened.every(row => !row.preview?.waitingForMarket && !row.error))
  now += 60_000; reset(); await place([small]); assert.equal(sent.length, 0, 'Market previews expire after one minute'); now -= 60_000
  const changedBudget = { ...small, marketBudget: 2 }
  reset(); await place([changedBudget]); assert.equal(sent.length, 0, 'A changed market reserve invalidates preview')
  reset(); await ready([make('SYNTH', .01)]); assert.equal(sent.length, 0, 'Sub-dollar fractional plans cannot preview')
  const overReserve = make('SYNTH', .9999, 300)
  reset(); await ready([overReserve]); assert.equal(sent.length, 0, 'Market reserve participates in the account cap')
  context = { ...context, wholeShares: true }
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

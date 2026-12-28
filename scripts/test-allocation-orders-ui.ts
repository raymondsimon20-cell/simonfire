// Render the real order component and buttons. Only the DOM portal and HTTP
// boundaries are replaced; rendering a requested review must never trade.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import * as equity from '../src/lib/equity-order-review'
import * as trading from '../src/lib/schwab-trading'
import * as format from '../src/lib/format'

let brokerCalls = 0
const noBroker = async () => { brokerCalls++; throw new Error('Unexpected broker call while opening review') }
function sourceModule(path: string, overrides: Record<string, unknown>) {
  const module = { exports: {} as Record<string, any> }
  const source = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  } }).outputText
  runInNewContext(source, {
    exports: module.exports,
    require: (id: string) => id in overrides ? overrides[id] : require(id),
    crypto: { randomUUID: () => 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }, Date,
  })
  return module.exports
}
const overrides = {
  '../lib/format': format,
  '../lib/api': { schwabLoginUrl: '/.netlify/functions/schwab-login', schwabPreviewOrder: noBroker, schwabPlaceOrder: noBroker, schwabOrderStatus: noBroker },
  '../lib/equity-order-review': equity, '../lib/schwab-trading': trading,
  '../lib/buckets': { BUCKET_COLOR: { Growth: '#34d17d' } },
  '../lib/trading-session': { loadTradingSession: async () => ({ ok: true, status: { configured: true, unlocked: false } }) },
  './TradingUnlock': { TradingUnlock: () => React.createElement('div', null, 'Unlock trading') },
  './Modal': { Modal: ({ open, title, children, footer }: any) => open ? React.createElement('section', { 'aria-label': title }, children, footer) : null },
}
const orderModule = sourceModule('src/components/AllocationOrders.tsx', {
  ...overrides,
  './ui': sourceModule('src/components/ui.tsx', overrides),
  './SummaryMetric': sourceModule('src/components/SummaryMetric.tsx', overrides),
})
const component = orderModule.AllocationOrders
const props = {
  items: [
    { symbol: 'ONE', name: 'First fixture', bucket: 'Growth', price: 10, shares: 3, spend: 30 },
    { symbol: 'TWO', name: 'Second fixture', bucket: 'Growth', price: 25, shares: 2, spend: 50 },
  ],
  wholeShares: true, onUseWholeShares: () => {}, accounts: [{ id: 'selected', name: 'Fixture account', mask: '1234', cash: 100 }],
  orderAccount: 'selected', setOrderAccount: () => {}, live: true, capacity: null,
}
const render = (initialSymbol?: string) => renderToStaticMarkup(React.createElement(component, { ...props, initialSymbol }))
assert.doesNotMatch(render(), /aria-label="Review Schwab order"/)
assert.doesNotMatch(render('UNKNOWN'), /aria-label="Review Schwab order"/)
const requested = render('tWo')
assert.match(requested, /aria-label="Review Schwab order"/)
const dialog = requested.slice(requested.indexOf('<section'))
assert.match(dialog, /2 TWO/)
assert.match(dialog, /Fixture account/)
assert.match(dialog, /value="25.00"/)
assert.match(dialog, /<button\b[^>]*disabled=""[^>]*>Preview with Schwab<\/button>/, 'Unknown owner/session/connection state must disable preview')
assert.doesNotMatch(dialog, /Confirm &amp; place order/, 'Opening a review cannot skip the preview step')
assert.match(requested, /Trade this plan/)
assert.match(requested, /Export plan/)
assert.match(requested, /Copy plan/)
assert.doesNotMatch(requested, /@ market/)
const fractionalProps = { ...props, wholeShares: false, onUseWholeShares: () => {}, items: [{ ...props.items[0], shares: 3.125, spend: 31.25 }] }
const fractional = renderToStaticMarkup(React.createElement(component, fractionalProps))
assert.match(fractional, /Recalculate whole-share plan/, 'Fractional plans need an action that updates the saved calculator setting')
assert.match(fractional, /Schwab checks eligibility during preview/, 'Explain native broker eligibility checks')
assert.match(fractional, /3\.125/, 'Opening the queue must preserve the chosen fractional plan')
assert.doesNotMatch(requested, /Recalculate whole-share plan/, 'Whole-share plans should not show a conversion prompt')
const fractionalReview = renderToStaticMarkup(React.createElement(component, { ...fractionalProps, initialSymbol: 'ONE' }))
assert.match(fractionalReview.slice(fractionalReview.indexOf('<section')), /Recalculate whole-share plan/, 'The open review must have the same recovery action')
assert.match(fractionalReview, /3\.125 ONE/)
assert.match(fractionalReview, /aria-label="ONE order type"/)
assert.match(fractionalReview, /value="LIMIT" selected=""/)
const smallReview = renderToStaticMarkup(React.createElement(component, { ...fractionalProps, items: [{ ...props.items[0], shares: .125, spend: 1.25 }], initialSymbol: 'ONE' }))
const smallDialog = smallReview.slice(smallReview.indexOf('<section aria-label="Review Schwab order"'))
assert.match(smallDialog, /0\.125 ONE/)
assert.match(smallDialog, /Market order · price varies/)
assert.match(smallDialog, /Estimated purchase/)
assert.match(smallDialog, /\$1\.25/)
assert.match(smallDialog, /\$1\.32/)
assert.match(smallDialog, /Market orders have no price cap/)
assert.doesNotMatch(smallDialog, /aria-label="Limit price"/)
assert.doesNotMatch(smallDialog, /Maximum purchase/)
assert.doesNotMatch(smallDialog, /Confirm &amp; place order/)
const details = renderToStaticMarkup(React.createElement(orderModule.BrokerPreviewDetails, { preview: {
  data: { orderValidationResult: { rejects: null, accepts: [] }, orderId: 0 },
  executable: false, checkedAt: Date.now(), fingerprint: 'fixture', issues: [], quoteSymbol: 'BRK/B', quoteAgeSeconds: 14,
} }))
assert.match(details, /<details/)
assert.match(details, /Broker preview details/)
assert.match(details, /&quot;rejects&quot;: null/)
assert.match(details, /A preview does not submit an order/)
assert.match(details, /Quote lookup: BRK\/B · 14s old at check/)
const waitingLabel = renderToStaticMarkup(React.createElement(orderModule.PreviewResultLabel, { row: { state: 'waiting' }, now: Date.now() }))
assert.match(waitingLabel, /role="status"/)
assert.match(waitingLabel, /Waiting for market/)
assert.doesNotMatch(waitingLabel, /Failed|text-neg/)
const countdownOrder = equity.createEquityReview({ key: 'SYNTH', accountId: 'selected', planKey: 'fixture', requestId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', symbol: 'SYNTH', quantity: .125, price: 10 })
countdownOrder.state = 'ready'
countdownOrder.preview = { data: {}, executable: true, checkedAt: 1_800_000_000_000, fingerprint: 'fixture', issues: [] }
const countdown = renderToStaticMarkup(React.createElement(orderModule.PreviewResultLabel, { row: countdownOrder, now: 1_800_000_015_000 }))
assert.match(countdown, /45s left/, 'Show the time left instead of silently expiring during review')
const expiredCountdown = renderToStaticMarkup(React.createElement(orderModule.PreviewResultLabel, { row: countdownOrder, now: 1_800_000_060_000 }))
assert.match(expiredCountdown, /Preview expired/)
const limitCountdown = renderToStaticMarkup(React.createElement(orderModule.PreviewResultLabel, { row: { ...countdownOrder, order: { ...countdownOrder.order, orderType: 'LIMIT', price: '10.00' } }, now: 1_800_000_015_000 }))
assert.match(limitCountdown, /9m 45s left/)
assert.equal(brokerCalls, 0, 'Opening initialSymbol must never preview, place, or fetch order status')
console.log('Allocation order UI contract passed: initialSymbol matching review, correct snapshot fields, disabled unverified preview, planning copy/export, no automatic broker calls.')

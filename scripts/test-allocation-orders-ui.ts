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
  '../lib/trading-session': { loadTradingSession: async () => ({ configured: true, unlocked: false }) },
  './TradingUnlock': { TradingUnlock: () => React.createElement('div', null, 'Unlock trading') },
  './Modal': { Modal: ({ open, title, children, footer }: any) => open ? React.createElement('section', { 'aria-label': title }, children, footer) : null },
}
const component = sourceModule('src/components/AllocationOrders.tsx', {
  ...overrides,
  './ui': sourceModule('src/components/ui.tsx', overrides),
  './SummaryMetric': sourceModule('src/components/SummaryMetric.tsx', overrides),
}).AllocationOrders
const props = {
  items: [
    { symbol: 'ONE', name: 'First fixture', bucket: 'Growth', price: 10, shares: 3, spend: 30 },
    { symbol: 'TWO', name: 'Second fixture', bucket: 'Growth', price: 25, shares: 2, spend: 50 },
  ],
  wholeShares: true, accounts: [{ id: 'selected', name: 'Fixture account', mask: '1234', cash: 100 }],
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
assert.equal(brokerCalls, 0, 'Opening initialSymbol must never preview, place, or fetch order status')
console.log('Allocation order UI contract passed: initialSymbol matching review, correct snapshot fields, disabled unverified preview, planning copy/export, no automatic broker calls.')

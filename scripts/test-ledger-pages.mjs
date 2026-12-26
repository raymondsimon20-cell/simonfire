import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { createServer } from 'vite'

// Render real pages with synthetic store data. Drawers require a browser DOM;
// their behavior is independent of the page's displayed accounting totals.
const root = fileURLToPath(new URL('../', import.meta.url))
const storeId = '\0ledger-page-test-store'
const drawerId = '\0ledger-page-test-drawer'
const server = await createServer({
  root, configFile: false, envDir: false,
  cacheDir: '/tmp/simonfire-ledger-page-tests',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [{
    name: 'synthetic-ledger-store', enforce: 'pre',
    resolveId(source) {
      if (/\/lib\/store(?:\.tsx)?$/.test(source)) return storeId
      if (/\/TransactionDrawer(?:\.tsx)?$/.test(source)) return drawerId
    },
    load(id) {
      if (id === drawerId) return 'export const TransactionDrawer = () => null'
      if (id === storeId) return `
        export const useStore = () => globalThis.__ledgerPageTestStore
        export const useInternalTransferIds = () => globalThis.__ledgerPageTestStore.internalIds
        export const useScoped = () => {
          const {data,scope} = globalThis.__ledgerPageTestStore
          return {accounts:data.accounts,positions:data.positions,scope,lastSyncAt:data.lastSyncAt,
            transactions:data.transactions.filter(t => scope === 'all' || t.accountId === scope)}
        }
      `
    },
  }],
})

const transaction = (id, accountId, type, amount, fundingReview) => ({
  id, accountId, type, amount, fundingReview, date: '2026-06-15',
  description: id, units: 0, tags: [],
})
const transactions = [
  transaction('transfer-out', 'a', 'Withdrawal', -1002, {kind:'internal',pairId:'page-fee',fee:2}),
  transaction('transfer-in', 'b', 'Contribution', 1000, {kind:'internal',pairId:'page-fee'}),
  transaction('pay-a', 'a', 'W-2', 100),
  transaction('pay-b', 'b', 'W-2', 200),
]
const data = {
  accounts: ['a','b'].map(id => ({id,mask:id === 'a'?'1111':'2222',name:id,fullName:id,broker:'Schwab',type:'Margin',isMargin:true,cash:0,marginBalance:0})),
  positions: [], transactions, historicalBalances: [], balanceSnapshots: [],
  accountOpenMonths: {}, spendingExclusions: [], hedgeRolls: [], lastSyncAt: '2026-06-30T20:00:00Z',
}
const textOf = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

try {
  const { default: MonthClose } = await server.ssrLoadModule('/src/pages/MonthClose.tsx')
  const { default: Reports } = await server.ssrLoadModule('/src/pages/Reports.tsx')
  for (const [name, Page] of [['Month Close',MonthClose],['Reports',Reports]]) {
    await test(`${name} retains a manual transfer fee with one account selected`, () => {
      globalThis.__ledgerPageTestStore = {data,scope:'a',internalIds:new Set(['transfer-out','transfer-in'])}
      const text = textOf(renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Page))))
      assert.match(text, /Net Oper\.\s+[-−]\$2\.00/)
      assert.match(text, /Contrib\.\s+\+?\$100\.00/)
    })
    await test(`${name} excludes the received household transfer from account contributions`, () => {
      globalThis.__ledgerPageTestStore = {data,scope:'b',internalIds:new Set(['transfer-out','transfer-in'])}
      const text = textOf(renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Page))))
      assert.match(text, /Contrib\.\s+\+?\$200\.00/)
    })
  }
} finally {
  delete globalThis.__ledgerPageTestStore
  await server.close()
}

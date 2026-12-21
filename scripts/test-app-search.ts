import assert from 'node:assert/strict'
import { APP_SEARCH_LIMIT, searchApp } from '../src/lib/app-search'
import type { Position, Transaction } from '../src/lib/types'

const position = (id: string, accountId = 'a', symbol = 'MATCH'): Position => ({ id, accountId, symbol, name: 'Matching holding', shares: 1, avgCost: 1, lastPrice: 1, prevClose: 1, dividendsReceived: 0 })
const transaction = (id: string, accountId = 'a', description = 'ordinary activity'): Transaction => ({ id, accountId, description, date: '2020-01-01', type: 'Buy', amount: -1, units: 1, tags: [] })
const history = Array.from({ length: 1000 }, (_, i) => transaction(`t${i}`))
history.push(transaction('old &/?# transaction', 'a', 'unique ancient record'))
const data = { positions: [position('holding &/?#'), position('other', 'b')], transactions: [...history, transaction('foreign', 'b', 'unique ancient record')] }
const scoped = searchApp(data, 'a', 'unique ancient')
assert.equal(scoped.length, 1, 'search covers records beyond the first 300, excluding other accounts')
assert.equal(scoped[0].to, '/transactions?transaction=old%20%26%2F%3F%23%20transaction')
assert.equal(new URL(scoped[0].to, 'https://example.test').searchParams.get('transaction'), 'old &/?# transaction')
assert.equal(searchApp(data, 'all', 'unique ancient').length, 2)
assert.equal(searchApp(data, 'missing', 'unique ancient').length, 0)
assert.equal(searchApp(data, 'a', 'MATCH')[0].to, '/positions?holding=holding%20%26%2F%3F%23')
assert.equal(searchApp(data, 'b', 'MATCH')[0].to, '/positions?holding=other')
const many = { positions: Array.from({ length: 1000 }, (_, i) => position(`p${i}`)), transactions: history }
assert.equal(searchApp(many, 'all', 'matching').length, APP_SEARCH_LIMIT)
assert.equal(searchApp(many, 'all', 'matching', 5000).length, APP_SEARCH_LIMIT)
assert.equal(searchApp(many, 'all', 'matching', 3).length, 3)
assert.deepEqual(searchApp(many, 'all', 'matching', 0), [])
const ranked = searchApp({ positions: [position('holding', 'a', 'Protection')], transactions: [transaction('record', 'a', 'protection')] }, 'a', 'protection')
assert.deepEqual(ranked.map((row) => row.to), ['/positions?holding=holding', '/transactions?transaction=record', '/protection'])
assert.equal(searchApp(data, 'all', 'protective puts')[0].to, '/protection')
const lazy = { get positions(): Position[] { throw Error('blank search scanned holdings') }, get transactions(): Transaction[] { throw Error('blank search scanned history') } }
assert.ok(searchApp(lazy, 'a', '  ').every((row) => row.detail === 'Page'))
assert.ok(searchApp(lazy, 'a', '').some((row) => row.to === '/protection'))
console.log('App search tests passed: scope, full history, limits, ranking, links, and blank-query laziness')

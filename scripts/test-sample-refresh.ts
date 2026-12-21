import {strict as assert} from 'node:assert'
import {refreshSamplePrices} from '../src/lib/sample-refresh'
import type {AppData} from '../src/lib/types'
const fixture=(source:AppData['source'])=>({source,lastSyncAt:'2026-12-01T00:00:00Z',positions:[{lastPrice:100,prevClose:99,shares:3}],connections:[{id:'c',lastSynced:'old',events:[]}]} as unknown as AppData)
for(const source of ['live','imported'] as const){const d=fixture(source),before=structuredClone(d);assert.equal(refreshSamplePrices(d,'2026-12-21T12:00:00Z',()=>.75),false);assert.deepEqual(d,before,'saved real/imported portfolios must never acquire random prices or fake freshness')}
const sample=fixture('sample')
assert.equal(refreshSamplePrices(sample,'2026-12-21T12:00:00Z',()=>.75),true)
assert.equal(sample.positions[0].lastPrice,100.5)
assert.equal(sample.positions[0].prevClose,100)
assert.equal(sample.positions[0].shares,3)
assert.equal(sample.connections[0].events.length,1)
console.log('Sample refresh preserves real/imported prices, quantities and freshness')

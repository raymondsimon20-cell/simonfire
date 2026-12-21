import {strict as assert} from 'node:assert'
import {NAVIGATION, navigationGroup, primaryNavigation} from '../src/lib/navigation'
assert.equal(new Set(NAVIGATION.map(n=>n.to)).size,NAVIGATION.length)
assert.equal(NAVIGATION.find(n=>n.to==='/protection')?.group,'Plan')
assert.equal(navigationGroup('/account/acc_1234'),'Portfolio')
assert.deepEqual(primaryNavigation.map(n=>n.to),['/','/positions','/transactions','/protection'])
assert.ok(NAVIGATION.some(n=>n.to==='/month-close'))
assert.ok(NAVIGATION.some(n=>n.to==='/ledger'))
console.log('Navigation keeps every destination, unique routes and essential mobile tasks')

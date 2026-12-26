import assert from 'node:assert/strict'
import { ledgerReconciliation } from '../src/lib/ledger-reconciliation'
import type {Account,BalanceSnapshot,MonthlyBalanceSnapshot,Transaction} from '../src/lib/types'
const account={id:'a',mask:'1234',name:'Account A',isMargin:true,cash:0,marginBalance:120} as Account
const point=(date:string,cash:number,marginDebt:number):BalanceSnapshot=>({accountMask:'1234',date,cash,marginDebt,equity:500,capturedAt:`${date}T22:00:00Z`,source:'sync',monthEnd:true,flows:{deposits:0,withdrawals:0,dividendsInterest:0,expenses:0,available:true,reviewRequired:false}})
const open=point('2026-11-30',100,0),close=point('2026-12-31',0,120)
const snapshots:MonthlyBalanceSnapshot[]=[{accountMask:'1234',month:'2026-11',first:open,latest:open},{accountMask:'1234',month:'2026-12',first:close,latest:close}]
const row=(id:string,type:Transaction['type'],amount:number):Transaction=>({id,accountId:'a',date:'2026-12-15',type,amount,units:0,tags:[],description:id})
const result=ledgerReconciliation([account],snapshots,[row('buy','Buy',-200),row('bill','Bill Payment',-20)],'2026-12-01','2026-12-31')[0]
assert.equal(result.ledgerChange,-220)
assert.equal(result.balanceChange,-220)
assert.equal(result.difference,0,'cash spending and margin borrowing reconcile on their net funding effect')
assert.equal(result.running.at(-1)?.netCash,-120)
const unknown=ledgerReconciliation([account],snapshots,[row('pending','Other',-20),row('buy','Buy',-200)],'2026-12-01','2026-12-31')[0]
assert.equal(unknown.pendingCount,1)
assert.equal(unknown.difference,-20,'unclassified cash is surfaced as a real gap, not silently reconciled')
assert.equal(unknown.running.at(-1)?.netCash,null,'an unresolved record prevents an invented running balance')
assert.equal(ledgerReconciliation([account],snapshots.slice(0,1),[],'2026-12-01','2026-12-31')[0].ready,false,'a single observation cannot create an opening and closing balance')
console.log('Ledger reconciliation: source anchors, funding/margin math, pending cash, running balance uncertainty and missing coverage passed')

const shortAccount={...account,id:'b',mask:'234'}
const shortOpen={...open,accountMask:'234',cash:900},shortClose={...close,accountMask:'234',cash:700,marginDebt:0}
const twoAccounts=ledgerReconciliation([account,shortAccount],[...snapshots,{accountMask:'234',month:'2026-11',first:shortOpen,latest:shortOpen},{accountMask:'234',month:'2026-12',first:shortClose,latest:shortClose}],[],'2026-12-01','2026-12-31')
assert.equal(twoAccounts[0].opening?.cash,100,'an exact account mask cannot be replaced by a shorter suffix account')
assert.equal(twoAccounts[1].opening?.cash,900)
const ambiguousSnapshots=snapshots.map(s=>({...s,first:{...s.first,accountMask:'991234'},latest:{...s.latest,accountMask:'991234'}}))
assert.equal(ledgerReconciliation([account,shortAccount],ambiguousSnapshots,[],'2026-12-01','2026-12-31').every(r=>!r.ready),true,'ambiguous suffix anchors remain unavailable')
const scoped=ledgerReconciliation([account,shortAccount],ambiguousSnapshots,[],'2026-12-01','2026-12-31','a')
assert.equal(scoped.length,1)
assert.equal(scoped[0].ready,false,'selecting one account cannot remove ambiguity from the full account list')

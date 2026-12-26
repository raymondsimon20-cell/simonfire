import assert from 'node:assert/strict'
import { allocationOrders, allocationProjection, allocationPriorityReason, allocationDestinationEligible, type AllocationHolding } from '../src/lib/allocation-engine'
import type { Bucket } from '../src/lib/buckets'
import { contributionBudget } from '../src/lib/contribution-budget'
import { spendingExclusionKey } from '../src/lib/spending'
import type { Account, Transaction, Position } from '../src/lib/types'
import { balanceAllocationTargets, allocationBucketBudgets, rankAllocationHoldings, allocationUsableBudget } from '../src/lib/allocation-engine'

const normalized=balanceAllocationTargets({Growth:1,CEFs:1,'High Yield':1,Leveraged:0})!
assert.deepEqual(normalized,{Growth:33.4,CEFs:33.3,'High Yield':33.3,Leveraged:0})
assert.deepEqual(balanceAllocationTargets({Growth:40,CEFs:30,'High Yield':30,Leveraged:30},['Growth']),{Growth:40,CEFs:20,'High Yield':20,Leveraged:20})
assert.equal(balanceAllocationTargets({Growth:60,CEFs:60,'High Yield':0,Leveraged:0},['Growth','CEFs']),null,'never silently reduce locked targets')
assert.equal(balanceAllocationTargets({Growth:20,CEFs:20,'High Yield':20,Leveraged:20},['Growth','CEFs','High Yield','Leveraged']),null)
assert.deepEqual(balanceAllocationTargets({Growth:NaN,CEFs:Infinity,'High Yield':-5,Leveraged:0}),{Growth:25,CEFs:25,'High Yield':25,Leveraged:25})
const values={Growth:800,CEFs:100,'High Yield':100,Leveraged:0}
const mix={Growth:50,CEFs:25,'High Yield':25,Leveraged:0}
assert.deepEqual(allocationBucketBudgets(values,mix,200,'contribution'),{Growth:0,CEFs:100,'High Yield':100,Leveraged:0},'next dollars fill underweight buckets without selling')
assert.deepEqual(allocationBucketBudgets(values,mix,200,'rebalance'),{Growth:0,CEFs:200,'High Yield':200,Leveraged:0},'rebalance separately discloses buys needing trim proceeds')
assert.deepEqual(allocationBucketBudgets(values,{...mix,Growth:49},200,'contribution'),{Growth:0,CEFs:0,'High Yield':0,Leveraged:0},'invalid targets cannot produce buys')
assert.deepEqual(allocationBucketBudgets(values,mix,NaN,'contribution'),{Growth:0,CEFs:0,'High Yield':0,Leveraged:0})
assert.equal(allocationUsableBudget(2000,100),100,'turning off bill reserves must not bypass account spend limits')
assert.equal(allocationUsableBudget(2000,null),0,'unknown capacity cannot be called usable funding')
assert.equal(allocationUsableBudget(NaN,100),0)

const budgets = { Growth: 300, CEFs: 0, 'High Yield': 0, Leveraged: 0 }
const row = (symbol: string, value: number, price = 10, trendScore?: number): AllocationHolding => ({ symbol, name: symbol, value, price, annualIncome: value * .04, trendScore, trendSignal: trendScore == null ? undefined : trendScore >= 80 ? 'strong' : trendScore > 0 ? 'healthy' : 'weak' })
const holdings: Record<Bucket, AllocationHolding[]> = { Growth: [row('LARGE', 2000, 10, 100), row('STRONG', 500, 10, 100), row('WEAK', 500, 10, -100)], CEFs: [], 'High Yield': [], Leveraged: [] }
const plain = allocationOrders(budgets, holdings, true)
assert.equal(plain.find((r) => r.symbol === 'LARGE'), undefined, 'do not add to an oversized position')
assert.deepEqual(plain.map((r) => r.spend), [150, 150])
const tilted = allocationOrders(budgets, holdings, true, 'trend')
assert.deepEqual(tilted.map((r) => r.spend), [180, 120])
assert.equal(tilted.reduce((sum, r) => sum + r.spend, 0), 300)
const equal = allocationOrders(budgets, holdings, true, 'equal')
assert.deepEqual(equal.map((r) => r.spend), [100, 100, 100])
const capped = allocationOrders(budgets, { ...holdings, Growth: [row('STRONG', 500, 10, 100), row('WEAK', 500, 10, -100)] }, true, 'trend')
assert.deepEqual(capped.map((r) => r.spend), [150, 150], 'trend cannot push a holding above its gap')
const noSignals = { ...holdings, Growth: holdings.Growth.map(({ trendScore: _score, ...r }) => r) }
assert.deepEqual(allocationOrders(budgets, noSignals, true, 'trend').map((r) => r.spend), plain.map((r) => r.spend))
const prioritized = allocationOrders(budgets, holdings, true, 'priority')
assert.deepEqual(prioritized.map((r) => [r.symbol, r.spend]), [['STRONG', 300]], 'strong eligible holding receives budget before weak and oversized holdings')
const atCap = allocationOrders(budgets, { ...holdings, Growth: [row('STRONG', 500, 10, 100), row('WEAK', 500, 10, -100)] }, true, 'priority')
assert.deepEqual(atCap.map((r) => r.spend), [150], 'leave money unused instead of exceeding size cap or buying weak holdings')
const nextEligible = allocationOrders(budgets, { ...holdings, Growth: [row('FIRST', 1000, 10, 100), row('SECOND', 500, 10, 60), row('OVERSIZED', 1500, 10, 100)] }, true, 'priority')
assert.deepEqual(nextEligible.map((r) => [r.symbol, r.spend]), [['FIRST', 100], ['SECOND', 200]])
const ties = allocationOrders(budgets, { ...holdings, Growth: [row('B', 500, 10, 100), row('A', 500, 10, 100)] }, true, 'priority')
assert.deepEqual(ties.map((r) => [r.symbol, r.spend]), [['A', 150], ['B', 150]])
const smallBudget = allocationOrders({ ...budgets, Growth: 16 }, { ...holdings, Growth: [row('A', 500, 10, 100), row('B', 500, 10, 100), row('LOWER', 500, 1, 60), row('BIG', 2000, 10, 100)] }, true, 'priority')
assert.deepEqual(smallBudget.map((r) => [r.symbol, r.spend]), [['A', 10], ['LOWER', 6]], 'affordable rounding leftovers stay with the strongest score first')
assert.equal(allocationOrders(budgets, noSignals, true, 'priority').length, 0)
const rankedHoldings={...holdings,Growth:[row('TREND',900,10,100),row('CATCHUP',100,10,60),row('ANCHOR',2000,10,-100)]}
const trendRanked=rankAllocationHoldings(rankedHoldings,budgets,100,{Growth:100})
assert.equal(allocationOrders(budgets,trendRanked,true,'priority')[0].symbol,'TREND')
const catchupRanked=rankAllocationHoldings(rankedHoldings,budgets,100,{Growth:0})
assert.equal(allocationOrders(budgets,catchupRanked,true,'priority')[0].symbol,'CATCHUP','catch-up weight changes actual buy priority')
assert.ok(catchupRanked.Growth.every(r=>r.priorityScore!=null&&r.priorityScore>=0&&r.priorityScore<=100))
const blockedRank=rankAllocationHoldings({...rankedHoldings,Growth:rankedHoldings.Growth.map(r=>({...r,trendEligible:false}))},budgets,100,{Growth:0})
assert.equal(allocationOrders(budgets,blockedRank,true,'priority').length,0,'custom scores never bypass evidence or trend eligibility')
const unweighted=allocationOrders(budgets,trendRanked,true,'priority',{applyPriorityScores:false})
assert.deepEqual(unweighted.map(r=>[r.symbol,r.spend]),[['CATCHUP',250],['TREND',50]],'scores off splits dollars by eligible gaps rather than ranking')
assert.deepEqual(unweighted.map(r=>r.symbol).sort(),['CATCHUP','TREND'],'turning scores off keeps healthy-trend filtering')
assert.equal(allocationOrders(budgets,blockedRank,true,'priority',{applyPriorityScores:false}).length,0,'scores off cannot buy holdings blocked by stale evidence')
assert.equal(allocationOrders(budgets, { ...holdings, Growth: [{ ...row('CAUTION', 500, 10, 20), trendSignal: 'caution' }] }, true, 'priority').length, 0, 'a positive score alone does not qualify a caution signal')
const badPriorityQuote = allocationOrders(budgets, { ...holdings, Growth: [row('NOQUOTE', 500, 0, 100), row('VALID', 500, 10, 60)] }, true, 'priority')
assert.deepEqual(badPriorityQuote.map((r) => [r.symbol, r.spend]), [['VALID', 150]])
assert.match(allocationPriorityReason(row('BIG', 1000, 10, 100), 0), /At or above target/)
assert.match(allocationPriorityReason(row('MISSING', 1000), 100), /fresh.*signals needed/)
assert.match(allocationPriorityReason(row('WEAK', 1000, 10, -100), 100), /Paused: weak/)
const fractional = allocationOrders({ ...budgets, Growth: 1 }, { ...holdings, Growth: [row('FRACTION', 100, 3)] }, false)
assert.equal(fractional[0].shares, .333)
assert.ok(Math.abs(fractional[0].spend - .999) < 1e-10)
const badQuote = allocationOrders(budgets, { ...holdings, Growth: [row('NOQUOTE', 100, 0)] }, true)
assert.equal(badQuote.length, 0)
assert.equal(allocationOrders({ ...budgets, Growth: NaN }, holdings, true).length, 0)
assert.equal(allocationOrders({ ...budgets, Growth: 0, CEFs: 100 }, holdings, true).length, 0)
const p = allocationProjection(holdings, tilted)
assert.equal(p.spend, 300)
assert.equal(p.valueAfter, 3300)
assert.equal(p.addedIncome, 12)
assert.equal(p.yieldAfter, .04)
assert.equal(allocationProjection(holdings, []).valueAfter, 3000)

const restricted={...holdings,Growth:[{...row('UNREVIEWED',500,10,100),classificationConfidence:'low' as const},{...row('STRETCHED',500,10,100),trendEligible:false},row('OK',500,10,60)]}
assert.deepEqual(allocationOrders(budgets,restricted,true,'priority').map(r=>r.symbol),['OK'],'uncertain buckets and stretched signals never enter priority buys')
const concentrated=allocationOrders(budgets,{...holdings,Growth:[row('ONE',0,10,100)]},true,'priority',{maxHoldingWeightPct:20})
assert.equal(concentrated.length,0,'a single holding cannot satisfy a 20% ceiling on its own')
const conflict={...holdings,Growth:[{...row('CONFLICT',500,10,100),classificationConfidence:'low' as const},row('OK',500,10,60)]}
assert.equal(allocationOrders(budgets,conflict,true,'trend').find(r=>r.symbol==='CONFLICT')?.reason.includes('trend weight +0%'),true,'unreviewed bucket cannot gain a trend tilt')
for(const sizing of ['priority','gaps','equal','trend'] as const){
 const repeated={Growth:[row('SAME',0,10,100)],CEFs:[row('SAME',0,10,100)],'High Yield':[],Leveraged:[]}
 const same=allocationOrders({...budgets,Growth:300,CEFs:300},repeated,true,sizing,{maxHoldingWeightPct:20})
 assert.ok(same.reduce((sum,r)=>sum+r.spend,0)<=120,'ticker limit spans accounts and buckets')
}
const sparse={Growth:[row('A',2500,100,100),row('B',2500,100,100),{...row('C',2500,100,100),trendEligible:false},row('D',2500,100,100),{...row('E',2500,100,100),trendEligible:false}],CEFs:[],'High Yield':[],Leveraged:[]}
for(const whole of [true,false]){const orders=allocationOrders({...budgets,Growth:2000},sparse,whole,'priority',{maxHoldingWeightPct:20});const total=12500+orders.reduce((sum,r)=>sum+r.spend,0);for(const order of orders)assert.ok(order.value+order.spend<=total*.2+1e-8,'ceiling uses actual spending, excluding unallocated cash')}
const diversified={...holdings,Growth:['A','B','C','D','E'].map(symbol=>row(symbol,0,10,100))}
assert.equal(allocationOrders({...budgets,Growth:500},diversified,true,'priority',{maxHoldingWeightPct:20}).reduce((sum,r)=>sum+r.spend,0),500,'fully invested diversification remains possible under the cap')
assert.equal(allocationOrders({...budgets,Growth:2000},sparse,true,'priority',{maxHoldingWeightPct:20,allowedSymbols:['A']}).length,0,'AI exclusions happen before final cap validation')
const growth={id:'g',accountId:'a',symbol:'SAME',name:'Same',allocationBucket:'Growth',allocationBucketSource:'account'} as Position
const income={...growth,id:'i',accountId:'b',allocationBucket:'High Yield'} as Position
assert.equal(allocationDestinationEligible(income,'High Yield','a',[growth,income]),false,'a destination account cannot fulfill another account bucket assignment')
assert.equal(allocationDestinationEligible(income,'High Yield','b',[growth,income]),true)
assert.equal(allocationOrders(budgets,{...holdings,Growth:[{...row('NO',0,10,100),allocationAllowed:false}]},true,'equal').length,0,'account classification conflicts block every sizing mode')
// Across different budgets, rounding can leave cash but never invent funding.
for (const whole of [false, true]) for (const sizing of ['priority', 'gaps', 'equal', 'trend'] as const) {
  for (let budget = 1; budget <= 3000; budget += 37) {
    const orders = allocationOrders({ ...budgets, Growth: budget }, holdings, whole, sizing)
    assert.ok(orders.reduce((sum, r) => sum + r.spend, 0) <= budget + 1e-8)
    assert.ok(orders.every((r) => r.spend === r.shares * r.price))
    if (sizing === 'priority') assert.ok(orders.every((r) => r.value + r.spend <= (3000 + budget) / 3 + 1e-8))
  }
}
console.log('allocation tests passed: gaps, trend caps, neutral signals, rounding, budgets, and income projections')

const account: Account = { id: 'margin', broker: 'Schwab', name: 'Margin', fullName: 'Margin', mask: '1234', type: 'Margin', isMargin: true, cash: 0, marginBalance: 40000, equity: 60000, buyingPower: 50000 }
const txn = (id: string, date: string, type: Transaction['type'], amount: number): Transaction => ({ id, accountId: account.id, date, type, amount, description: id, units: 0, tags: [] })
const transactions = [
  txn('opening', '2026-06-15', 'Contribution', 5000), // Partial June excluded.
  txn('july-bills', '2026-07-10', 'Bill Payment', -9000),
  txn('july-interest', '2026-07-31', 'Interest', -400),
  txn('august-bills', '2026-08-10', 'Withdrawal', -10000),
  txn('august-fees', '2026-08-31', 'Fee', -600),
  txn('buy', '2026-07-20', 'Buy', -30000),
  txn('transfer', '2026-07-20', 'Transfer', -12000),
  txn('tax', '2026-07-20', 'Tax Withholding', -700),
  txn('current', '2026-09-10', 'Bill Payment', -50000),
  { ...txn('another-account', '2026-07-10', 'Bill Payment', -99999), accountId: 'other' },
]
const budget = contributionBudget(account, 100000, transactions, '2026-09-21')
assert.equal(budget.spending?.monthlyAverage, 10000)
assert.equal(budget.spending?.months, 2)
assert.equal(budget.reviewRows.length, 1)
assert.equal(budget.current?.maxOrderSpend, 20000)
assert.equal(budget.reserved?.maxOrderSpend, 0, 'cash withdrawals use twice the purchase headroom at a 50% equity floor')
assert.equal(budget.reserved?.projectedUsage(0), .5)
const exclusion = contributionBudget(account, 100000, transactions, '2026-09-21', [spendingExclusionKey(transactions[3])])
assert.equal(exclusion.spending?.monthlyAverage, 5000)
assert.equal(exclusion.reserved?.maxOrderSpend, 10000)
assert.equal(contributionBudget(account, 100000, transactions.map((t) => t.id === 'august-bills' ? { ...t, type: 'Transfer' as const } : t), '2026-09-21').spending?.monthlyAverage, 5000)
const cashAccount = { ...account, isMargin: false, cash: 15000, marginBalance: 0, equity: 115000 }
assert.equal(contributionBudget(cashAccount, 100000, transactions, '2026-09-21').reserved?.maxOrderSpend, 5000)
const withCash = { ...account, cash: 5000, equity: 65000 }
const cashBudget = contributionBudget(withCash, 100000, transactions, '2026-09-21')
assert.equal(cashBudget.reserved?.maxOrderSpend, 10000)
assert.equal(cashBudget.reserved?.projectedUsage(10000), .5)
assert.equal(contributionBudget(account, 100000, [], '2026-09-21').reserved, null)
assert.equal(contributionBudget(account, 100000, [transactions[8]], '2026-09-21').reserved, null)
assert.equal(contributionBudget({ ...account, buyingPower: 12000 }, 100000, transactions, '2026-09-21', [spendingExclusionKey(transactions[3])]).reserved?.maxOrderSpend, 7000)
console.log('expense budgeting passed: completed months, account scope, exclusions, reclassification, cash and margin reserves')

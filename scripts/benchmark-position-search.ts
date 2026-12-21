import {performance} from 'node:perf_hooks'
import {positionMetrics} from '../src/lib/calc'
import type {Position,Transaction} from '../src/lib/types'
// Synthetic local workload. This measures repeated filter calculations, not
// network speed or an end-to-end browser performance score.
const positions=Array.from({length:160},(_,i)=>({id:`p${i}`,accountId:'demo',symbol:`DEMO${i}`,name:`Synthetic holding ${i}`,shares:10,lastPrice:100,prevClose:99,avgCost:90,dividendsReceived:0} satisfies Position))
const transactions=Array.from({length:12000},(_,i)=>({id:`t${i}`,accountId:'demo',symbol:`DEMO${i%160}`,date:'2026-12-01',type:'Dividend',description:'Synthetic income',amount:5,tags:[]} as unknown as Transaction))
const queries=Array.from({length:30},(_,i)=>`DEMO${i}`)
let checksum=0
function old(){for(const q of queries){const rows=positions.map(p=>({p,m:positionMetrics(p,transactions)})).filter(r=>r.p.symbol.includes(q));checksum+=rows.reduce((n,r)=>n+r.m.totalReturn,0)}}
function current(){const rows=positions.map(p=>({p,m:positionMetrics(p,transactions)}));for(const q of queries)checksum+=rows.filter(r=>r.p.symbol.includes(q)).reduce((n,r)=>n+r.m.totalReturn,0)}
old();current()
const measure=(fn:()=>void)=>{const values=[];for(let i=0;i<5;i++){const start=performance.now();fn();values.push(performance.now()-start)}return values.sort((a,b)=>a-b)[2]}
const before=measure(old),after=measure(current)
console.log(JSON.stringify({syntheticHoldings:positions.length,syntheticTransactions:transactions.length,filterChanges:queries.length,previousMedianMs:+before.toFixed(2),currentMedianMs:+after.toFixed(2),calculationSpeedup:+(before/after).toFixed(1),checksum},null,2))

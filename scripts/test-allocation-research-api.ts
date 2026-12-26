import assert from 'node:assert/strict'
import {handleAllocationResearch} from '../netlify/functions/lib/allocation-research-handler'
const now=Date.parse('2026-10-15T18:00:00Z')
let reads=0
const deps={now:()=>now,quote:async()=>{reads++;return {name:'Vanguard S&P 500 ETF',price:100,asOf:'2026-10-14',delayed:false}},history:async()=>new Map(Array.from({length:400},(_,i)=>[new Date(now-(400-i)*86400000).toISOString().slice(0,10),80+i*.05]))}
async function main(){
 assert.equal((await handleAllocationResearch(new Request('https://local/?symbol=VOO',{method:'POST'}),deps)).status,405)
 assert.equal((await handleAllocationResearch(new Request('https://local/?symbol=VOO,AAPL'),deps)).status,400)
 assert.equal(reads,0,'invalid requests must not call market data')
 const response=await handleAllocationResearch(new Request('https://local/?symbol=voo'),deps)
 assert.equal(response.status,200)
 const body=await response.json()
 assert.equal(body.candidate.symbol,'VOO');assert.equal(body.candidate.snapshot.history,400)
 assert.ok(body.candidate.snapshot.sma200>0);assert.equal(body.candidate.snapshot.risk.return12m!=null,true)
 assert.equal(body.candidate.totalReturn,undefined,'Schwab price candles cannot become distribution-adjusted total returns')
 assert.equal((await handleAllocationResearch(new Request('https://local/?symbol=VOO'),{...deps,quote:async()=>null})).status,404)
 console.log('allocation research API: method/symbol bounds, quote absence, daily trend and price-only labeling passed')
}
void main().catch(e=>{console.error(e);process.exitCode=1})

import { strict as assert } from 'node:assert'
import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import { runProtectionRequest, type ProtectionAnalysisRequest, type ProtectionWorkerResponse } from '../src/workers/protection-analysis.worker'
import { rankPortfolioProtection, protectionChoice, buildProtectionOrderDraft, type ProtectionInput } from '../src/lib/portfolio-protection'
import type { Position } from '../src/lib/types'

async function main() {
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0,10)
  const expiration = new Date(now+120*86400000).toISOString().slice(0,10)
  const date = expiration.slice(2).replaceAll('-','')
  const quotes = [400,450,500].map(strike=>({symbol:`QQQ ${date}P${String(strike*1000).padStart(8,'0')}`,expiration,strike,ask:15,bid:14,multiplier:100,quoteTime:now}))
  const input: ProtectionInput = {
    positions: [{id:'stock',accountId:'a',symbol:'TEST',shares:1000,lastPrice:100} as Position],
    risks: {'a|TEST':{beta:1.5,correlation:.8,source:'History',maintenancePct:50,maintenanceSource:'Broker'}},
    gross:100000,debt:40000,qqqPrice:500,today,horizonDays:90,ratePct:8,feePerContract:.65,budget:20000,maxContracts:4,
    quotes,quoteFetchedAt:new Date(now).toISOString(),now,delayed:false,
    survivalSettings:{optionMaintenance:'zero',maintenanceCushion:0},broker:{optionMaintenanceVerified:true},riskAcknowledged:true,limitOverride:true,
  }
  const request: ProtectionAnalysisRequest = {input,selected:'',manualSymbol:quotes[1].symbol,manualContracts:2,orderMode:'on-demand',accountId:'a',balancesConfirmed:true,balanceFetchedAt:new Date(now).toISOString(),snapshot:false}
  const selection = {symbol:request.manualSymbol,contracts:2}
  const evaluated = await runProtectionRequest({id:1,kind:'analysis',request})
  assert.ok(evaluated.result)
  assert.deepEqual(evaluated.result.ranking,rankPortfolioProtection(input),'worker model must match the unmodified engine')
  assert.deepEqual(evaluated.result.manualCandidate,protectionChoice(input,selection),'manual comparison must match engine')
  assert.deepEqual(evaluated.result.draft,buildProtectionOrderDraft({...input,now:Date.now()},selection,'a',true,'on-demand'))
  // A quote refresh removes the cached manual contract. The selected model
  // quote is deliberately not the first available quote, so a dropdown-style
  // first-quote fallback would disagree with the actual comparison and ticket.
  const refreshedRequest: ProtectionAnalysisRequest = {
    ...request,
    input:{...input,quotes:[quotes[0],quotes[2]]},
    selected:`${quotes[2].symbol}|2`,
    manualSymbol:quotes[1].symbol,
  }
  const refreshed = await runProtectionRequest({id:7,kind:'analysis',request:refreshedRequest})
  assert.ok(refreshed.result)
  const resolvedSelection = {symbol:quotes[2].symbol,contracts:request.manualContracts}
  assert.notEqual(resolvedSelection.symbol,refreshedRequest.input.quotes[0].symbol,'fixture must distinguish model fallback from first available quote')
  assert.deepEqual(refreshed.result.manualSelection,resolvedSelection,'removed cached contract must resolve to the selected model quote')
  assert.ok(refreshed.result.manualCandidate)
  assert.equal(refreshed.result.manualCandidate.quote.symbol,resolvedSelection.symbol)
  assert.equal(refreshed.result.manualCandidate.contracts,resolvedSelection.contracts)
  assert.ok(refreshed.result.draft,'resolved comparison must produce an actionable review draft')
  assert.equal(refreshed.result.draft.optionSymbol,resolvedSelection.symbol)
  assert.equal(refreshed.result.draft.contracts,resolvedSelection.contracts)
  const prepared = await runProtectionRequest({id:8,kind:'draft',request:refreshedRequest,selection:refreshed.result.manualSelection!,mode:'on-demand'})
  assert.ok(prepared.draft)
  assert.equal(prepared.draft.optionSymbol,refreshed.result.manualCandidate.quote.symbol,'click-time draft must use the resolved comparison, not the vanished contract or first quote')
  assert.equal(prepared.draft.contracts,refreshed.result.manualCandidate.contracts)
  console.log('Protection quote-refresh dangling manual selection regression passed')
  const stale = await runProtectionRequest({id:2,kind:'draft',request:{...request,balanceFetchedAt:new Date(now-300001).toISOString()},selection,mode:'on-demand'})
  assert.equal(stale.draft,null,'a delayed click cannot use expired balances')
  const unconfirmed = await runProtectionRequest({id:3,kind:'draft',request:{...request,balancesConfirmed:false},selection,mode:'on-demand'})
  assert.equal(unconfirmed.draft,null)
  let stages = 0
  const cancelled = await runProtectionRequest({id:4,kind:'analysis',request},async()=>{stages++},()=>stages>=2)
  assert.equal(cancelled.cancelled,true,'fallback must abandon superseded work between engine calls')
  assert.equal(cancelled.result,undefined)
  const bad = await runProtectionRequest({id:5,kind:'analysis',request:{...request,input:{...input,horizonDays:50000}}})
  assert.match(bad.error??'',/horizon/,'engine failure must be a recoverable response')

  // Real separate-thread message transport and main-thread responsiveness, using
  // a larger synthetic fixture. This is a timing report, not a flaky speed assertion.
  const benchmark = {...request,orderMode:'model' as const,input:{...input,maxContracts:12,quotes:[350,375,400,425,450,475,500,525].map(strike=>({...quotes[0],strike,symbol:`QQQ ${date}P${String(strike*1000).padStart(8,'0')}`}))}}
  let started = performance.now()
  rankPortfolioProtection(benchmark.input)
  const blockingMs = performance.now()-started
  const worker = new Worker(`
    const {parentPort,workerData} = require('node:worker_threads');
    global.self = {postMessage: value => parentPort.postMessage(value)};
    require(workerData);
    parentPort.on('message',data=>self.onmessage({data}));
  `,{eval:true,workerData:join(__dirname,'../src/workers/protection-analysis.worker.js')})
  let ticks=0,maxDelay=0,last=performance.now()
  const heartbeat=setInterval(()=>{const at=performance.now();maxDelay=Math.max(maxDelay,at-last);last=at;ticks++},5)
  started=performance.now()
  try {
    const response = await new Promise<ProtectionWorkerResponse>((resolve,reject)=>{
      worker.once('message',resolve)
      worker.once('error',reject)
      worker.postMessage({id:6,kind:'analysis',request:benchmark})
    })
    assert.ok(response.result)
    assert.equal(response.id,6)
    console.log(`Synthetic 8-quote/12-contract analysis: synchronous rank ${blockingMs.toFixed(1)}ms; worker round trip ${(performance.now()-started).toFixed(1)}ms; main-thread heartbeat ${ticks} ticks, largest gap ${maxDelay.toFixed(1)}ms`)
  } finally { clearInterval(heartbeat); await worker.terminate() }
  console.log('Protection worker equivalence, draft gates, fallback cancellation and error handling passed')
}
main().catch(error=>{console.error(error);process.exitCode=1})

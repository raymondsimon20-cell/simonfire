import assert from 'node:assert/strict'
import { normalizeFactorWeights, scoreAllocationFactors, validateEvidence, importAllocationEvidence, distributionAdjustedReturn, navDiscount } from '../src/lib/allocation-evidence'
import { filterAllocationUniverse, validateFilterGroup } from '../src/lib/allocation-filters'
import { candidateHolding, validateResearchCandidate } from '../src/lib/allocation-research'
const now=Date.parse('2026-10-15T18:00:00Z')
const weights=normalizeFactorWeights({sma:2,totalReturn:2,income:2,nav:2,maintenance:2,catchUp:2})
assert.ok(Math.abs(Object.values(weights).reduce((s,v)=>s+v,0)-100)<1e-9)
assert.deepEqual(normalizeFactorWeights({sma:NaN,totalReturn:-1}),normalizeFactorWeights({}))
assert.equal(distributionAdjustedReturn(100,90,[5,5]),0,'cash-distribution return must include price loss')
assert.equal(navDiscount(9,10),.1)
const record={symbol:'CLM',metric:'return24m',value:.1,asOf:'2026-10-14',startDate:'2024-10-14',source:'https://issuer.example/report',sourceKind:'issuer',method:'market-total-return-annualized',provenance:'user'}
const valid=validateEvidence(record,now)
assert.ok(Math.abs(valid.value-.21)<1e-10,'24-month annualized returns must compound into cumulative returns')
assert.equal(valid.provenance,'user')
assert.throws(()=>validateEvidence({...record,startDate:'2025-10-14'},now),/period/i)
assert.throws(()=>validateEvidence({...record,asOf:'2026-10-16'},now),/date/i)
assert.throws(()=>validateEvidence({...record,source:'trust me'},now),/source/i)
assert.throws(()=>validateEvidence({...record,value:NaN},now),/value/i)
assert.throws(()=>validateEvidence({...record,metric:'maintenance',value:.3,sourceKind:'issuer',accountId:'a'},now),/broker/i)
assert.equal(importAllocationEvidence(JSON.stringify([{...record,provenance:'provider'}]),now)[0].provenance,'user','imports cannot grant provider verification')
const scored=scoreAllocationFactors({symbol:'CLM',bucket:'CEFs',price:9,sma:10,smaFresh:true,catchUp:50,evidence:[valid],accountId:'a',now},weights,'return24m')
assert.ok(scored.score>=0&&scored.score<=100)
assert.equal(scored.factors.totalReturn.status,'user')
assert.equal(scored.factors.nav.status,'unavailable')
assert.equal(scored.factors.nav.score,null,'absent evidence never receives invented midpoint points')
const stale=scoreAllocationFactors({symbol:'CLM',bucket:'CEFs',price:9,sma:10,smaFresh:false,catchUp:50,evidence:[{...valid,asOf:'2025-10-14',startDate:'2023-10-14'}],accountId:'a',now},weights,'return24m')
assert.equal(stale.factors.totalReturn.status,'stale')
assert.equal(stale.factors.totalReturn.score,null)
assert.equal(stale.factors.sma.score,null)
const maintenance=validateEvidence({symbol:'CLM',metric:'maintenance',value:.3,asOf:'2026-10-14',source:'document: Schwab requirement screen',sourceKind:'broker',accountId:'a',method:'broker-requirement',provenance:'user'},now)
const wrongAccount=scoreAllocationFactors({symbol:'CLM',bucket:'CEFs',price:9,sma:null,smaFresh:false,catchUp:0,evidence:[maintenance],accountId:'b',now},weights)
assert.equal(wrongAccount.factors.maintenance.score,null)
assert.throws(()=>validateFilterGroup({name:'bad',include:[],exclude:[],minScore:101,focusCount:2,maxWeightPct:20}),/score/i)
const group=validateFilterGroup({name:'Income',include:['clm','CLM'],exclude:['CRF'],minScore:40,focusCount:1,maxWeightPct:15})
assert.deepEqual(group.include,['CLM'])
const rows=[{symbol:'CLM',priorityScore:60},{symbol:'CRF',priorityScore:99},{symbol:'GOF',priorityScore:80}]
assert.deepEqual(filterAllocationUniverse(rows,group).map(r=>r.symbol),['CLM'])
const candidate={symbol:'VOO',name:'Vanguard S&P 500 ETF',accountId:'a',bucket:'Growth',classificationConfirmed:true,price:100,quoteAsOf:'2026-10-14',fetchedAt:'2026-10-15T17:00:00Z',source:'Schwab',snapshot:{symbol:'VOO',price:100,sma50:99,sma100:98,sma200:97,history:252,asOf:'2026-10-14'}}
const c=validateResearchCandidate(candidate,now)
assert.equal(candidateHolding(c,'a',[],now)?.value,0,'unheld candidates have zero current assets')
assert.equal(candidateHolding(c,'b',[],now),null,'candidate cannot leak across destination accounts')
assert.equal(candidateHolding(c,'a',[{symbol:'voo'}],now),null,'existing ticker aliases are not duplicated')
assert.equal(candidateHolding({...c,classificationConfirmed:false},'a',[],now),null)
assert.equal(candidateHolding({...c,quoteAsOf:'2026-08-01'},'a',[],now),null,'stale candidates never enter any calculator mode')
assert.throws(()=>validateResearchCandidate({...candidate,price:Infinity},now),/quote/i)
console.log('allocation research: evidence arithmetic, provenance, staleness, weights, filters, candidate boundaries passed')
const shareClass=validateResearchCandidate({...candidate,symbol:'BRK/B',snapshot:{...candidate.snapshot,symbol:'BRKB'}},now)
assert.equal(shareClass.symbol,'BRK.B','preserve tradable share class symbols instead of using dedupe keys')
assert.equal(candidateHolding(shareClass,'a',[{symbol:'BRKB'}],now),null)
const completeEvidence=[
 validateEvidence({symbol:'CLM',metric:'return12m',value:.25,asOf:'2026-10-14',startDate:'2025-10-14',source:'https://issuer.example/report',sourceKind:'issuer',method:'market-total-return-cumulative',provenance:'user'},now),
 validateEvidence({symbol:'CLM',metric:'incomeYield',value:.15,yieldBasis:'market-price',asOf:'2026-10-14',source:'https://issuer.example/report',sourceKind:'issuer',method:'distribution-rate',provenance:'user'},now),
 validateEvidence({symbol:'CLM',metric:'navDiscount',value:0,nav:10,marketPrice:9,asOf:'2026-10-14',source:'https://issuer.example/report',sourceKind:'issuer',method:'nav-price-pair',provenance:'user'},now),maintenance,
]
const complete=scoreAllocationFactors({symbol:'CLM',bucket:'CEFs',price:9,sma:10,smaFresh:true,catchUp:50,evidence:completeEvidence,accountId:'a',now},weights)
assert.equal(complete.coverage,100)
assert.equal(complete.score,65.8,'six independently sourced/calculated factors use the full normalized denominator')
assert.equal(complete.factors.nav.value,.1)
assert.equal(complete.factors.maintenance.score,70,'lower verified/documented broker requirements rank higher')
assert.throws(()=>validateEvidence({...completeEvidence[1],yieldBasis:'nav'},now),/market.price/i)
assert.equal(filterAllocationUniverse(rows,{...group,include:[],exclude:[],focusCount:2}).length,2)
assert.throws(()=>validateFilterGroup({...group,focusCount:21}),/focus/i)
assert.throws(()=>validateFilterGroup({...group,maxWeightPct:0}),/limit/i)
assert.throws(()=>importAllocationEvidence(JSON.stringify([record,record]),now),/duplicate/i)
assert.equal(scoreAllocationFactors({symbol:'CLM',bucket:'CEFs',price:9,sma:10,smaFresh:true,catchUp:NaN,evidence:[],accountId:'a',now},weights).factors.catchUp.score,0,'nonfinite catch-up cannot produce a NaN score')

// New candidates must fit the existing AI contract without fabricated shares or
// leaking account identifiers; insufficient price-risk history stays ineligible.
import {researchAiCandidate} from '../src/lib/allocation-research'
import {buildAllocationEvidence,validateAllocationEvidence} from '../src/lib/ai-allocation'
const candidateRow=candidateHolding(c,'a',[],now)!
const incompleteAi=researchAiCandidate(c,candidateRow,1,'2026-10-15')
assert.equal(incompleteAi.weight,0)
assert.equal(incompleteAi.eligible,false)
assert.equal('accountId' in incompleteAi,false)
const researched={...c,snapshot:{...c.snapshot!,risk:{asOf:'2026-10-14',observations:252,return3m:.02,return6m:.05,return12m:.1,annualizedVolatility:.2,maxDrawdown:-.1,largeMoveWarning:false}}}
const candidateAi=researchAiCandidate(researched,{...candidateRow,trendEligible:true,trendConfidence:'high',trendSignal:'healthy',trendScore:60},1,'2026-10-15')
const aiBase=buildAllocationEvidence([],undefined,{Growth:100,CEFs:0,'High Yield':0,Leveraged:0},100,'2026-10-15','sample',null,undefined,now)
assert.equal(validateAllocationEvidence({...aiBase,candidates:[candidateAi]}).candidates[0].eligible,true)
assert.equal(aiBase.longExposure,0)

import {strict as a} from 'node:assert'
import {holdingInsight,buildInsights} from '../src/lib/insights'
import type {Position,SmaSnapshot} from '../src/lib/types'
const p={symbol:'TEST',name:'Test',accountId:'a',shares:10,lastPrice:110} as Position
const snapshot={symbol:'TEST',price:110,sma50:105,sma100:100,sma200:95,history:260,asOf:'2026-12-24',momentum1m:.03,momentum3m:.12,momentum6m:.2,sma50Slope20:.02,sma200Slope20:.01,rsi14:60,drawdownFromHigh:-.03} as SmaSnapshot
const options={generatedAt:'2026-12-24T20:00:00Z',now:Date.parse('2026-12-25T12:00:00Z')}
const healthy=holdingInsight(p,snapshot,options)!
a.equal(healthy.buyEligible,true);a.equal(healthy.confidence,'high')
a.ok(healthy.score>holdingInsight(p,{...snapshot,momentum3m:-.2,momentum6m:-.3},options)!.score,'momentum changes scores even when moving average signs match')
a.equal(holdingInsight(p,{...snapshot,sma200:null,history:70},options)!.buyEligible,false,'short history never creates an Add signal')
a.equal(holdingInsight(p,{...snapshot,asOf:'2026-11-01'},options)!.fresh,false,'new sync cannot freshen old price history')
a.equal(holdingInsight(p,{...snapshot,asOf:'2027-01-01'},options)!.buyEligible,false,'future evidence cannot qualify')
a.equal(holdingInsight(p,{...snapshot,price:150,rsi14:90},options)!.action,'Watch','extended prices are not chased automatically')
a.equal(holdingInsight(p,{...snapshot,sma50:Infinity},options)!.buyEligible,false)
a.equal(holdingInsight(p,{...snapshot,price:-1},options)!.buyEligible,false)
const flat=holdingInsight(p,{...snapshot,price:100,sma50:100,sma100:100,sma200:100,momentum1m:0,momentum3m:0,momentum6m:0,sma50Slope20:0,sma200Slope20:0},options)!
a.notEqual(flat.signal,'strong','flat averages do not imply a strong uptrend')
a.equal(buildInsights([p],{TEST:snapshot},options)[0].action,'Watch','an unreviewed bucket cannot display an Add recommendation')
a.equal(holdingInsight(p,{...snapshot,asOf:'2026-12-25'},{generatedAt:'2026-12-26T01:00:00Z',now:Date.parse('2026-12-26T01:05:00Z')})!.fresh,true,'fresh trend survives UTC midnight')
console.log('Trend signals: momentum, confidence, short history, stale/future history, stretched prices, invalid numbers and flat markets passed')

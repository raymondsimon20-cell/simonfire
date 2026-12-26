import assert from 'node:assert/strict'
import { BUCKETS, bucketClassification, bucketOf, bucketStats, type Bucket } from '../src/lib/buckets'
import { applyPositionBuckets } from '../src/lib/position-buckets'
import type { Position } from '../src/lib/types'
import { holdingReference } from '../src/lib/holding-reference'

const position = (values: Partial<Position> = {}): Position => ({
  id: 'holding', accountId: 'one', symbol: 'UNKNOWN', name: 'Unrecognized holding',
  shares: 10, lastPrice: 10, avgCost: 10, prevClose: 10, dividendsReceived: 0, ...values,
})
const classify = bucketClassification
const failures: string[] = []
function check(name: string, test: () => void) {
  try { test(); console.log('PASS', name) }
  catch (error) { failures.push(name); console.error('FAIL', name, error) }
}

check('reference holdings receive a bucket even when Schwab descriptions are abbreviated', () => {
  for(const symbol of ['BRK.B','BRK/B','BRKB']) assert.equal(holdingReference(symbol)?.bucket,'Growth','Berkshire aliases retain reference evidence')
  for (const [symbol, bucket] of [['UTG','CEFs'],['MLPI','High Yield'],['XPAY','High Yield'],['BITX','Leveraged']] as const) {
    const detail=classify(position({symbol,name:symbol}))
    assert.equal(detail.bucket,bucket,symbol)
    assert.equal(detail.confidence,'high')
  }
  const leveragedIncome=classify(position({symbol:'BRKW',name:'Roundhill BRK.B WeeklyPay ETF'}))
  assert.equal(leveragedIncome.bucket,'High Yield','cash-flow role and embedded leverage are separate')
  assert.ok(leveragedIncome.riskFlags.includes('leveraged'))
  assert.equal(classify(position({symbol:'BITX',allocationBucket:'Growth'})).bucket,'Growth','manual choices still win')
})

check('known leveraged and inverse tickers are not ordinary Growth', () => {
  for (const symbol of ['HIBL', ' fngd ', 'TQQQ', 'DOG']) {
    const p = position({ symbol })
    assert.equal(bucketOf(p), 'Leveraged', symbol)
    const detail = classify(p)
    assert.equal(detail.bucket, bucketOf(p))
    assert.equal(detail.confidence, 'high')
    assert.ok(detail.reason.trim().length > 0)
  }
  assert.ok(classify(position({ symbol: 'FNGD' })).riskFlags.includes('inverse'))
  assert.ok(classify(position({ symbol: 'HIBL' })).riskFlags.includes('leveraged'))
})

check('unmapped fund names recognize leverage, inverse and covered-call strategies', () => {
  const cases: [string, Bucket, string][] = [
    ['Acme Daily 2x Long ETF', 'Leveraged', 'leveraged'],
    ['Acme Daily 1.5X Bull ETF', 'Leveraged', 'leveraged'],
    ['Acme Daily 3× Shares', 'Leveraged', 'leveraged'],
    ['Acme Daily 200% Exposure ETF', 'Leveraged', 'leveraged'],
    ['Acme Inverse Nasdaq ETF', 'Leveraged', 'inverse'],
    ['Acme Daily -1x ETF', 'Leveraged', 'inverse'],
    ['Acme Daily −2X ETF', 'Leveraged', 'inverse'],
    ['ProShares UltraShort S&P500 ETF', 'Leveraged', 'inverse'],
    ['ProShares UltraPro Short QQQ ETF', 'Leveraged', 'inverse'],
    ['ProShares Ultra S&P500 ETF', 'Leveraged', 'leveraged'],
    ['ProShares Short S&P500 ETF', 'Leveraged', 'inverse'],
    ['Acme Daily S&P 500 Bear 1x ETF', 'Leveraged', 'inverse'],
    ['Acme Daily (-1X) ETF', 'Leveraged', 'inverse'],
    ['Acme Daily -100% ETF', 'Leveraged', 'inverse'],
    ['Acme Nasdaq Covered-Call ETF', 'High Yield', 'covered-call'],
    ['Acme Nasdaq Covered Call ETF', 'High Yield', 'covered-call'],
    ['Acme Nasdaq Buy-Write Income Fund', 'High Yield', 'covered-call'],
    ['Acme Option Income ETF', 'High Yield', 'covered-call'],
    ['Acme 2x Covered Call ETF', 'Leveraged', 'covered-call'],
  ]
  for (const [name, bucket, flag] of cases) {
    const p = position({ name })
    const detail = classify(p)
    assert.equal(bucketOf(p), bucket, name)
    assert.equal(detail.bucket, bucket, name)
    assert.equal(detail.method, 'Name heuristic')
    assert.equal(detail.confidence, 'medium')
    assert.ok(detail.riskFlags.includes(flag), name)
    assert.ok(detail.reason.trim())
  }
})

check('unknown fallback is low confidence and ordinary short-duration funds stay Growth', () => {
  for (const name of ['Acme Growth Company', 'Acme Short Term Bond ETF', 'Acme Ultra Short Duration Bond ETF']) {
    const detail = classify(position({ name }))
    assert.equal(detail.bucket, 'Growth', name)
    assert.equal(detail.method, 'Growth fallback')
    assert.equal(detail.confidence, 'low')
    assert.ok(detail.reason.trim())
    assert.deepEqual(detail.riskFlags, [])
  }
  assert.equal(classify(position({ symbol: 'QQQ' })).confidence, 'high')
  assert.equal(classify(position({ name: 'Acme Closed-End Income Fund' })).bucket, 'CEFs')
  for (const symbol of ['O', 'KMLM', 'TOPW']) assert.ok(!classify(position({ symbol })).riskFlags.includes('covered-call'), 'the income bucket alone is not evidence of covered calls')
})

check('manual and shared overrides win without erasing instrument risk flags', () => {
  for (const allocationBucket of BUCKETS) {
    for (const allocationBucketSource of ['account', 'shared'] as const) {
      const p = position({ symbol: 'FNGD', allocationBucket, allocationBucketSource })
      const detail = classify(p)
      assert.equal(detail.bucket, allocationBucket)
      assert.equal(bucketOf(p), allocationBucket)
      assert.equal(detail.method, allocationBucketSource === 'shared' ? 'Shared ticker override' : 'Manual override')
      assert.equal(detail.confidence, 'high')
      assert.ok(detail.reason.trim())
      assert.ok(detail.riskFlags.includes('inverse'))
    }
  }
})

check('options inherit underlying classification and always disclose protection exposure', () => {
  for (const underlying of ['QQQ', 'TQQQ', 'JEPQ', 'UNKNOWN']) {
    const p = position({ symbol: `${underlying} 270115P00500000`, name: 'Covered Call 3x', isOption: true, optionType: 'Put', underlying })
    const detail = classify(p)
    assert.equal(detail.bucket, bucketOf(position({ symbol: underlying })))
    assert.ok(detail.riskFlags.includes('protection'))
    assert.ok(detail.reason.includes(underlying))
    assert.equal(detail.confidence, underlying === 'UNKNOWN' ? 'low' : 'high')
  }
  const overridden = classify(position({ isOption: true, optionType:'Put', underlying: 'TQQQ', allocationBucket: 'CEFs' }))
  assert.equal(overridden.bucket, 'CEFs')
  assert.ok(overridden.riskFlags.includes('protection'))
  assert.ok(overridden.riskFlags.includes('leveraged'))
})

check('calls and short puts are not mislabeled protective insurance',()=>{assert.ok(classify(position({isOption:true,optionType:'Call'})).riskFlags.includes('option exposure'));assert.ok(!classify(position({isOption:true,optionType:'Put',shares:-1})).riskFlags.includes('protection'))})

check('saved overrides reject invalid values without losing valid account choices', () => {
  const rows = [position({ allocationBucket: 'CEFs', allocationBucketSource: 'account' }), position({ id: 'two', accountId: 'two' }), position({ id: 'three', accountId: 'three' })]
  const overrides = { 'one|UNKNOWN': 'not-a-bucket', 'two| unknown ': 'High Yield', 'three|UNKNOWN': null } as unknown as Record<string, Bucket>
  applyPositionBuckets(rows, overrides)
  assert.equal(rows[0].allocationBucket, 'CEFs', 'invalid saved entry cannot wipe a valid manual choice')
  assert.equal(rows[0].allocationBucketSource, 'account')
  assert.equal(rows[1].allocationBucket, 'High Yield')
  assert.ok(rows.every(p => !p.allocationBucket || BUCKETS.includes(p.allocationBucket)))
  const invalid = position({ allocationBucket: 'bad' as Bucket })
  assert.equal(bucketOf(invalid), 'Growth', 'runtime-invalid position buckets must not index nonexistent stats')
  applyPositionBuckets([invalid], { 'one|UNKNOWN': '__proto__' as Bucket, 'bad-key': 'Growth', 'one|': 'Leveraged' })
  assert.equal(invalid.allocationBucket, undefined)
  applyPositionBuckets(rows, null as unknown as Record<string, Bucket>)
  assert.equal(rows[0].allocationBucket, 'CEFs', 'a malformed saved container cannot clear manual choices')
  assert.equal(rows[1].allocationBucket, 'High Yield')
})

check('account-specific precedence and conflict handling stay compatible with account sync', () => {
  const rows = ['one', 'two', 'three'].map(accountId => position({ accountId }))
  applyPositionBuckets(rows, { 'one|UNKNOWN': 'High Yield' })
  assert.ok(rows.every(p => p.allocationBucket === 'High Yield'))
  assert.equal(rows[1].allocationBucketSource, 'shared')
  applyPositionBuckets(rows, { 'one|UNKNOWN': 'High Yield', 'two|UNKNOWN': 'Growth' })
  assert.equal(rows[0].allocationBucket, 'High Yield')
  assert.equal(rows[1].allocationBucket, 'Growth')
  assert.equal(rows[2].allocationBucket, undefined)
  assert.equal(rows[2].allocationBucketSource, undefined)
})

check('income for a shared ticker is divided by positive value across bucket overrides', () => {
  const rows = [
    position({ symbol: 'PAY', shares: 10, lastPrice: 10, annualDividend: 2, allocationBucket: 'Growth' }),
    position({ accountId: 'two', symbol: 'pay', shares: 30, lastPrice: 10, annualDividend: 2, allocationBucket: 'High Yield' }),
    position({ accountId: 'three', symbol: 'PAY', shares: 5, lastPrice: 0, annualDividend: 2, allocationBucket: 'CEFs' }),
    position({ symbol: 'PAY', shares: 1, lastPrice: 100, isOption: true, allocationBucket: 'Leveraged' }),
  ]
  for (const positions of [rows, [...rows].reverse()]) {
    const result = bucketStats(positions, [])
    // dividendStats projects $2 on all 45 positive equity shares, including
    // the unpriced lot. Attribute that $90 only across $100/$300 positive value.
    assert.equal(result.buckets.Growth.runRateIncome, 22.5)
    assert.equal(result.buckets['High Yield'].runRateIncome, 67.5)
    assert.equal(result.buckets.CEFs.runRateIncome, 0)
    assert.equal(result.buckets.Leveraged.runRateIncome, 0)
    assert.equal(result.buckets.Growth.yieldValue, 100)
    assert.equal(result.buckets['High Yield'].yieldValue, 300)
    assert.equal(result.buckets.Leveraged.yieldValue, 0)
    assert.equal(result.blendedYield, .225)
    assert.equal(result.total, 500)
  }
  const unequalPrices = bucketStats([position({ symbol: 'PAY', shares: 10, lastPrice: 10, annualDividend: 2, allocationBucket: 'Growth' }), position({ symbol: 'PAY', shares: 10, lastPrice: 30, annualDividend: 2, allocationBucket: 'CEFs' })], [])
  assert.equal(unequalPrices.buckets.Growth.runRateIncome, 10, 'allocate by value, not share count')
  assert.equal(unequalPrices.buckets.CEFs.runRateIncome, 30)
  assert.deepEqual(bucketStats([], []).total, 0)
})

check('historical income is conserved across accounts without giving shorts or options a share', () => {
  const rows = [
    position({ symbol: 'PAY', shares: 10, allocationBucket: 'Growth' }),
    position({ accountId: 'two', symbol: 'PAY', shares: 30, allocationBucket: 'CEFs' }),
    position({ accountId: 'short', symbol: 'PAY', shares: -10, allocationBucket: 'Leveraged' }),
    position({ symbol: 'PAY', shares: 3, lastPrice: 100, isOption: true, allocationBucket: 'High Yield' }),
  ]
  const date = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  const result = bucketStats(rows, [{ id: 'payment', accountId: 'one', date, type: 'Dividend', symbol: 'pay', amount: 30, units: 0, description: 'Distribution', tags: [] }])
  // $30 / ten account-one shares = $3 per share × 40 current long shares.
  assert.equal(result.buckets.Growth.runRateIncome, 30)
  assert.equal(result.buckets.CEFs.runRateIncome, 90)
  assert.equal(result.buckets.Leveraged.runRateIncome, 0)
  assert.equal(result.buckets['High Yield'].runRateIncome, 0)
  assert.equal(BUCKETS.reduce((sum, b) => sum + result.buckets[b].runRateIncome, 0), 120)
  assert.equal(result.blendedYield, .3)
})

if (failures.length) throw new Error(`Failed bucket regressions: ${failures.join('; ')}`)

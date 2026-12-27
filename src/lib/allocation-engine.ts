import { BUCKETS, bucketOf, type Bucket } from './buckets'
import type {Account, Position, SmaSnapshot} from './types'
import { scoreAllocationFactors, normalizeFactorWeights, type FactorWeights } from './allocation-evidence'
import type { Signal } from './insights'
import {normTicker} from './plan'
import {validateAllocationHoldingTargets,type AllocationHoldingTargets} from './allocation-workspace'

export type AllocationSizing = 'priority' | 'gaps' | 'equal' | 'trend'

/** Resolve percentages keyed by normalized ticker, including explicit tickers
 * outside the current scope. Only unspecified, distinct holdings share the
 * remainder; fully specified buckets can deliberately leave cash unassigned. */
export function resolveAllocationHoldingWeights(symbols:readonly string[],targets:Record<string,number>={}):Record<string,number> {
  const explicit=validateAllocationHoldingTargets({Growth:targets}).Growth!
  const unspecified=[...new Set(symbols.map(normTicker))].filter(symbol=>!Object.hasOwn(explicit,symbol))
  let sum=0,correction=0
  for(const value of Object.values(explicit)){
    const adjusted=value-correction,next=sum+adjusted
    correction=(next-sum)-adjusted;sum=next
  }
  const remainder=Math.max(0,100-sum)
  return {...explicit,...Object.fromEntries(unspecified.map(symbol=>[symbol,remainder/unspecified.length]))}
}

export function allocationUsableBudget(requested:number,limit:number|null):number {
  return Number.isFinite(requested)&&Number.isFinite(limit)&&limit!=null?Math.max(0,Math.min(requested,limit)):0
}

/** Balance in tenths of a percent without changing locked buckets. */
export function balanceAllocationTargets(input: Record<string, number>, locked: Bucket[] = []): Record<Bucket, number> | null {
  const clean=(b:Bucket)=>Number.isFinite(input[b])?Math.min(100,Math.max(0,input[b])):0
  const output=Object.fromEntries(BUCKETS.map(b=>[b,locked.includes(b)?Math.round(clean(b)*10):0])) as Record<Bucket,number>
  const remaining=1000-BUCKETS.reduce((sum,b)=>sum+output[b],0)
  const open=BUCKETS.filter(b=>!locked.includes(b))
  if(remaining<0||!open.length&&remaining!==0)return null
  const sum=open.reduce((s,b)=>s+clean(b),0)
  const shares=open.map(b=>({b,quota:sum?remaining*clean(b)/sum:remaining/Math.max(1,open.length)}))
  for(const row of shares)output[row.b]=Math.floor(row.quota)
  let spare=1000-BUCKETS.reduce((s,b)=>s+output[b],0)
  for(const row of [...shares].sort((a,b)=>(b.quota-Math.floor(b.quota))-(a.quota-Math.floor(a.quota)))) {
    if(spare--<=0)break
    output[row.b]++
  }
  return Object.fromEntries(BUCKETS.map(b=>[b,output[b]/10])) as Record<Bucket,number>
}

export function allocationBucketBudgets(values: Record<Bucket, number>, target: Record<string, number>, budget: number, mode:'contribution'|'rebalance'): Record<Bucket,number> {
  const result={Growth:0,CEFs:0,'High Yield':0,Leveraged:0}
  if(!Number.isFinite(budget)||budget<0||BUCKETS.some(b=>!Number.isFinite(target[b])||target[b]<0||target[b]>100)||Math.abs(BUCKETS.reduce((s,b)=>s+target[b],0)-100)>=.05)return result
  const total=BUCKETS.reduce((s,b)=>s+(Number.isFinite(values[b])?Math.max(0,values[b]):0),0)
  const gaps=BUCKETS.map(b=>({b,gap:Math.max(0,(total+budget)*target[b]/100-Math.max(0,values[b]||0))}))
  const desired=gaps.reduce((s,row)=>s+row.gap,0)
  for(const {b,gap} of gaps) result[b]=mode==='rebalance'?gap:desired>0?budget*gap/desired:budget*target[b]/100
  return result
}

export interface AllocationHolding {
  candidate?:boolean
  symbol: string
  name: string
  price: number
  value: number
  annualIncome: number
  trendScore?: number
  trendSignal?: Signal
  allocationAllowed?:boolean
  trendEligible?:boolean
  trendConfidence?:'high'|'medium'|'low'
  classificationConfidence?:'high'|'medium'|'low'
  riskFlags?:string[]
  totalReturns?:Record<'return12m'|'return24m',import('./allocation-evidence').FactorResult>
  factorScore?:ReturnType<typeof scoreAllocationFactors>
  priorityScore?:number
  priorityGap?:number
  priorityFactors?:{trend:number;catchUp:number;trendWeight:number}
}

export interface AllocationScoring {weightsByBucket:Partial<Record<Bucket,FactorWeights>>;evidence:import('./allocation-evidence').AllocationEvidence[];snapshots:Record<string,SmaSnapshot>;accountId:string;now?:number;smaWindow?:50|100|200;returnWindow?:'return12m'|'return24m';holdingTargets?:AllocationHoldingTargets}

/** Six-factor scoring when evidence context is supplied; legacy trend/catch-up otherwise.
 * Eligibility remains separate, so a high score cannot unblock stale evidence. */
export function rankAllocationHoldings(holdings:Record<Bucket,AllocationHolding[]>,budgets:Record<Bucket,number>,maxWeight:number,trendWeights:Partial<Record<Bucket,number>>={},scoring?:AllocationScoring) {
  const holdingTargets=validateAllocationHoldingTargets(scoring?.holdingTargets)
  const positive=(value:number)=>Number.isFinite(value)?Math.max(0,value):0
  const total=BUCKETS.reduce((s,b)=>s+positive(budgets[b])+holdings[b].reduce((n,r)=>n+positive(r.value),0),0)
  const cap=total*(Number.isFinite(maxWeight)?Math.max(1,Math.min(100,maxWeight)):20)/100
  const globalValues=new Map<string,number>()
  for(const r of BUCKETS.flatMap(b=>holdings[b]))globalValues.set(normTicker(r.symbol),(globalValues.get(normTicker(r.symbol))??0)+positive(r.value))
  return Object.fromEntries(BUCKETS.map(b=>{
    const bucketValue=holdings[b].reduce((s,r)=>s+positive(r.value),0)+positive(budgets[b])
    const customTargets=Object.keys(holdingTargets[b]??{}).length>0
    const weights=customTargets?resolveAllocationHoldingWeights(holdings[b].map(r=>r.symbol),holdingTargets[b]):{}
    const bucketValues=new Map<string,number>()
    if(customTargets)for(const r of holdings[b])bucketValues.set(normTicker(r.symbol),(bucketValues.get(normTicker(r.symbol))??0)+positive(r.value))
    const trendWeight=Number.isFinite(trendWeights[b])?Math.min(100,Math.max(0,trendWeights[b]!)):60
    return [b,holdings[b].map(r=>{
      const symbol=normTicker(r.symbol)
      const target=customTargets?bucketValue*(weights[symbol]??0)/100:bucketValue/holdings[b].length
      const current=customTargets?(bucketValues.get(symbol)??0):positive(r.value)
      const priorityGap=Math.max(0,Math.min(target-current,cap-(globalValues.get(symbol)??0)))
      const trend=Number.isFinite(r.trendScore)?Math.min(100,Math.max(0,(r.trendScore!+100)/2)):0
      const catchUp=target>0?Math.min(100,priorityGap/target*100):0
      const snapshot=scoring?.snapshots[r.symbol]??scoring?.snapshots[normTicker(r.symbol)]
      const sma=snapshot?.[scoring?.smaWindow===50?'sma50':scoring?.smaWindow===100?'sma100':'sma200']??null
      const age=(scoring?.now??Date.now())-Date.parse(snapshot?.asOf??'')
      const factorScore=scoring?scoreAllocationFactors({symbol:r.symbol,bucket:b,price:r.price,sma,smaFresh:Number.isFinite(age)&&age>=0&&age<=7*86400000&&r.trendConfidence!=='low',catchUp,evidence:scoring.evidence,accountId:scoring.accountId,now:scoring.now},normalizeFactorWeights(scoring.weightsByBucket[b]??{}),scoring.returnWindow):undefined
      const totalReturns=scoring?Object.fromEntries((['return12m','return24m'] as const).map(period=>[period,scoreAllocationFactors({symbol:r.symbol,bucket:b,price:r.price,sma,smaFresh:false,catchUp,evidence:scoring.evidence,accountId:scoring.accountId,now:scoring.now},normalizeFactorWeights(scoring.weightsByBucket[b]??{}),period).factors.totalReturn])) as AllocationHolding['totalReturns']:undefined
      return {...r,priorityGap,factorScore,totalReturns,priorityScore:factorScore?.score??Math.round((trend*trendWeight+catchUp*(100-trendWeight))/100),priorityFactors:{trend,catchUp,trendWeight}}
    })]
  })) as Record<Bucket,AllocationHolding[]>
}

const rankScore=(row:AllocationHolding)=>Number.isFinite(row.priorityScore)?row.priorityScore!:row.trendScore??-Infinity

export function hasPriorityTrend(row: AllocationHolding) {
  return row.trendEligible!==false&&row.trendConfidence!=='low'&&row.classificationConfidence!=='low'&&Number.isFinite(row.trendScore) && (row.trendSignal === 'strong' || row.trendSignal === 'healthy')
}

export function compareAllocationPriority(a: AllocationHolding, b: AllocationHolding) {
  return Number(hasPriorityTrend(b)) - Number(hasPriorityTrend(a))
    || rankScore(b) - rankScore(a)
    || a.symbol.localeCompare(b.symbol)
}

export function allocationPriorityReason(row: AllocationHolding, gap: number) {
  if(row.allocationAllowed===false)return 'Paused: bucket differs in the destination account'
  if (gap <= 0) return 'At or above target size; no new buy'
  if (!(row.price > 0) || !Number.isFinite(row.price)) return 'Paused: no usable price'
  if(row.classificationConfidence==='low')return 'Paused: review bucket assignment'
  if(row.trendEligible===false||row.trendConfidence==='low')return `Paused: ${row.riskFlags?.[0]??'signal evidence needs review'}`
  if (!Number.isFinite(row.trendScore) || !row.trendSignal) return 'Paused: fresh 50/100/200-day signals needed'
  if (!hasPriorityTrend(row)) return `Paused: ${row.trendSignal} trend`
  return `${row.trendSignal === 'strong' ? 'Strong' : 'Healthy'} trend · ${row.priorityScore!=null?`priority ${row.priorityScore}/100 · `:''}trend score ${row.trendScore} · below target size`
}

export interface AllocationOrder extends AllocationHolding {
  bucket: Bucket
  shares: number
  spend: number
  reason: string
}

// Respect bucket budgets and holding targets, defaulting to equal-weight gaps.
export function allocationOrders(
  budgets: Record<Bucket, number>,
  holdings: Record<Bucket, AllocationHolding[]>,
  wholeShares: boolean,
  sizing: AllocationSizing = 'gaps',
  policy:{maxHoldingWeightPct?:number;allowedSymbols?:string[];applyPriorityScores?:boolean;holdingTargets?:AllocationHoldingTargets}={},
): AllocationOrder[] {
  const holdingTargets=validateAllocationHoldingTargets(policy.holdingTargets)
  const orders: AllocationOrder[] = []
  const portfolioValue=BUCKETS.flatMap(bucket=>holdings[bucket]).reduce((sum,row)=>sum+(Number.isFinite(row.value)?Math.max(0,row.value):0),0)+BUCKETS.reduce((sum,bucket)=>sum+(Number.isFinite(budgets[bucket])?Math.max(0,budgets[bucket]):0),0)
  const limit=Number.isFinite(policy.maxHoldingWeightPct)?Math.min(100,Math.max(1,policy.maxHoldingWeightPct!))/100:1
  const allowed=policy.allowedSymbols?new Set(policy.allowedSymbols.map(normTicker)):null
  const concentrationCap=portfolioValue*limit
  const globalValues=new Map<string,number>(),globalSpent=new Map<string,number>()
  for(const row of BUCKETS.flatMap(bucket=>holdings[bucket]))if(Number.isFinite(row.value))globalValues.set(normTicker(row.symbol),(globalValues.get(normTicker(row.symbol))??0)+Math.max(0,row.value))

  for (const bucket of BUCKETS) {
    const budget = budgets[bucket]
    if (!Number.isFinite(budget) || budget <= 0) continue
    const grouped=new Map<string,AllocationHolding>()
    for(const row of holdings[bucket].filter(row=>row.value>=0&&Number.isFinite(row.value))){const key=normTicker(row.symbol),old=grouped.get(key);if(old){old.value+=row.value;old.annualIncome+=row.annualIncome;if(row.classificationConfidence==='low')old.classificationConfidence='low';if(row.trendEligible===false)old.trendEligible=false;if(row.allocationAllowed===false)old.allocationAllowed=false;if(row.trendConfidence==='low')old.trendConfidence='low'}else grouped.set(key,{...row})}
    const rows=[...grouped.values()]
    if (!rows.length) continue
    const bucketValue=rows.reduce((sum,row)=>sum+row.value,0)+budget
    const customTargets=Object.keys(holdingTargets[bucket]??{}).length>0
    const weightsBySymbol=customTargets?resolveAllocationHoldingWeights(rows.map(row=>row.symbol),holdingTargets[bucket]):{}
    const gaps = rows.map(row=>{
      const symbol=normTicker(row.symbol)
      const target=customTargets?bucketValue*(weightsBySymbol[symbol]??0)/100:bucketValue/rows.length
      return row.allocationAllowed===false||allowed&&!allowed.has(symbol)?0:Math.max(0,Math.min(sizing==='equal'&&!customTargets?Infinity:target-row.value,concentrationCap-(globalValues.get(symbol)??0)-(globalSpent.get(symbol)??0)))
    })
    if (sizing === 'priority') {
      const scale = wholeShares ? 1 : 1000
      const priority=(row:AllocationHolding)=>policy.applyPriorityScores===false?0:rankScore(row)
      const candidates = rows.map((row, index) => ({ row, gap: gaps[index] }))
        .filter(({ row, gap }) => hasPriorityTrend(row) && Number.isFinite(row.price) && row.price > 0 && gap >= row.price / scale)
        .sort((a, b) => policy.applyPriorityScores===false?a.row.symbol.localeCompare(b.row.symbol):compareAllocationPriority(a.row, b.row))
      let remaining = budget
      // Allocate to the highest score first; tied holdings share dollars by
      // their gaps. A weaker trend never displaces a stronger eligible trend.
      for (const score of [...new Set(candidates.map(({ row }) => priority(row)))]) {
        const group = candidates.filter(({ row }) => priority(row) === score && row.price / scale <= remaining)
        const totalGap = group.reduce((sum, item) => sum + item.gap, 0)
        const groupBudget = Math.min(remaining, totalGap)
        if (!groupBudget) continue
        const quantities = group.map(({ row, gap }) => Math.floor(Math.min(gap, groupBudget * gap / totalGap) / row.price * scale) / scale)
        let spare = groupBudget - group.reduce((sum, { row }, i) => sum + quantities[i] * row.price, 0)
        // Keep affordable rounding leftovers at this score before considering
        // the next score. This matters when a small budget cannot buy every tie.
        group.forEach(({ row, gap }, i) => {
          const extra = Math.floor(Math.max(0, Math.min(spare, gap - quantities[i] * row.price)) / row.price * scale) / scale
          quantities[i] += extra
          spare -= extra * row.price
        })
        for (const [i, { row, gap }] of group.entries()) {
          const shares = quantities[i]
          const spend = shares * row.price
          if (!shares || spend <= 0.5) continue
          orders.push({ ...row, bucket, shares, spend, reason: policy.applyPriorityScores===false?'Healthy-trend filter; proportional share of eligible holding gaps':allocationPriorityReason(row, gap) })
          globalSpent.set(normTicker(row.symbol),(globalSpent.get(normTicker(row.symbol))??0)+spend)
          remaining -= spend
        }
      }
      continue
    }
    const tilt = rows.map((row) => sizing === 'trend' && row.trendEligible!==false && row.trendConfidence!=='low' && row.classificationConfidence!=='low' && Number.isFinite(row.trendScore)
      ? Math.max(-100, Math.min(100, row.trendScore!)) / 100 * (bucket === 'CEFs' || bucket === 'High Yield' ? 0.05 : 0.2) : 0)
    const weights = gaps.map((gap, i) => (sizing==='equal'&&gap>0?1:gap) * (1 + tilt[i]))
    const assigned = rows.map(() => 0)
    let remaining = budget
    let active = rows.map((_, i) => i).filter((i) => weights[i] > 0)
    // Redistribute only when a proposed tilt reaches a holding's target gap.
    // This caps trend influence before shares are rounded, including tiny buys.
    while (active.length && remaining > 0.000001) {
      const totalWeight = active.reduce((sum, i) => sum + weights[i], 0)
      const capped = active.filter((i) => remaining * weights[i] / totalWeight > gaps[i] - assigned[i])
      if (!capped.length) {
        for (const i of active) assigned[i] += remaining * weights[i] / totalWeight
        break
      }
      for (const i of capped) { remaining -= gaps[i] - assigned[i]; assigned[i] = gaps[i] }
      active = active.filter((i) => !capped.includes(i))
    }
    rows.forEach((row, index) => {
      if (!(row.price > 0) || !Number.isFinite(row.price)) return
      const amount = assigned[index]
      const scale = wholeShares ? 1 : 1000
      const shares = Math.floor(amount / row.price * scale) / scale
      const spend = shares * row.price
      if (!shares || spend <= 0.5) return
      globalSpent.set(normTicker(row.symbol),(globalSpent.get(normTicker(row.symbol))??0)+spend)
      orders.push({ ...row, bucket, shares, spend,
        reason: sizing === 'equal' ? `Equal share of bucket budget${customTargets?'; capped by holding target':''}` : sizing === 'trend'
          ? `Holding gap; trend weight ${tilt[index] >= 0 ? '+' : ''}${Math.round(tilt[index] * 100)}%${row.trendScore == null ? ' (no usable trend data)' : ''}`
          : customTargets?'Below holding target within bucket':'Below equal-weight target within bucket',
      })
    })
  }
  // Rounding, eligibility and bucket gaps can leave budget unspent. Recheck
  // concentration against actual post-buy assets rather than the requested budget.
  if(policy.maxHoldingWeightPct!=null){
    const before=BUCKETS.flatMap(bucket=>holdings[bucket]).reduce((sum,row)=>sum+(Number.isFinite(row.value)?Math.max(0,row.value):0),0)
    for(let pass=0;pass<101;pass++){
      const spent=orders.reduce((sum,row)=>sum+row.spend,0)
      const cap=(before+(pass===100?0:spent))*limit
      const used=new Map<string,number>();let changed=false
      for(const row of orders){
        const key=normTicker(row.symbol)
        const room=Math.max(0,cap-(globalValues.get(key)??0)-(used.get(key)??0))
        const scale=wholeShares?1:1000
        const shares=Math.min(row.shares,Math.floor((room+1e-9)/row.price*scale)/scale)
        if(shares<row.shares){row.shares=shares;row.spend=shares*row.price;changed=true}
        used.set(key,(used.get(key)??0)+row.spend)
      }
      // Removal itself changes the denominator, so discard dust before rechecking.
      for(let index=orders.length-1;index>=0;index--)if(orders[index].spend<=.5){orders.splice(index,1);changed=true}
      if(!changed)break
    }
  }
  return orders
}

export function allocationDestinationEligible(source:Position,bucket:Bucket,accountId:string,positions:Position[],overrides:Record<string,Bucket>={}) {
  const existing=positions.filter(p=>!p.isOption&&p.accountId===accountId&&normTicker(p.symbol)===normTicker(source.symbol))
  if(existing.length)return existing.every(p=>bucketOf(p)===bucket)
  const destination={...source,accountId,allocationBucket:undefined,allocationBucketSource:undefined}
  const valid=Object.entries(overrides).filter(([key,value])=>key.lastIndexOf('|')>0&&normTicker(key.slice(key.lastIndexOf('|')+1))===normTicker(source.symbol)&&BUCKETS.includes(value))
  const exact=valid.find(([key])=>key.slice(0,key.lastIndexOf('|'))===accountId)?.[1]
  if(!exact&&source.accountId===accountId&&source.shares===0&&source.id.startsWith('research:')&&source.allocationBucket===bucket)return true
  const choices=new Set(valid.map(([,value])=>value))
  return (exact??(choices.size===1?[...choices][0]:bucketOf(destination)))===bucket
}

export function allocationProjection(holdings: Record<Bucket, AllocationHolding[]>, orders: AllocationOrder[]) {
  const byBucket = Object.fromEntries(BUCKETS.map((bucket) => [bucket, {
    value: holdings[bucket].reduce((sum, row) => sum + row.value, 0),
    spend: orders.filter((row) => row.bucket === bucket).reduce((sum, row) => sum + row.spend, 0),
  }])) as Record<Bucket, { value: number; spend: number }>
  const valueBefore = BUCKETS.reduce((sum, bucket) => sum + byBucket[bucket].value, 0)
  const incomeBefore = BUCKETS.flatMap((bucket) => holdings[bucket]).reduce((sum, row) => sum + row.annualIncome, 0)
  const spend = orders.reduce((sum, row) => sum + row.spend, 0)
  const addedIncome = orders.reduce((sum, row) => sum + (row.value > 0 ? row.spend * row.annualIncome / row.value : 0), 0)
  return {
    byBucket, spend, addedIncome,
    valueAfter: valueBefore + spend,
    yieldAfter: valueBefore + spend > 0 ? (incomeBefore + addedIncome) / (valueBefore + spend) : 0,
  }
}

/** Model quotes without changing the underlying financial records. A ticker's
 * market price applies to its holdings in every scoped account. */
export function revalueAllocationPositions(positions:Position[],quotes:{symbol:string;price:number}[]):Position[]{
  const prices=new Map(quotes.filter(q=>Number.isFinite(q.price)&&q.price>0).map(q=>[normTicker(q.symbol),q.price]))
  return positions.map(p=>{const price=prices.get(normTicker(p.symbol));return !p.isOption&&price!==undefined&&price!==p.lastPrice?{...p,lastPrice:price}:p})
}
/** Check the same minimum quantity and dust floor as the order engine before
 * scarce focus slots are consumed. The final engine still enforces all caps. */
export function allocationFocusCandidates(holdings:Record<Bucket,AllocationHolding[]>,budgets:Record<Bucket,number>,wholeShares:boolean):AllocationHolding[]{
  return BUCKETS.flatMap(bucket=>holdings[bucket].filter(row=>{
    if(!hasPriorityTrend(row)||row.allocationAllowed===false||!Number.isFinite(row.price)||row.price<=0||!Number.isFinite(budgets[bucket])||budgets[bucket]<=0)return false
    const increment=row.price/(wholeShares?1:1000)
    const minimum=increment*(Math.floor((.5+1e-9)/increment)+1)
    return (row.priorityGap??0)+1e-9>=minimum&&budgets[bucket]+1e-9>=minimum
  }))
}

/** Quote-only account model: preserve all broker cash/debt and hard caps while
 * applying the exact position repricing delta to any reported broker equity. */
export function allocationModeledAccounts(accounts:Account[],before:Position[],after:Position[]):Account[]{
  const totals=(positions:Position[])=>{
    const result=new Map<string,number>()
    for(const p of positions){const value=p.shares*p.lastPrice;if(!Number.isFinite(value))throw new Error('Non-finite modeled allocation position value');const sum=(result.get(p.accountId)??0)+value;if(!Number.isFinite(sum))throw new Error('Non-finite modeled allocation account value');result.set(p.accountId,sum)}
    return result
  }
  const old=totals(before),modeled=totals(after)
  return accounts.map(account=>{
    const delta=(modeled.get(account.id)??0)-(old.get(account.id)??0)
    if(delta===0||account.equity===undefined)return account
    const equity=account.equity+delta
    if(!Number.isFinite(equity))throw new Error('Non-finite modeled allocation equity')
    return {...account,equity}
  })
}

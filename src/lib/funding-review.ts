import type { AppData, FundingReview, Transaction } from './types'
import { applyTransactionOverrides, recordTransactionOverride } from './transaction-overrides'

export const isFundingJournal = (t: Transaction) => t.fundingReview?.kind==='bookkeeping'||t.fundingReview?.kind !== 'external' && t.type === 'Transfer' && t.units === 0 && (/\bTYPE ?[12]\b/i.test(t.description) || /^(?:BROKERAGE SWEEP TO BANK|BANK SWEEP FR(?:OM)? BROKERAGE|OBATCH SMA ADJ[A-Z]*)\b/i.test(t.description.trim()))
const cashCandidate = (t:Transaction) => t.units===0 && Number.isFinite(t.amount) && t.amount!==0 && ['Contribution','W-2','Withdrawal','Bill Payment','Transfer','Other'].includes(t.type)
export const isFundingCash = (t: Transaction) => !isFundingJournal(t) && cashCandidate(t)
export const isKnownBankFunding = (t: Transaction) => t.units === 0 && ((t.amount > 0 && /\bTRANSFER FUNDS FROM SCHW\s?AB BANK\b/i.test(t.description)) || (t.amount < 0 && /\bTRANSFER FUNDS TO SCHW\s?AB BANK\b/i.test(t.description)))
export const hasTransferIntent=(t:Transaction)=>t.type==='Transfer'||/\b(?:TRANSFER|TRF|JOURNALED FUNDS|ACAT)\b/i.test(t.description)
const cents=(amount:number)=>Math.round(amount*100)

export function canPairFunding(a: Transaction, b: Transaction) {
  return isFundingCash(a) && isFundingCash(b) && a.accountId !== b.accountId && a.amount * b.amount < 0 && Math.abs(cents(a.amount)+cents(b.amount))<=0
}
export function canGroupFunding(rows:Transaction[],fee=0) {
  if(rows.length<2||rows.length>30||new Set(rows.map(t=>t.id)).size!==rows.length||!rows.every(isFundingCash)||!Number.isFinite(fee)||fee<0)return false
  const incoming=rows.filter(t=>t.amount>0),outgoing=rows.filter(t=>t.amount<0)
  if(!incoming.length||!outgoing.length||incoming.some(t=>outgoing.some(o=>o.accountId===t.accountId)))return false
  if(fee>0&&outgoing.length!==1)return false
  return rows.reduce((s,t)=>s+cents(t.amount),0)+cents(fee)===0
}
function sharedReference(a:Transaction,b:Transaction) {
  // Skip broker field labels and validate the complete identifier. A repeated
  // word such as NUMBER or PENDING is never automatic matching evidence.
  const refs=(t:Transaction)=>[...t.description.toUpperCase().matchAll(/\b(?:REF(?:ERENCE)?|CONF(?:IRMATION)?|TRACE)\b[\s:#.-]*(?:(?:NUMBER|NO|ID|NUM)\b[\s:#.-]*)*([^\s,;]+)/g)]
    .map(m=>m[1]).filter(ref=>ref.length>=6&&ref.length<=100&&/\d/.test(ref)&&/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(ref))
  return hasTransferIntent(a)&&hasTransferIntent(b)&&!['W-2','Bill Payment'].includes(a.type)&&!['W-2','Bill Payment'].includes(b.type)&&refs(a).some(ref=>refs(b).includes(ref))
}
export interface FundingGroup { id:string; incoming:Transaction[]; outgoing:Transaction[]; fee:number; automatic:boolean }

// Amount/date identify candidates, not proof. Only mutually unique rows with
// a shared broker reference may auto-match. Saved groups reserve all their legs.
export function fundingTransfers(txns: Transaction[], windowDays = 4) {
  const groups:FundingGroup[]=[],invalid=new Set<string>(),saved=new Map<string,Transaction[]>()
  for(const t of txns)if(t.fundingReview?.kind==='internal')saved.set(t.fundingReview.pairId,[...(saved.get(t.fundingReview.pairId)??[]),t])
  for(const [id,rows] of saved){
    const fee=rows.reduce((s,t)=>s+(t.fundingReview?.kind==='internal'?t.fundingReview.fee??0:0),0)
    if(canGroupFunding(rows,fee)&&rows.every(t=>t.amount<0||!(t.fundingReview?.kind==='internal'&&t.fundingReview.fee)))groups.push({id,incoming:rows.filter(t=>t.amount>0),outgoing:rows.filter(t=>t.amount<0),fee,automatic:false})
    else rows.forEach(t=>invalid.add(t.id))
  }
  const eligible=txns.filter(t=>isFundingCash(t)&&!isKnownBankFunding(t)&&(!t.fundingReview||t.fundingReview.kind==='auto'))
  const incoming=eligible.filter(t=>t.amount>0),outgoing=eligible.filter(t=>t.amount<0)
  const matches=(a:Transaction,b:Transaction)=>canPairFunding(a,b)&&Math.abs(Date.parse(a.date)-Date.parse(b.date))<=windowDays*86400000&&sharedReference(a,b)
  const ambiguous=new Set<string>()
  for(const deposit of incoming){
    const options=outgoing.filter(out=>matches(deposit,out))
    if(options.length===1&&incoming.filter(t=>matches(t,options[0])).length===1)groups.push({id:`auto-${options[0].id}-${deposit.id}`,incoming:[deposit],outgoing:[options[0]],fee:0,automatic:true})
    else if(options.length){ambiguous.add(deposit.id);options.forEach(t=>ambiguous.add(t.id))}
  }
  const pairs=groups.filter(g=>g.incoming.length===1&&g.outgoing.length===1).map(g=>({incoming:g.incoming[0],outgoing:g.outgoing[0]}))
  return {groups,pairs,ambiguous,invalid,ids:new Set(groups.flatMap(g=>[...g.incoming,...g.outgoing].map(t=>t.id)))}
}
export function unresolvedFunding(t:Transaction,ids:ReadonlySet<string>) {
  if(ids.has(t.id)||isFundingJournal(t)||!Number.isFinite(t.amount)||t.amount===0||t.fundingReview?.kind==='external')return false
  if(t.fundingReview?.kind==='internal')return true
  if(isKnownBankFunding(t))return false
  // Securities can carry unexplained cash too. Pairing still requires zero
  // units, but that restriction must not turn unknown cash into income/spending.
  return t.type==='Other'||t.type==='Transfer'||cashCandidate(t)&&!['W-2','Bill Payment'].includes(t.type)&&hasTransferIntent(t)
}
export function transferFee(t:Transaction,ids:ReadonlySet<string>) {
  return ids.has(t.id)&&t.amount<0&&t.fundingReview?.kind==='internal'&&Number.isFinite(t.fundingReview.fee)?Math.max(0,t.fundingReview.fee??0):0
}
function releaseGroups(data:AppData,selected:Transaction[]) {
  const pairs=new Set(selected.flatMap(t=>t.fundingReview?.kind==='internal'?[t.fundingReview.pairId]:[]))
  let overrides=data.transactionOverrides??{}
  for(const t of data.transactions.filter(t=>t.fundingReview?.kind==='internal'&&pairs.has(t.fundingReview.pairId))){
    overrides=recordTransactionOverride(data.transactions,data.accounts,overrides,t.id,{fundingReview:{kind:'auto'},...(t.fundingReview?.kind==='internal'&&t.fundingReview.baseType?{type:t.fundingReview.baseType}:{})})
  }
  data.transactionOverrides=overrides
}
export function saveFundingGroup(data:AppData,ids:string[],fee=0,pairId:string=crypto.randomUUID()) {
  const rows=ids.map(id=>data.transactions.find(t=>t.id===id)).filter((t):t is Transaction=>!!t)
  if(rows.length!==ids.length||!canGroupFunding(rows,fee))return false
  const base=new Map(rows.map(t=>[t.id,t.fundingReview&&'baseType' in t.fundingReview?t.fundingReview.baseType??t.type:t.type]))
  releaseGroups(data,rows)
  let overrides=data.transactionOverrides??{}
  const feeId=rows.find(t=>t.amount<0)!.id
  for(const t of rows)overrides=recordTransactionOverride(data.transactions,data.accounts,overrides,t.id,{fundingReview:{kind:'internal',pairId,baseType:base.get(t.id),...(fee&&t.id===feeId?{fee}:{})},type:t.amount>0?'Contribution':'Withdrawal'})
  data.transactionOverrides=overrides
  applyTransactionOverrides(data.transactions,data.accounts,overrides)
  return true
}
export function saveFundingReview(data:AppData,id:string,kind:FundingReview['kind'],partnerId?:string,pairId:string=crypto.randomUUID(),purpose?:'funding'|'spending') {
  const txn=data.transactions.find(t=>t.id===id)
  if(!txn)return false
  if(kind==='internal')return !!partnerId&&saveFundingGroup(data,[id,partnerId],0,pairId)
  if(kind!=='auto'&&!cashCandidate(txn))return false
  const baseType=txn.fundingReview&&'baseType' in txn.fundingReview?txn.fundingReview.baseType??txn.type:txn.type
  releaseGroups(data,[txn])
  const fundingReview:FundingReview=kind==='auto'?{kind}:kind==='bookkeeping'?{kind,baseType}:{kind,baseType,purpose:txn.amount<0?(purpose??(txn.type==='Bill Payment'?'spending':'funding')):'funding'}
  const type=kind==='auto'?baseType:kind==='bookkeeping'?'Transfer':txn.amount>0?(baseType==='W-2'?'W-2':'Contribution'):fundingReview.kind==='external'&&fundingReview.purpose==='spending'?'Bill Payment':'Withdrawal'
  data.transactionOverrides=recordTransactionOverride(data.transactions,data.accounts,data.transactionOverrides??{},txn.id,{fundingReview,type})
  applyTransactionOverrides(data.transactions,data.accounts,data.transactionOverrides)
  return true
}
export interface TransferSuggestion { outgoing:Transaction; candidates:Transaction[] }
export function transferSuggestions(txns:Transaction[],windowDays=10):TransferSuggestion[] {
  const {ids}=fundingTransfers(txns)
  const open=(t:Transaction)=>isFundingCash(t)&&!isKnownBankFunding(t)&&!ids.has(t.id)&&(!t.fundingReview||t.fundingReview.kind==='auto')&&!['W-2','Bill Payment'].includes(t.type)
  const deposits=txns.filter(t=>open(t)&&t.amount>0)
  return txns.filter(t=>open(t)&&t.amount<0).flatMap(outgoing=>{
    const candidates=deposits.filter(d=>canPairFunding(outgoing,d)&&Math.abs(Date.parse(d.date)-Date.parse(outgoing.date))<=windowDays*86400000).sort((a,b)=>Math.abs(Date.parse(a.date)-Date.parse(outgoing.date))-Math.abs(Date.parse(b.date)-Date.parse(outgoing.date)))
    return candidates.length?[{outgoing,candidates}]:[]
  }).sort((a,b)=>b.outgoing.date.localeCompare(a.outgoing.date))
}
export function unmatchedTransfers(txns:Transaction[],suggested:ReadonlySet<string>) {
  const {ids,invalid}=fundingTransfers(txns)
  return txns.filter(t=>!suggested.has(t.id)&&(invalid.has(t.id)||unresolvedFunding(t,ids))).sort((a,b)=>b.date.localeCompare(a.date))
}

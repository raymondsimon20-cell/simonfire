import type {Transaction,TxnType} from './types'
import {isFundingJournal,isKnownBankFunding,unresolvedFunding} from './funding-review'
import {normTicker} from './plan'

/** Display-only classification. Never hide a generic JOURNAL or an unmatched transfer. */
export function ledgerMovement(t:Transaction,internalIds:ReadonlySet<string>=new Set()):'Cash ↔ margin'|'Account transfer'|'Broker journal'|null {
  if(t.fundingReview?.kind==='external')return null
  if(t.fundingReview?.kind==='bookkeeping')return 'Broker journal'
  if(isKnownBankFunding(t))return null
  if(internalIds.has(t.id))return 'Account transfer'
  if(isFundingJournal(t))return /\bTYPE ?[12]\b/i.test(t.description)?'Cash ↔ margin':'Broker journal'
  if(t.type==='Transfer'&&t.units===0&&/\b(?:CASH\s+(?:TO|INTO)\s+MARGIN|MARGIN\s+(?:TO|INTO)\s+CASH)\b/i.test(t.description))return 'Cash ↔ margin'
  return null
}
export function ledgerCashKind(t:Transaction,internalIds:ReadonlySet<string>=new Set()) {
  if(ledgerMovement(t,internalIds))return 'internal'
  if(!Number.isFinite(t.amount)||t.amount===0)return 'none'
  if(unresolvedFunding(t,internalIds))return 'unresolved'
  if(['Contribution','W-2','Withdrawal','Loan'].includes(t.type)||t.type==='Transfer'&&(t.fundingReview?.kind==='external'||isKnownBankFunding(t)))return 'funding'
  return t.type==='Buy'&&t.amount<0?'capital':t.amount>0?'inflow':'expense'
}
export function ledgerCategory(t:Transaction,internalIds:ReadonlySet<string>=new Set()) {
  const movement=ledgerMovement(t,internalIds)
  if(movement)return movement
  const kind=ledgerCashKind(t,internalIds)
  if(kind==='unresolved')return `${t.type} · review`
  if(kind==='funding')return t.type==='Loan'?'Loan funding':t.amount<0?'Funding withdrawal':t.type==='W-2'?'Paycheck':'Outside deposit'
  return t.type
}
export interface LedgerFilters {from?:string;to?:string;category?:TxnType|'all'|string;symbol?:string;search?:string;showInternal?:boolean}
export function filterLedgerRows(txns:Transaction[],filters:LedgerFilters={},internalIds:ReadonlySet<string>=new Set()) {
  const needle=filters.search?.trim().toLowerCase()??'',amountNeedle=needle.replace(/[$,]/g,'')
  const symbol=normTicker(filters.symbol??'')
  const matches=txns.filter(t=>{
    if(filters.category&&filters.category!=='all'&&t.type!==filters.category)return false
    if(filters.from&&t.date<filters.from||filters.to&&t.date>filters.to)return false
    if(symbol&&!normTicker(t.symbol??'').includes(symbol))return false
    return !needle||[t.description,t.symbol??'',...(t.tags??[])].some(value=>value.toLowerCase().includes(needle))||!!amountNeedle&&t.amount.toFixed(2).includes(amountNeedle)
  }).sort((a,b)=>b.date.localeCompare(a.date))
  const internalCount=matches.filter(t=>ledgerMovement(t,internalIds)).length
  const rows=filters.showInternal?matches:matches.filter(t=>!ledgerMovement(t,internalIds))
  return {matches,rows,internalCount,unresolvedCount:matches.filter(t=>ledgerCashKind(t,internalIds)==='unresolved').length}
}

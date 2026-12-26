import type { Account, BalanceSnapshot, MonthlyBalanceSnapshot, Transaction } from './types'
import { fundingTransfers } from './funding-review'
import { ledgerCashKind, ledgerMovement } from './ledger-view'
import { ledgerKpis } from './calc'

export interface LedgerReconciliation {
  account:Account
  ready:boolean
  opening?:BalanceSnapshot
  closing?:BalanceSnapshot
  ledgerChange:number
  balanceChange:number
  difference:number|null
  pendingCount:number
  coverageNote:string
  running:{transaction:Transaction;impact:number|null;netCash:number|null}[]
}
const money=(n:number)=>Math.round(n*100)/100
const valid=(s:BalanceSnapshot)=>[s.cash,s.marginDebt].every(Number.isFinite)&&/^\d{4}-\d{2}-\d{2}$/.test(s.date)

// Reconcile only observed cash and debt. No price-derived historical balances,
// assumed zero openings or fabricated cash/margin split are used.
export function ledgerReconciliation(accounts:Account[],snapshots:MonthlyBalanceSnapshot[],transactions:Transaction[],from='',to='9999-12-31',scope='all'):LedgerReconciliation[] {
  const ids=fundingTransfers(transactions).ids
  const owner=(mask:string)=>{
    const digits=mask.replace(/\D/g,'')
    if(!digits)return undefined
    const exact=accounts.filter(a=>a.mask.replace(/\D/g,'')===digits)
    if(exact.length)return exact.length===1?exact[0].id:undefined
    const candidates=accounts.filter(a=>{const accountMask=a.mask.replace(/\D/g,'');return accountMask&&(digits.endsWith(accountMask)||accountMask.endsWith(digits))})
    return candidates.length===1?candidates[0].id:undefined
  }
  // Resolve against every account before applying the selected scope. A
  // shortened/ambiguous mask must never borrow another account's observations.
  const pointsByAccount=new Map<string,BalanceSnapshot[]>()
  for(const point of snapshots.flatMap(s=>[s.first,s.latest])){
    const id=owner(point.accountMask)
    if(id&&valid(point)&&point.date<=to)pointsByAccount.set(id,[...(pointsByAccount.get(id)??[]),point])
  }
  return accounts.filter(a=>scope==='all'||a.id===scope).map(account=>{
    const byDate=new Map<string,BalanceSnapshot>()
    for(const point of pointsByAccount.get(account.id)??[]){
      const old=byDate.get(point.date)
      if(!old||old.capturedAt<point.capturedAt)byDate.set(point.date,point)
    }
    const points=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date))
    const closing=points.at(-1)
    const opening=(from?points.filter(s=>s.date<from).at(-1):undefined)??points.find(s=>s.date!==(closing?.date??''))
    const base={account,ready:false,opening,closing,ledgerChange:0,balanceChange:0,difference:null,pendingCount:0,running:[],coverageNote:'Two uniquely attributed cash and margin observations are needed. Ambiguous account masks are excluded. Sync regularly to establish an opening and a closing balance.'} as LedgerReconciliation
    if(!opening||!closing||opening.date>=closing.date||from&&from>to)return base
    const rows=transactions.filter(t=>t.accountId===account.id&&t.date>opening.date&&t.date<=closing.date).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))
    const kpis=ledgerKpis(rows,ids)
    let running:number|null=money(opening.cash-opening.marginDebt)
    const history=rows.map(transaction=>{
      const kind=ledgerCashKind(transaction,ids),movement=ledgerMovement(transaction,ids)
      const impact=kind==='unresolved'?null:kind==='none'||movement==='Cash ↔ margin'||movement==='Broker journal'?0:transaction.amount
      running=running==null||impact==null?null:money(running+impact)
      return {transaction,impact,netCash:running}
    })
    const balanceChange=money(closing.cash-closing.marginDebt-opening.cash+opening.marginDebt)
    const partial=!!from&&opening.date>=from
    return {...base,ready:true,ledgerChange:money(kpis.netCashMovement),balanceChange,difference:money(balanceChange-kpis.netCashMovement),pendingCount:kpis.unresolvedCount,running:history,
      coverageNote:`Observed window: after ${opening.date} through ${closing.date}.${partial?' The opening is later than the selected start; earlier activity is not covered.':''} Same-day sequence and intraday postings are not verified. Balance agreement alone does not establish complete transaction coverage.`}
  })
}

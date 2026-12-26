import {strict as a} from 'node:assert'
import {test} from 'node:test'
import {ledgerMovement,filterLedgerRows,ledgerCashKind} from '../src/lib/ledger-view'
import {ledgerKpis,groupByMonth,cashFlow,operatingAmount} from '../src/lib/calc'
import {fundingTransfers,unmatchedTransfers,saveFundingGroup,saveFundingReview,canGroupFunding,isFundingCash,isFundingJournal} from '../src/lib/funding-review'
import {cleanTransactionOverrides,applyTransactionOverrides} from '../src/lib/transaction-overrides'
import type {Transaction,AppData} from '../src/lib/types'
const row=(id:string,type:Transaction['type'],description:string,amount:number,date='2026-12-24',accountId='a'):Transaction=>({id,type,description,amount,date,accountId,units:0,tags:[]})
const dividend=row('income','Dividend','QQQ dividend',20)
const bill=row('bill','Bill Payment','Best Egg payment',-80)
const journal=row('journal','Transfer','TRF FUNDS FROM TYPE 1 TO TYPE 2',500)
const reverse=row('reverse','Transfer','TRF FUNDS FROM TYPE 2 TO TYPE 1',-500)
const marginInterest=row('interest','Interest','MARGIN INTEREST CHARGED',-5)
const tax=row('tax','Tax Withholding','JOURNAL FOREIGN TAX WITHHELD',-2)
const unknown=row('unknown','Transfer','TRANSFER REFERENCE 123',-12)
const bank=row('bank','Transfer','TRANSFER FUNDS TO SCHWAB BANK - ...142',-50)
const buy={...row('buy','Buy','Buy QQQ',-100),symbol:'QQQ',units:1}
const from=row('from','Withdrawal','Account transfer REF MATCH-123',-200,'2026-12-23','a'),to=row('to','Contribution','Account transfer REF MATCH-123',200,'2026-12-23','b')
const transactions=[bill,journal,to,dividend,reverse,marginInterest,tax,unknown,bank,buy,from]
const ids=fundingTransfers(transactions).ids
const original=JSON.stringify(transactions)
const clean=filterLedgerRows(transactions,{},ids)
a.equal(clean.internalCount,4)
a.deepEqual(new Set(clean.rows.map(t=>t.id)),new Set(['income','bill','interest','tax','unknown','bank','buy']))
a.equal(filterLedgerRows(transactions,{showInternal:true},ids).rows.length,transactions.length)
a.equal(ledgerMovement(bank,ids),null,'external bank transfers stay visible and counted')
a.equal(ledgerMovement(marginInterest,ids),null,'margin interest is a real expense')
a.equal(ledgerMovement(tax,ids),null,'journal wording alone cannot hide withholding')
a.equal(ledgerCashKind({...unknown,amount:0,units:5},ids),'none','zero-cash security movements do not create a cash-review warning')
a.equal(ledgerMovement({...journal,fundingReview:{kind:'external'}},ids),null,'explicit external review wins')
a.equal(filterLedgerRows(transactions,{category:'Transfer'},ids).internalCount,2)
a.deepEqual(filterLedgerRows(transactions,{search:'$80.00'},ids).rows.map(t=>t.id),['bill'])
a.deepEqual(filterLedgerRows(transactions,{search:'qqq',symbol:'qqq'},ids).rows.map(t=>t.id),['buy'])
a.equal(filterLedgerRows(transactions.filter(t=>t.accountId==='a'),{},ids).rows.some(t=>t.id==='from'),false,'global matching survives an account filter')
const kpis=ledgerKpis(transactions,ids)
a.equal(kpis.totalInflows,20)
a.equal(kpis.totalExpenses,87,'external funding withdrawals are separate from expenses')
a.equal(kpis.capitalDeployed,100)
a.equal(kpis.netCashMovement,-217)
a.equal(kpis.unresolvedCount,1)
const visibleKpis=ledgerKpis(clean.rows,ids)
a.equal(visibleKpis.netCashMovement,kpis.netCashMovement,'showing internal movements never changes cash totals')
const months=groupByMonth(transactions,ids)
a.equal(months.reduce((sum,m)=>sum+m.net,0),kpis.netCashMovement)
a.equal(months[0].rows[0].date,'2026-12-24')
a.equal(JSON.stringify(transactions),original,'filtering and grouping never mutate records')
const orphan={...from,fundingReview:{kind:'internal' as const,pairId:'missing-partner'}}
const orphanIds=fundingTransfers([orphan]).ids
a.equal(filterLedgerRows([orphan],{},orphanIds).rows.length,1,'a broken saved pair remains visible for repair')
a.equal(ledgerCashKind(orphan,orphanIds),'unresolved','a broken saved pair cannot become a real withdrawal')
a.equal(ledgerKpis([orphan],orphanIds).netCashMovement,0,'a broken saved pair stays out of cash totals')
a.deepEqual(unmatchedTransfers([orphan],new Set()).map(t=>t.id),['from'],'broken saved pairs must appear in the review queue')
const payroll=row('pay','W-2','EMPLOYER PAYROLL',1000,'2026-12-15','a')
const outside=row('out','Withdrawal','Outside withdrawal',-1000,'2026-12-15','b')
a.equal(fundingTransfers([payroll,outside]).ids.size,0,'equal unrelated payments cannot establish a transfer')
a.equal(ledgerKpis([to],ids).netCashMovement,200,'an account receives real cash from a confirmed household transfer')
a.equal(ledgerKpis([from,to],ids).netCashMovement,0,'both sides cancel when viewing the household')
const split=[row('split-out','Transfer','Own account transfer',-1000,'2026-12-01','a'),row('split-in1','Transfer','Own account transfer',600,'2026-12-02','b'),row('split-in2','Transfer','Own account transfer',400,'2026-12-03','b')].map(t=>({...t,fundingReview:{kind:'internal' as const,pairId:'split'}}))
a.equal(fundingTransfers(split).ids.size,3,'confirmed split transfers reconcile as a balanced group')
a.equal(ledgerKpis(split,fundingTransfers(split).ids).netCashMovement,0)
a.equal(ledgerKpis(split.filter(t=>t.accountId==='b'),fundingTransfers(split).ids).netCashMovement,1000)
const feeRows=[row('fee-out','Transfer','To own account',-1002,'2026-12-01','a'),row('fee-in','Transfer','From own account',1000,'2026-12-02','b')]
const data={accounts:[],transactions:structuredClone(feeRows),transactionOverrides:{}} as unknown as AppData
a.equal(saveFundingGroup(data,feeRows.map(t=>t.id),2,'fees'),true)
const feeIds=fundingTransfers(data.transactions).ids
a.equal(ledgerKpis(data.transactions,feeIds).netCashMovement,-2,'transfer fees survive household cancellation')
a.equal(ledgerKpis(data.transactions,feeIds).totalExpenses,2)
a.equal(ledgerKpis(data.transactions.filter(t=>t.accountId==='a'),feeIds).netCashMovement,-1002)
const restored=structuredClone(feeRows)
applyTransactionOverrides(restored,[],cleanTransactionOverrides(JSON.parse(JSON.stringify(data.transactionOverrides))))
a.equal(fundingTransfers(restored).ids.size,2,'split/fee decisions survive shared-preference round trips')
a.equal(ledgerKpis(restored,fundingTransfers(restored).ids).netCashMovement,-2)
const beforeBad=JSON.stringify(data)
a.equal(saveFundingGroup(data,['fee-out','fee-out'],0,'bad'),false)
a.equal(JSON.stringify(data),beforeBad,'invalid group selection is atomic')
a.equal(saveFundingReview(data,'fee-out','auto'),true)
a.equal(fundingTransfers(data.transactions).ids.size,0,'clearing a match releases every partner')
a.equal(data.transactions[0].type,'Transfer','unmatching restores the original category')
const hiddenMonth=groupByMonth([to],ids,new Set())[0]
a.equal(hiddenMonth.net,200,'hiding transfer rows never erases the monthly account cash total')
a.equal(hiddenMonth.rows.length,0)
console.log('Ledger: internal visibility, external transfers, margin interest, taxes, unknown transfers, global matching, search, monthly totals and immutability passed')

test('explicit funding purpose replaces an expense decision and survives reload and clearing',()=>{
  const original=row('purpose','Other','Payment needing review',-250)
  const data={accounts:[],transactions:[structuredClone(original)],transactionOverrides:{}} as unknown as AppData
  a.equal(saveFundingReview(data,'purpose','external',undefined,'unused','spending'),true)
  a.equal(data.transactions[0].type,'Bill Payment')
  a.equal(ledgerKpis(data.transactions).totalExpenses,250)
  a.equal(saveFundingReview(data,'purpose','external',undefined,'unused','funding'),true)
  a.equal(data.transactions[0].type,'Withdrawal')
  a.deepEqual(data.transactions[0].fundingReview,{kind:'external',baseType:'Other',purpose:'funding'})
  a.equal(ledgerKpis(data.transactions).totalExpenses,0)
  a.equal(ledgerKpis(data.transactions).fundingOut,250)
  const restored=[structuredClone(original)]
  applyTransactionOverrides(restored,[],cleanTransactionOverrides(JSON.parse(JSON.stringify(data.transactionOverrides))))
  a.equal(restored[0].type,'Withdrawal')
  a.deepEqual(restored[0].fundingReview,data.transactions[0].fundingReview)
  a.equal(saveFundingReview(data,'purpose','auto'),true)
  a.equal(data.transactions[0].type,'Other')
  a.equal(ledgerCashKind(data.transactions[0]),'unresolved')
})

test('an explicit funding choice overrides an original bill category',()=>{
  const data={accounts:[],transactions:[row('bill-purpose','Bill Payment','Bank movement',-500)],transactionOverrides:{}} as unknown as AppData
  a.equal(saveFundingReview(data,'bill-purpose','external'),true)
  a.equal(ledgerKpis(data.transactions).totalExpenses,500,'omitting purpose preserves the existing expense classification')
  a.equal(saveFundingReview(data,'bill-purpose','external',undefined,'unused','funding'),true)
  a.equal(ledgerKpis(data.transactions).fundingOut,500)
  a.equal(ledgerKpis(data.transactions).totalExpenses,0)
  a.equal(saveFundingReview(data,'bill-purpose','external',undefined,'unused','spending'),true)
  a.equal(ledgerKpis(data.transactions).totalExpenses,500)
  a.equal(saveFundingReview(data,'bill-purpose','auto'),true)
  a.equal(data.transactions[0].type,'Bill Payment')
})

test('unclassified security activity with cash stays pending and cannot be paired as cash',()=>{
  for(const type of ['Other','Transfer'] as const)for(const amount of [20,-20]){
    const security={...row(`${type}-${amount}`,type,'Security movement',amount),units:1}
    const partner=row('cash-partner','Transfer','ACCOUNT TRANSFER',-amount,security.date,'b')
    const ids=fundingTransfers([security,partner]).ids
    a.equal(ledgerCashKind(security,ids),'unresolved')
    a.equal(ledgerKpis([security],ids).unresolvedCount,1)
    a.equal(ledgerKpis([security],ids).netCashMovement,0)
    a.equal(operatingAmount(security,ids),0)
    const cf=cashFlow([security],'2026-12-01','2026-12-31',ids)
    a.equal(cf.totalIncome,0)
    a.equal(cf.totalExpenses,0)
    a.equal(isFundingCash(security),false)
    a.equal(canGroupFunding([security,partner]),false)
    a.equal(unmatchedTransfers([security],new Set()).length,1)
    const noCash={...security,amount:0}
    a.equal(ledgerCashKind(noCash),'none')
    a.equal(ledgerKpis([noCash]).unresolvedCount,0)
    a.equal(unmatchedTransfers([noCash],new Set()).length,0)
    a.equal(ledgerCashKind({...security,fundingReview:{kind:'bookkeeping'}}),'internal')
    a.equal(ledgerCashKind({...security,type:amount>0?'Dividend':'Fee'}),amount>0?'inflow':'expense')
  }
})

test('TYPE1/2 security movements with cash are not automatically hidden as journals',()=>{
  for(const description of ['JOURNAL TYPE1','JOURNAL TYPE 2']){
    const security={...row(description,'Transfer',description,20),units:1}
    a.equal(isFundingJournal(security),false)
    a.equal(ledgerMovement(security),null)
    a.equal(ledgerCashKind(security),'unresolved')
    a.deepEqual(filterLedgerRows([security]).rows,[security])
    a.equal(isFundingJournal({...security,units:0}),true,'cash-only journals retain their bookkeeping classification')
  }
})

test('broker reference labels cannot establish a match between different reference numbers',()=>{
  for(const label of ['REFERENCE NUMBER','REFERENCE NO.','REF ID:','TRACE NUM #','CONFIRMATION NUMBER']){
    const outgoing=row('out','Withdrawal',`TRANSFER ${label} 123456`,-100)
    const different=row('different','Contribution',`TRANSFER ${label} 654321`,100,outgoing.date,'b')
    a.equal(fundingTransfers([outgoing,different]).ids.size,0,label)
    const same={...different,id:'same',description:`TRANSFER ${label} 123456`}
    a.equal(fundingTransfers([outgoing,same]).ids.size,2,`${label}: matching actual references remain valid evidence`)
  }
  for(const token of ['NUMBER','PENDING','UNKNOWN','NUM','ID','ABC-','ABC--123','123']){
    const outgoing=row('out','Withdrawal',`TRANSFER REFERENCE ${token}`,-100)
    const incoming=row('in','Contribution',`TRANSFER REFERENCE ${token}`,100,outgoing.date,'b')
    a.equal(fundingTransfers([outgoing,incoming]).ids.size,0,`${token} is not reference proof`)
  }
  const outgoing=row('out','Withdrawal','TRANSFER REFERENCE NUMBER ABC-123',-100)
  const incoming=row('in','Contribution','TRANSFER TRACE ID: ABC-123',100,outgoing.date,'b')
  a.equal(fundingTransfers([outgoing,incoming]).ids.size,2,'label variants compare the actual reference token')
})

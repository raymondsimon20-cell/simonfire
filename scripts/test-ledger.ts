import {strict as a} from 'node:assert'
import {ledgerMovement,filterLedgerRows,ledgerCashKind} from '../src/lib/ledger-view'
import {ledgerKpis,groupByMonth} from '../src/lib/calc'
import {fundingTransfers} from '../src/lib/funding-review'
import type {Transaction} from '../src/lib/types'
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
const from=row('from','Withdrawal','Account transfer',-200,'2026-12-23','a'),to=row('to','Contribution','Account transfer',200,'2026-12-23','b')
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
a.equal(kpis.totalExpenses,137)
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
console.log('Ledger: internal visibility, external transfers, margin interest, taxes, unknown transfers, global matching, search, monthly totals and immutability passed')

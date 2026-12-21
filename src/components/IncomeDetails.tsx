import {useMemo} from 'react'
import {useScoped,useStore} from '../lib/store'
import {dateRangeStart,localISODate} from '../lib/date-range'
import {coveredSeries,seriesForScope,sliceFrom} from '../lib/twr'
import {statementHistory} from '../lib/statement-history'
import {IncomePerformance} from './IncomePerformance'

// Reconstruct detailed history only when the user asks to inspect it.
export default function IncomeDetails(){
  const {data,dateRange}=useStore()
  const {transactions,accounts,scope}=useScoped()
  const cutoff=dateRangeStart(dateRange,localISODate())
  const recorded=useMemo(()=>statementHistory(data.historicalBalances??[],accounts,scope,data.balanceSnapshots,data.accountOpenMonths),[data.historicalBalances,data.balanceSnapshots,data.accountOpenMonths,accounts,scope])
  const points=useMemo(()=>sliceFrom(coveredSeries(seriesForScope(data.twr,scope),transactions),cutoff),[data.twr,scope,transactions,cutoff])
  return <IncomePerformance points={points} transactions={transactions} sample={data.source==='sample'} recorded={recorded} fromMonth={cutoff.slice(0,7)} allTransactions={data.transactions}/>
}

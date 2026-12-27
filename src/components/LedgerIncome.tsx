import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { dividendStats } from '../lib/calc'
import { buildDividendCalendar } from '../lib/dividend-calendar'
import { brokerageDate } from '../lib/balance-snapshots'
import { useScoped } from '../lib/store'
import { monthLabel, usd } from '../lib/format'

export function LedgerIncome({month,compact=false}:{month:string;compact?:boolean}) {
  const {positions,transactions}=useScoped()
  const today=brokerageDate()
  const calendar=useMemo(()=>buildDividendCalendar(positions,transactions,dividendStats(positions,transactions,today).bySymbol,month,today),[positions,transactions,month,today])
  return <div className={`mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 ${compact?'text-xs':'text-sm'}`} title={compact?'Income uses the selected account and month. Estimates use current shares and payment history; they are not confirmed payments.':undefined}><strong>{monthLabel(month)} dividends</strong><span className="num text-pos">{usd(calendar.receivedTotal)} received</span>{month>=today.slice(0,7)&&<span className="num text-muted">{usd(calendar.scheduledTotal)} estimated remaining</span>}<Link to="/dividends" className="text-xs font-semibold text-brand">View income details →</Link>{!compact&&<span className="w-full text-[11px] text-faint">Posted receipts and estimates use the selected account scope. Estimates reflect current shares and recent distributions; they are not confirmed payments.</span>}</div>
}

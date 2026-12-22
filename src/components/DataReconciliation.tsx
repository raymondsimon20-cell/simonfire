import { useMemo } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useScoped } from '../lib/store'
import { Link } from 'react-router-dom'
import { duplicateTransactionIds, isClosingSale } from '../lib/transaction-review'

// One line on Today: either everything passed, or a link to each kind of record
// that needs a decision.
export function DataReconciliation() {
  const { transactions } = useScoped()
  const checks = useMemo(() => [
    { label: 'possible duplicate', count: duplicateTransactionIds(transactions).size, to: '/transactions?review=duplicates' },
    { label: 'dividend missing a symbol', plural: 'dividends missing a symbol', count: transactions.filter((row) => row.type === 'Dividend' && !row.symbol).length, to: '/transactions?review=missing-symbol' },
    { label: 'sale missing P/L', plural: 'sales missing P/L', count: transactions.filter((row) => isClosingSale(row) && row.pl == null).length, to: '/transactions?review=missing-pl' },
  ].filter((check) => check.count > 0), [transactions])

  return <section className="card mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
    {checks.length
      ? <><span className="flex items-center gap-2 font-medium"><AlertTriangle size={16} className="text-[#e1c887]"/>Records to check</span>
        {checks.map(({ label, plural, count, to }) => <Link key={to} to={to} className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted hover:border-brand/40 hover:text-ink"><span className="num font-semibold text-ink">{count}</span> {count === 1 ? label : plural ?? `${label}s`} →</Link>)}</>
      : <span className="flex items-center gap-2 text-muted"><CheckCircle2 size={16} className="text-pos"/>Data checks passed</span>}
    <Link to="/data-quality" className="ml-auto text-xs font-semibold text-brand">Data quality</Link>
  </section>
}

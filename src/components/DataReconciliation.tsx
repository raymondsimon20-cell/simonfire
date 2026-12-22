import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useScoped } from '../lib/store'
import { Link } from 'react-router-dom'
import { dataIssues } from '../lib/data-issues'

// The one place Today mentions record problems. Nothing to fix, nothing shown.
export function DataReconciliation() {
  const { transactions } = useScoped()
  const issues = useMemo(() => dataIssues(transactions), [transactions])
  if (!issues.length) return null

  return <section className="card mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
    <span className="flex items-center gap-2 font-medium"><AlertTriangle size={16} className="text-[#e1c887]"/>Worth fixing</span>
    {issues.map(({ key, label, count, to }) => <Link key={key} to={to} className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted hover:border-brand/40 hover:text-ink"><span className="num font-semibold text-ink">{count}</span> {label} →</Link>)}
  </section>
}

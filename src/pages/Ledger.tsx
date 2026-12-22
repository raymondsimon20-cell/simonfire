import { Fragment, useMemo, useState } from 'react'
import { Search, ArrowUpRight, ArrowDownRight, RefreshCcw, ArrowLeftRight, ChevronDown, Plus, X, Tags, Trash2, ListChecks, Check } from 'lucide-react'
import { useScoped, useStore } from '../lib/store'
import { ledgerKpis, groupByMonth } from '../lib/calc'
import { usd, qty, shortDate, monthLabel } from '../lib/format'
import { KpiCard, PageHeader, Badge, Button } from '../components/ui'
import { TransactionDrawer } from '../components/TransactionDrawer'
import type { Transaction, TxnType } from '../lib/types'
import { normalizeTransactionPattern } from '../lib/transaction-classification'
import { useToast } from '../components/Toast'
import clsx from 'clsx'

const OPEN_MONTHS = 3 // months expanded by default
const PAGE = 100 // rows shown per month before "Show more"
const CATEGORIES = ['Dividend', 'Interest', 'Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Transfer', 'Fee', 'Tax Withholding', 'Corporate Action', 'Buy', 'Sell', 'Other']

export default function Ledger() {
  const { transactions, accounts } = useScoped()
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [category, setCategory] = useState('all')
  const [symbol, setSymbol] = useState('')
  const [search, setSearch] = useState('')
  // Months are keyed by "ym". Only the newest few months start expanded, and
  // each expanded month pages its rows, so a multi-year ledger (thousands of
  // rows) no longer renders in one shot.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [rowLimit, setRowLimit] = useState<Record<string, number>>({})
  const [selected, setSelected] = useState<Transaction | null>(null)

  const accName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ''

  const filtered = useMemo(
    () =>
      transactions.filter((t) => {
        if (category !== 'all' && t.type !== category) return false
        if (symbol && !(t.symbol ?? '').toLowerCase().includes(symbol.toLowerCase())) return false
        if (from && t.date < from) return false
        if (to && t.date > to) return false
        if (search && !t.description.toLowerCase().includes(search.toLowerCase())) return false
        return true
      }),
    [transactions, category, symbol, from, to, search],
  )

  const kpis = useMemo(() => ledgerKpis(filtered), [filtered])
  const groups = useMemo(() => groupByMonth(filtered), [filtered])
  const isOpen = (ym: string, index: number) => collapsed[ym] == null ? index < OPEN_MONTHS : !collapsed[ym]
  const filtering = Boolean(from || to || category !== 'all' || symbol || search)

  return (
    <div>
      <PageHeader title="Ledger" subtitle="Complete transaction ledger" />

      <RulesPanel presetContains={search} matchCount={filtered.length} />
      <CategoryCleanup />

      <div className="card mb-4 flex flex-wrap items-center gap-3">
        <label className="flex w-full min-w-0 items-center gap-2 text-sm text-muted sm:w-auto">
          Date:
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm outline-none [color-scheme:dark]" />
          <span className="text-faint">–</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-surface-2 px-2 py-2 text-sm outline-none [color-scheme:dark]" />
        </label>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none">
          <option value="all">Category</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <span className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Symbol" className="w-32 rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-3 text-sm outline-none" />
        </span>
        <span className="relative flex-1 min-w-[180px]">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search transactions…" className="w-full rounded-lg border border-border bg-surface-2 py-2 pl-8 pr-3 text-sm outline-none" />
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard label="Total Inflows" value={usd(kpis.totalInflows, { sign: true })} valueClass="text-pos" sub={`${kpis.inflowCount.toLocaleString()} transactions`} icon={<ArrowUpRight size={20} />} tile="green" />
        <KpiCard label="Total Expenses" value={usd(-kpis.totalExpenses, { sign: true })} valueClass="text-neg" sub={`${kpis.expenseCount.toLocaleString()} transactions`} icon={<ArrowDownRight size={20} />} tile="orange" info="Bills, fees, interest, withdrawals." />
        <KpiCard label="Capital Deployed" value={usd(-kpis.capitalDeployed, { sign: true })} valueClass="text-[#b18aff]" sub={`${kpis.capitalCount.toLocaleString()} transactions`} icon={<RefreshCcw size={20} />} tile="purple" info="Cash used to buy positions." />
        <KpiCard label="Net Cash Movement" value={usd(kpis.netCashMovement, { sign: true })} valueClass={kpis.netCashMovement >= 0 ? 'text-pos' : 'text-neg'} sub={`${kpis.totalCount.toLocaleString()} transactions total`} icon={<ArrowLeftRight size={20} />} tile="blue" />
      </div>

      <div className="card mt-4 overflow-x-auto p-0">
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="border-b border-border-soft text-left text-xs text-muted">
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Account</th>
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-4 py-3 font-medium">Symbol</th>
              <th className="px-4 py-3 font-medium">Description</th>
              <th className="px-4 py-3 text-right font-medium">Cash Impact</th>
              <th className="px-4 py-3 text-right font-medium">Units</th>
              <th className="px-4 py-3 font-medium">Tags</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g, index) => {
              const open = isOpen(g.ym, index) || (filtering && collapsed[g.ym] == null)
              const limit = rowLimit[g.ym] ?? PAGE
              const hidden = Math.max(0, g.rows.length - limit)
              return (
                <Fragment key={g.ym}>
                  <tr
                    className="cursor-pointer border-b border-border-soft bg-surface-2/50 hover:bg-surface-2/80"
                    onClick={() => setCollapsed((c) => ({ ...c, [g.ym]: open }))}
                  >
                    <td className="px-4 py-3 font-semibold" colSpan={3}>
                      <span className="flex items-center gap-2">
                        <ChevronDown size={15} className={clsx('transition-transform', !open && '-rotate-90')} />
                        {monthLabel(g.ym)} <span className="text-faint">({g.count.toLocaleString()})</span>
                      </span>
                    </td>
                    <td className="num whitespace-nowrap px-4 py-3 text-right text-xs" colSpan={3}>
                      <span className="text-faint">In </span><span className="text-pos">{usd(g.inflows, { sign: true })}</span>
                      <span className="mx-2 text-border">·</span>
                      <span className="text-faint">Out </span><span className="text-neg">{usd(-g.expenses, { sign: true })}</span>
                      <span className="mx-2 text-border">·</span>
                      <span className="text-faint">Deployed </span><span className="text-[#b18aff]">{usd(-g.deployed, { sign: true })}</span>
                    </td>
                    <td className="num whitespace-nowrap px-4 py-3 text-right text-xs font-semibold" colSpan={2}>
                      <span className="font-normal text-muted">Net </span>
                      <span className={g.net >= 0 ? 'text-pos' : 'text-neg'}>{usd(g.net, { sign: true })}</span>
                    </td>
                  </tr>
                  {open &&
                    g.rows.slice(0, limit).map((t) => (
                      <LedgerRow key={t.id} t={t} account={accName(t.accountId)} onOpen={setSelected} />
                    ))}
                  {open && hidden > 0 && (
                    <tr className="border-b border-border-soft">
                      <td colSpan={8} className="px-4 py-2.5 text-center text-xs text-faint">
                        Showing {limit.toLocaleString()} of {g.rows.length.toLocaleString()} in {monthLabel(g.ym)}.{' '}
                        <button onClick={() => setRowLimit((r) => ({ ...r, [g.ym]: limit + PAGE }))} className="font-semibold text-brand">Show {Math.min(PAGE, hidden)} more</button>
                        {hidden > PAGE && <>{' · '}<button onClick={() => setRowLimit((r) => ({ ...r, [g.ym]: g.rows.length }))} className="font-semibold text-brand">Show all</button></>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {groups.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-muted">No transactions match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {groups.length > OPEN_MONTHS && !filtering && (
        <p className="mt-2 text-right text-[11px] text-faint">Older months are collapsed — click a month to expand it.</p>
      )}

      <TransactionDrawer txn={selected} onClose={() => setSelected(null)} />
    </div>
  )
}

// Collapse a description to a stable pattern by dropping account numbers, masks,
// and long digit runs, so "OVERDRAFT TO INVESTOR CHECKING 3142" and "…3143"
// group together.
const CLEANUP_CATS: TxnType[] = ['Dividend', 'Interest', 'Contribution', 'W-2', 'Loan', 'Withdrawal', 'Bill Payment', 'Transfer', 'Fee', 'Tax Withholding', 'Corporate Action']

// Surfaces every transaction still sitting in the catch-all "Other" category,
// grouped by description pattern, and lets you categorize each group in one
// click — which creates a tag rule so it also sticks for future syncs.
function CategoryCleanup() {
  const { data, addRule } = useStore()
  const [open, setOpen] = useState(false)
  const [edits, setEdits] = useState<Record<string, { contains: string; type: string }>>({})
  const [direction, setDirection] = useState<'all' | 'positive' | 'negative' | 'zero'>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkType, setBulkType] = useState('')
  const { push } = useToast()

  const groups = useMemo(() => {
    const m = new Map<string, { key: string; pattern: string; direction: 'positive' | 'negative' | 'zero'; count: number; total: number }>()
    for (const t of data.transactions) {
      if (t.type !== 'Other') continue
      const pattern = normalizeTransactionPattern(t.description) || t.description.toUpperCase()
      const cashDirection = t.amount > 0 ? 'positive' : t.amount < 0 ? 'negative' : 'zero'
      const key = `${cashDirection}|${pattern}`
      const g = m.get(key) ?? { key, pattern, direction: cashDirection, count: 0, total: 0 }
      g.count++
      g.total += t.amount
      m.set(key, g)
    }
    return [...m.values()].sort((a, b) => b.count - a.count || Math.abs(b.total) - Math.abs(a.total))
  }, [data.transactions])

  const visibleGroups = direction === 'all' ? groups : groups.filter((g) => g.direction === direction)

  const totalOther = groups.reduce((s, g) => s + g.count, 0)

  const setEdit = (pattern: string, patch: Partial<{ contains: string; type: string }>) =>
    setEdits((prev) => {
      const base = prev[pattern] ?? { contains: pattern, type: '' }
      return { ...prev, [pattern]: { ...base, ...patch } }
    })

  const apply = (g: (typeof groups)[number], forcedType?: string, quiet = false) => {
    const e = edits[g.key] ?? { contains: g.pattern, type: '' }
    const contains = (e.contains || g.pattern).trim()
    const nextType = forcedType || e.type
    if (!contains || !nextType) return
    addRule({ contains, tag: '', setType: nextType as TxnType, amountDirection: g.direction, enabled: true })
    setEdits((prev) => {
      const n = { ...prev }
      delete n[g.key]
      return n
    })
    setSelected((prev) => {
      const n = new Set(prev)
      n.delete(g.key)
      return n
    })
    if (!quiet) push('Category rule saved', 'success', `${g.count} transaction${g.count === 1 ? '' : 's'} classified as ${nextType}`)
  }

  const applySelected = () => {
    if (!bulkType) return
    const chosen = groups.filter((g) => selected.has(g.key))
    const count = chosen.reduce((sum, g) => sum + g.count, 0)
    chosen.forEach((g) => apply(g, bulkType, true))
    push('Bulk classification saved', 'success', `${count} transactions · rules will persist after sync`)
    setBulkType('')
  }

  return (
    <div className="card mb-4 p-0">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-5 py-3.5 text-left">
        <ListChecks size={17} className={totalOther > 0 ? 'text-[#f0a94a]' : 'text-brand'} />
        <span className="font-semibold">Clean Up Categories</span>
        <span className={clsx('rounded-md px-1.5 py-0.5 text-xs', totalOther > 0 ? 'bg-[#2a2010] text-[#f0a94a]' : 'bg-surface-2 text-faint')}>
          {totalOther}
        </span>
        <span className="text-xs text-faint">
          {totalOther > 0 ? `uncategorized across ${groups.length} pattern${groups.length === 1 ? '' : 's'}` : 'everything categorized'}
        </span>
        <ChevronDown size={16} className={clsx('ml-auto text-faint transition-transform', !open && '-rotate-90')} />
      </button>

      {open && (
        <div className="border-t border-border-soft p-5">
          {groups.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted">
              <Check size={16} className="text-brand" /> Nothing sitting in “Other” — all transactions are categorized.
            </div>
          ) : (
            <>
              <p className="mb-4 text-xs text-faint">
                Groups are split by description and cash direction, so the same Schwab label can be treated differently when money comes in or goes out. Select several rows to label them together.
              </p>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {(['all', 'positive', 'negative', 'zero'] as const).map((d) => (
                  <button key={d} onClick={() => setDirection(d)} className={clsx('rounded-lg border px-3 py-1.5 text-xs capitalize', direction === d ? 'border-brand bg-brand/10 text-ink' : 'border-border text-muted hover:bg-surface-2')}>
                    {d === 'all' ? 'All' : d === 'positive' ? 'Inflows +' : d === 'negative' ? 'Outflows −' : 'Zero cash'}
                  </button>
                ))}
                <span className="ml-auto text-xs text-faint">{visibleGroups.length} groups</span>
              </div>
              {selected.size > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand/40 bg-brand/5 p-3">
                  <span className="text-sm font-medium">{selected.size} selected</span>
                  <select value={bulkType} onChange={(e) => setBulkType(e.target.value)} className="rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-ink outline-none">
                    <option value="">Set category…</option>
                    {CLEANUP_CATS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <Button variant="primary" onClick={applySelected}>Apply to selected</Button>
                  <button onClick={() => setSelected(new Set())} className="text-xs text-muted hover:text-ink">Clear</button>
                </div>
              )}
              <div className="space-y-2">
                {visibleGroups.map((g) => {
                  const e = edits[g.key] ?? { contains: g.pattern, type: '' }
                  return (
                    <div key={g.key} className={clsx('flex flex-wrap items-center gap-3 rounded-lg border bg-surface-2/40 px-3 py-2.5 text-sm', selected.has(g.key) ? 'border-brand/60' : 'border-border-soft')}>
                      <input type="checkbox" checked={selected.has(g.key)} onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n })} className="h-4 w-4 rounded-full accent-[#3b82f6]" aria-label={`Select ${g.pattern}`} />
                      <span className="rounded-md bg-surface px-2 py-0.5 text-xs text-muted">{g.count}×</span>
                      <span className={clsx('num text-xs', g.total >= 0 ? 'text-pos' : 'text-neg')}>{usd(g.total, { sign: true })}</span>
                      <input
                        value={e.contains}
                        onChange={(ev) => setEdit(g.key, { contains: ev.target.value })}
                        className="min-w-[220px] flex-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-brand"
                      />
                      <span className="text-faint">→</span>
                      <select
                        value={e.type}
                        onChange={(ev) => setEdit(g.key, { type: ev.target.value })}
                        className="rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-ink outline-none"
                      >
                        <option value="">Set category…</option>
                        {CLEANUP_CATS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <Button variant="primary" onClick={() => apply(g)}>Apply</Button>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function RulesPanel({ presetContains, matchCount }: { presetContains: string; matchCount: number }) {
  const { data, addRule, updateRule, removeRule } = useStore()
  const rules = data.tagRules ?? []
  const [open, setOpen] = useState(false)
  const [contains, setContains] = useState('')
  const [tag, setTag] = useState('')
  const [setType, setSetType] = useState('')

  const add = () => {
    const c = contains.trim()
    const t = tag.trim()
    if (!c || (!t && !setType)) return
    addRule({ contains: c, tag: t, setType: (setType || undefined) as TxnType | undefined, enabled: true })
    setContains('')
    setTag('')
    setSetType('')
  }

  return (
    <div className="card mb-4 p-0">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-5 py-3.5 text-left">
        <Tags size={17} className="text-brand" />
        <span className="font-semibold">Tag Rules</span>
        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-faint">{rules.length}</span>
        <span className="text-xs text-faint">auto-apply to existing &amp; future transactions</span>
        <ChevronDown size={16} className={clsx('ml-auto text-faint transition-transform', !open && '-rotate-90')} />
      </button>

      {open && (
        <div className="border-t border-border-soft p-5">
          {/* Add rule */}
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-muted">
              <div className="mb-1">Description contains</div>
              <input
                value={contains}
                onChange={(e) => setContains(e.target.value)}
                placeholder="e.g. BEST EGG"
                className="w-48 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              />
            </label>
            <label className="text-xs text-muted">
              <div className="mb-1">Apply tag</div>
              <input
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="e.g. Loan payment"
                className="w-40 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none focus:border-brand"
              />
            </label>
            <label className="text-xs text-muted">
              <div className="mb-1">Set category (optional)</div>
              <select value={setType} onChange={(e) => setSetType(e.target.value)} className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none">
                <option value="">— leave as is —</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <Button variant="primary" onClick={add}><Plus size={15} /> Add rule</Button>
            {presetContains.trim() && (
              <button
                onClick={() => setContains(presetContains.trim())}
                className="text-xs text-brand hover:underline"
                title={`Use your current search (${matchCount} matching now)`}
              >
                Use search “{presetContains.trim()}” ({matchCount})
              </button>
            )}
          </div>

          {/* Existing rules */}
          {rules.length > 0 && (
            <div className="mt-4 space-y-2">
              {rules.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border-soft bg-surface-2/40 px-3 py-2 text-sm">
                  <input type="checkbox" checked={r.enabled} onChange={(e) => updateRule(r.id, { enabled: e.target.checked })} className="h-4 w-4 accent-[#3fd88a]" />
                  <span className="text-muted">contains</span>
                  <span className="rounded-md bg-surface px-2 py-0.5 font-mono text-xs">{r.contains}</span>
                  <span className="text-faint">→</span>
                  {r.tag && <span className="rounded-md bg-[#123024] px-2 py-0.5 text-xs font-medium text-[#3fd88a]">{r.tag}</span>}
                  {r.setType && <span className="text-xs text-muted">set <Badge>{r.setType}</Badge></span>}
                  {r.amountDirection && <span className="rounded-md bg-surface px-2 py-0.5 text-xs capitalize text-faint">{r.amountDirection} amounts only</span>}
                  <button onClick={() => removeRule(r.id)} className="ml-auto text-faint hover:text-neg"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs text-faint">
            Rules match on the transaction description (case-insensitive) and apply automatically on every sync. Rules created in category cleanup also preserve the selected cash direction.
          </p>
        </div>
      )}
    </div>
  )
}

function LedgerRow({
  t,
  account,
  onOpen,
}: {
  t: Transaction
  account: string
  onOpen: (t: Transaction) => void
}) {
  const { addTag, removeTag } = useStore()
  const [editing, setEditing] = useState(false)
  const [val, setVal] = useState('')

  const commit = () => {
    if (val.trim()) addTag(t.id, val.trim())
    setVal('')
    setEditing(false)
  }

  return (
    <tr
      onClick={() => onOpen(t)}
      className="cursor-pointer border-b border-border-soft hover:bg-surface-2/40"
    >
      <td className="whitespace-nowrap px-4 py-3 text-muted">{shortDate(t.date)}</td>
      <td className="px-4 py-3 text-xs text-muted">{account}</td>
      <td className="px-4 py-3"><Badge>{t.type}</Badge></td>
      <td className="px-4 py-3 font-semibold">{t.symbol ?? '—'}</td>
      <td className="max-w-[280px] truncate px-4 py-3 text-muted">{t.description}</td>
      <td className={clsx('num px-4 py-3 text-right font-medium', t.amount > 0 ? 'text-pos' : t.amount < 0 ? 'text-neg' : 'text-faint')}>
        {t.amount === 0 ? usd(0) : usd(t.amount, { sign: true })}
      </td>
      <td className="num px-4 py-3 text-right">{t.units ? qty(t.units) : '—'}</td>
      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-1">
          {t.tags.map((tag) => (
            <span key={tag} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
              {tag}
              <button onClick={() => removeTag(t.id, tag)}>
                <X size={11} className="hover:text-neg" />
              </button>
            </span>
          ))}
          {editing ? (
            <input
              autoFocus
              value={val}
              onChange={(e) => setVal(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit()
                if (e.key === 'Escape') {
                  setVal('')
                  setEditing(false)
                }
              }}
              placeholder="Search or create…"
              className="w-32 rounded-md border border-brand bg-surface-2 px-2 py-1 text-xs outline-none"
            />
          ) : (
            <button
              onClick={() => setEditing(true)}
              className="grid h-5 w-5 place-items-center rounded-md text-faint hover:bg-surface-2 hover:text-ink"
            >
              <Plus size={13} />
            </button>
          )}
        </div>
      </td>
    </tr>
  )
}

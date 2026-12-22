import type { ReactNode } from 'react'
import clsx from 'clsx'
import { pct, posNeg, usd } from '../lib/format'

// ---- KPI card with tinted icon tile ----
export type Tile = 'green' | 'blue' | 'orange' | 'purple' | 'teal' | 'red'

const tileBg: Record<Tile, string> = {
  green: 'bg-[#123024] text-[#34d17d]',
  blue: 'bg-[#10233f] text-[#5aa2ff]',
  orange: 'bg-[#35240f] text-[#f0a94a]',
  purple: 'bg-[#241a3a] text-[#b18aff]',
  teal: 'bg-[#0e2e2e] text-[#3fd6c8]',
  red: 'bg-[#33161d] text-[#f2607a]',
}

export function KpiCard({
  label,
  value,
  icon,
  tile = 'blue',
  sub,
  info,
  valueClass,
}: {
  label: string
  value: ReactNode
  icon?: ReactNode
  tile?: Tile
  sub?: ReactNode
  info?: string
  valueClass?: string
}) {
  return (
    <div className="card group p-4 fadein transition-transform duration-200 hover:-translate-y-0.5 sm:p-5">
      <div className="flex items-start justify-between">
        {icon && (
          <div className={clsx('grid h-9 w-9 place-items-center rounded-xl opacity-90 ring-1 ring-white/[0.04] sm:h-10 sm:w-10', tileBg[tile])}>
            {icon}
          </div>
        )}
        {info && (
          <span
            title={info}
            className="grid h-5 w-5 cursor-help place-items-center rounded-full border border-border text-[10px] text-faint"
          >
            i
          </span>
        )}
      </div>
      <div className="mt-4 text-[10px] font-medium uppercase tracking-[0.09em] text-muted sm:mt-5 sm:text-[11px]">{label}</div>
      <div className={clsx('num mt-1.5 text-[20px] font-medium tracking-[-0.04em] sm:text-[25px]', valueClass)}>{value}</div>
      {sub && <div className="mt-1 text-xs text-faint">{sub}</div>}
    </div>
  )
}

// Compact KPI without the icon tile — for statement/audit pages where eight
// metrics sit in a grid. Shares the label/value treatment with KpiCard so the
// two read as one system.
export function StatCard({
  label,
  value,
  sub,
  valueClass,
  right,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  valueClass?: string
  right?: ReactNode
  className?: string
}) {
  return (
    <div className={clsx('card fadein p-4 sm:p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-muted sm:text-[11px]">{label}</div>
        {right}
      </div>
      <div className={clsx('num mt-2 text-[19px] font-medium tracking-[-0.03em] sm:text-[22px]', valueClass)}>{value}</div>
      {sub && <div className="mt-1 text-xs text-faint">{sub}</div>}
    </div>
  )
}

export function Card({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return <div className={clsx('card p-5', className)}>{children}</div>
}

export function PageHeader({
  title,
  subtitle,
  right,
}: {
  title: string
  subtitle?: string
  right?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-[29px] font-semibold tracking-[-0.035em] text-ink sm:text-[34px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {right && <div className="flex items-center gap-2">{right}</div>}
    </div>
  )
}

const badgeStyle: Record<string, string> = {
  Dividend: 'bg-[#123024] text-[#3fd88a]',
  Contribution: 'bg-[#10233f] text-[#5aa2ff]',
  'W-2': 'bg-[#123024] text-[#7fe3b0]',
  Loan: 'bg-[#38240f] text-[#e7c88f]',
  Buy: 'bg-[#10233f] text-[#5aa2ff]',
  Sell: 'bg-[#241a3a] text-[#b18aff]',
  Interest: 'bg-[#0e2e2e] text-[#3fd6c8]',
  'Bill Payment': 'bg-[#3a1a12] text-[#f08a5a]',
  Withdrawal: 'bg-[#33161d] text-[#f2607a]',
  Fee: 'bg-[#33161d] text-[#f2607a]',
  Other: 'bg-[#20293a] text-[#9fb0c9]',
  Active: 'bg-[#123024] text-[#3fd88a]',
  Margin: 'bg-[#3a1a12] text-[#f0a94a]',
}

export function Badge({ children }: { children: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium',
        badgeStyle[children] ?? 'bg-[#20293a] text-[#9fb0c9]',
      )}
    >
      {children}
    </span>
  )
}

export function Button({
  children,
  variant = 'ghost',
  onClick,
  className,
  type = 'button',
  disabled = false,
}: {
  children: ReactNode
  variant?: 'primary' | 'ghost'
  onClick?: () => void
  className?: string
  type?: 'button' | 'submit'
  disabled?: boolean
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all',
        variant === 'primary'
          ? 'bg-gradient-to-b from-[#d1b574] to-[#a98747] text-[#111318] shadow-[0_6px_20px_rgba(169,135,71,0.18)] hover:brightness-110'
          : 'border border-border bg-white/[0.025] text-ink hover:border-[#c7a96b]/30 hover:bg-white/[0.05]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  )
}

// Dollar change with its percentage stacked underneath, so wide tables fit
// without scrolling sideways. Pass null when a figure does not apply.
export function ChangeCell({ amount, pctValue, className = 'px-4 py-3' }: { amount: number | null; pctValue: number | null; className?: string }) {
  return (
    <td className={clsx('num whitespace-nowrap text-right leading-tight', className, amount == null ? 'text-faint' : posNeg(amount))}>
      {amount == null ? '—' : usd(amount, { sign: true })}
      {pctValue != null && <span className="block text-[11px] opacity-70">{pct(pctValue, { sign: true })}</span>}
    </td>
  )
}

export function Select({
  value,
  onChange,
  options,
  className,
}: {
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  className?: string
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={clsx(
        'rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink outline-none focus:border-brand',
        className,
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function Field({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="card grid place-items-center p-12 text-center text-sm text-muted">
      {children}
    </div>
  )
}

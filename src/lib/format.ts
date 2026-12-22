// Building an Intl formatter costs far more than using one, and a single table
// formats thousands of cells, so every formatter here is created once.
const usdCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const usdWhole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 })
const integer = new Intl.NumberFormat('en-US')
const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const dayFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const dayMonthFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const decimals = new Map<number, Intl.NumberFormat>()

export const usd = (n: number, opts: { sign?: boolean; cents?: boolean } = {}) => {
  const { sign = false, cents = true } = opts
  const s = (cents ? usdCents : usdWhole).format(Math.abs(n))
  if (sign) return `${n < 0 ? '-' : '+'}${s}`
  return n < 0 ? `-${s}` : s
}

export const pct = (n: number, opts: { sign?: boolean; digits?: number } = {}) => {
  const { sign = false, digits = 2 } = opts
  let v = n.toFixed(digits)
  // Never show "-0.0%": a value that rounds to zero is zero.
  if (/^-0(\.0+)?$/.test(v)) v = v.slice(1)
  if (sign) return `${v.startsWith('-') ? '' : '+'}${v}%`
  return `${v}%`
}

export const num = (n: number, digits = 4) => {
  let format = decimals.get(digits)
  if (!format) {
    format = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    decimals.set(digits, format)
  }
  return format.format(n)
}

/** Share counts: up to four decimals, without padding whole numbers ("45", "12.5"). */
export const qty = (n: number) => quantity.format(n)

export const intfmt = (n: number) => integer.format(n)

// Intl throws on an invalid date; keep showing "Invalid Date" for a bad record.
const formatDate = (format: Intl.DateTimeFormat, date: Date) =>
  Number.isNaN(date.getTime()) ? 'Invalid Date' : format.format(date)

export const shortDate = (iso: string) =>
  formatDate(dayFormat, new Date(iso + (iso.length <= 10 ? 'T00:00:00' : '')))

/** "Dec 22", for chart axes. */
export const dayMonth = (iso: string) => formatDate(dayMonthFormat, new Date(`${iso}T00:00:00`))

export const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return formatDate(monthFormat, new Date(y, m - 1, 1))
}

export const relTime = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.round(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`
  const days = Math.round(hrs / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export const posNeg = (n: number) => (n >= 0 ? 'text-pos' : 'text-neg')

// Contract subtitle for an option position, e.g. "Put $1 Sep 18, 2026".
export const optionLabel = (p: {
  optionType?: string
  strike?: number
  expiration?: string
  name?: string
}) => {
  const parts = [
    p.optionType ?? 'Option',
    p.strike != null ? `$${p.strike}` : '',
    p.expiration ? shortDate(p.expiration) : '',
  ].filter(Boolean)
  const s = parts.join(' ')
  return s || p.name || ''
}

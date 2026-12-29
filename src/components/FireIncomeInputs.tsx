import { DollarSign, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { annualizeFireIncome, fireOtherMonthlyIncome, FIRE_INCOME_PERIODS, type FireIncomeFrequency, type FireIncomeSource, type FireSettings } from '../lib/fire-model'
import { usd } from '../lib/format'
import { Button } from './ui'
import { FireNumberField, fireFieldClass } from './FireNumberField'

const frequencies: [FireIncomeFrequency, string][] = [['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['semimonthly', 'Twice a month'], ['monthly', 'Monthly'], ['yearly', 'Yearly']]
function Frequency({ label, value, onChange }: { label: string; value: FireIncomeFrequency; onChange: (value: FireIncomeFrequency) => void }) {
  return <label className="block text-xs text-muted">{label}<select value={value} onChange={event => onChange(event.target.value as FireIncomeFrequency)} className={fireFieldClass}>
    {frequencies.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>
}
function IncomeName({ label, value, onChange }: { label: string; value: string; onChange: (name: string) => void }) {
  const [draft, setDraft] = useState(value)
  const [editing, setEditing] = useState(false)
  return <label className="block text-xs text-muted">Income source name<input aria-label={label} value={editing ? draft : value} maxLength={80}
    onFocus={() => { setDraft(value); setEditing(true) }} onChange={event => setDraft(event.target.value)}
    onBlur={() => { setEditing(false); onChange(draft.trim() || 'Other income') }} className={fireFieldClass} /></label>
}

export function FireIncomeInputs({ settings, onChange, detectedAnnualSalary, detectedDescription }: {
  settings: FireSettings; onChange: (patch: Partial<FireSettings>) => void; detectedAnnualSalary?: number; detectedDescription: string
}) {
  const frequency = settings.salaryFrequency ?? 'yearly'
  const sources = settings.incomeSources ?? []
  const salaryMonthly = settings.annualSalary / 12
  const otherMonthly = fireOtherMonthlyIncome(settings)
  const patchSource = (id: string, patch: Partial<FireIncomeSource>) => onChange({ incomeSources: sources.map(source => source.id === id ? { ...source, ...patch } : source) })
  return <section aria-label="Income inputs" className="mb-5 rounded-xl border border-brand/20 bg-brand/[0.025] p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="flex items-center gap-2 font-semibold"><DollarSign size={16} className="text-brand" /> Income to invest</h3>
        <p className="mt-1 max-w-2xl text-xs text-muted">Enter take-home amounts available after taxes and deductions. Portfolio dividends are already modeled from your holdings.</p></div>
      <div className="text-right"><div className="text-xs text-faint">Starting monthly income</div><div className="num text-xl font-semibold text-brand" aria-live="polite">{usd(salaryMonthly + otherMonthly)}<span className="text-xs text-muted"> /mo</span></div></div>
    </div>
    <div className="mt-4 grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <FireNumberField label="Take-home salary ($)" value={+(settings.annualSalary / FIRE_INCOME_PERIODS[frequency]).toFixed(2)} max={10_000_000 / FIRE_INCOME_PERIODS[frequency]} step={0.01}
        onChange={amount => onChange({ annualSalary: annualizeFireIncome(amount, frequency), salarySource: 'manual' })}
        hint={settings.salarySource === 'manual' ? 'Your saved estimate. Syncing keeps your amount.' : detectedAnnualSalary != null ? 'Estimated from W-2 deposits. Edit to use your own amount.' : 'Enter your salary directly; tagged paychecks are optional.'} />
      <Frequency label="Salary frequency" value={frequency} onChange={salaryFrequency => onChange({ salaryFrequency })} />
      <div className="text-xs text-muted"><span>Salary equivalent</span><p className="num mt-2 font-semibold text-ink">{usd(salaryMonthly)}/mo · {usd(settings.annualSalary)}/yr</p>
        <Button className="mt-2" disabled={detectedAnnualSalary == null} onClick={() => detectedAnnualSalary != null && onChange({ annualSalary: detectedAnnualSalary, salarySource: 'w2-average' })}>Use W-2 deposit average</Button></div>
    </div>
    <p className="mt-3 text-[11px] text-faint">{detectedDescription}</p>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border-soft pt-4"><div><h4 className="text-sm font-semibold">Other recurring income</h4><p className="mt-1 text-xs text-faint">For example: partner pay, rental income, pension or side work. One-time bonuses go in Milestone adjustments.</p></div>
      <Button disabled={sources.length >= 20} onClick={() => onChange({ incomeSources: [...sources, { id: crypto.randomUUID(), name: 'Other income', amount: 0, frequency: 'monthly', enabled: true, startMonth: 1 }] })}><Plus size={14} /> Add income source</Button></div>
    <div className="mt-3 space-y-3">{sources.map((source, index) => <div key={source.id} className="rounded-lg border border-border-soft bg-surface/40 p-3">
      <div className="mb-3 flex items-center justify-between gap-3"><label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" aria-label={`Include income source ${index + 1}`} checked={source.enabled} onChange={event => patchSource(source.id, { enabled: event.target.checked })} /> Include in projection</label>
        <Button aria-label={`Remove income source ${index + 1}`} onClick={() => onChange({ incomeSources: sources.filter(row => row.id !== source.id) })}><Trash2 size={12} /> Remove</Button></div>
      <div className="grid gap-3 sm:grid-cols-3"><IncomeName label={`Income source name ${index + 1}`} value={source.name} onChange={name => patchSource(source.id, { name })} />
        <FireNumberField label={`Income amount ${index + 1} ($)`} value={+source.amount.toFixed(2)} max={10_000_000 / FIRE_INCOME_PERIODS[source.frequency]} step={0.01} onChange={amount => patchSource(source.id, { amount })} />
        <Frequency label={`Income frequency ${index + 1}`} value={source.frequency} onChange={next => patchSource(source.id, { amount: annualizeFireIncome(source.amount, source.frequency) / FIRE_INCOME_PERIODS[next], frequency: next })} /></div>
      <div className="mt-2 text-xs text-muted">{usd(annualizeFireIncome(source.amount, source.frequency) / 12)}/mo average{!source.enabled ? ' · excluded' : source.startMonth > 1 ? ` · starts month ${source.startMonth}` : ''}{source.endMonth != null ? ` · ends month ${source.endMonth}` : ''}</div>
      <details className="mt-3 text-xs text-muted"><summary className="cursor-pointer">Timing</summary><div className="mt-3 grid gap-3 sm:grid-cols-2">
        <FireNumberField label={`Income start month ${index + 1}`} value={source.startMonth} min={1} max={settings.months} onChange={startMonth => patchSource(source.id, { startMonth: Math.round(startMonth) })} />
        <FireNumberField label={`Income end month ${index + 1}`} value={source.endMonth} min={1} max={360} placeholder="Ongoing" onClear={() => patchSource(source.id, { endMonth: undefined })} onChange={endMonth => patchSource(source.id, { endMonth: Math.round(endMonth) })} />
      </div>{source.endMonth != null && source.endMonth < source.startMonth && <p role="alert" className="mt-2 text-neg">The end month is before the start month; this source will not contribute.</p>}</details>
    </div>)}</div>
    <div className="mt-4 grid gap-3 border-t border-border-soft pt-3 text-xs sm:grid-cols-3"><div className="text-muted">Salary / month<strong className="num mt-1 block text-ink">{usd(salaryMonthly)}</strong></div><div className="text-muted">Other income at month 1<strong className="num mt-1 block text-ink">{usd(otherMonthly)}</strong></div><div className="text-muted">Annualized starting income<strong className="num mt-1 block text-ink">{usd((salaryMonthly + otherMonthly) * 12)}</strong></div></div>
    <p className="mt-3 text-[11px] text-faint">Weekly and every-2-week amounts use 52 and 26 payments per year; the monthly model averages them. All included income is invested while within the equity limit and goes toward margin during a pause.</p>
  </section>
}

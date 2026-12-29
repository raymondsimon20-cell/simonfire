import { useState } from 'react'

export const fireFieldClass = 'mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-ink'

export function FireNumberField({ label, value, onChange, onClear, min = 0, max = 10000000, step = 1, hint, placeholder }: {
  label: string; value: number | undefined; onChange: (value: number) => void; onClear?: () => void
  min?: number; max?: number; step?: number; hint?: string; placeholder?: string
}) {
  const [draft, setDraft] = useState(String(value ?? ''))
  const [editing, setEditing] = useState(false)
  const [changed, setChanged] = useState(false)
  return <label className="block text-xs text-muted">{label}
    <input type="number" min={min} max={max} step={step} placeholder={placeholder} value={editing ? draft : value ?? ''}
      onFocus={() => { setDraft(String(value ?? '')); setEditing(true); setChanged(false) }} onChange={event => { setDraft(event.target.value); setChanged(true) }}
      onBlur={() => { setEditing(false); if (!changed) return; if (!draft.trim()) { onClear?.(); return } const n = Number(draft); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))) }}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} className={fireFieldClass} />
    {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
  </label>
}

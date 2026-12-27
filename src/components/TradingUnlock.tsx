import { useEffect, useId, useState } from 'react'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { loadTradingSession, lockTrading, unlockTrading, type TradingSessionStatus } from '../lib/trading-session'
import { Button } from './ui'

export function TradingUnlock({ onChange }: { onChange?: () => void }) {
  const [status, setStatus] = useState<TradingSessionStatus | null>(null)
  const [key, setKey] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const id = useId()
  useEffect(() => {
    let active = true
    const refresh = async () => {
      const result = await loadTradingSession()
      if (!active) return
      if (result.ok) { setStatus(result.status); setError('') } else { setStatus(null); setError(result.message) }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('simonfire:trading-session', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh); window.removeEventListener('simonfire:trading-session', refresh) }
  }, [attempt])
  const change = async (action: 'unlock' | 'lock') => {
    if (busy) return
    setBusy(true); setError('')
    const supplied = key
    setKey('')
    const result = await (action === 'unlock' ? unlockTrading(supplied) : lockTrading())
    if (result.ok) { setStatus(result.status); window.dispatchEvent(new Event('simonfire:trading-session')); onChange?.() } else { setError(result.message); if (action === 'lock') { setStatus(null); window.dispatchEvent(new Event('simonfire:trading-session')); onChange?.() } }
    setBusy(false)
  }
  return <section aria-label="Trading access" className="my-3 rounded-lg border border-border-soft bg-surface-2/40 p-3 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      {status?.unlocked ? <ShieldCheck size={15} className="text-pos" /> : <LockKeyhole size={15} className="text-brand" />}
      <strong>{status?.unlocked ? 'Trading unlocked' : status?.configured === false ? 'Trading setup needed' : 'Unlock trading'}</strong>
      {status?.unlocked && <><span className="text-muted">This browser · up to 8 hours</span><Button className="ml-auto" onClick={() => void change('lock')} disabled={busy}>{busy ? 'Locking…' : 'Lock trading'}</Button></>}
    </div>
    {status?.configured && !status.unlocked && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void change('unlock') }}>
      <label htmlFor={id} className="min-w-0 flex-1 text-muted">Personal trading key<input id={id} aria-label="Personal trading key" type="password" autoComplete="off" value={key} disabled={busy} onChange={event => setKey(event.target.value)} className="mt-1 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-ink" /></label>
      <Button type="submit" variant="primary" disabled={busy || !key}>{busy ? 'Unlocking…' : 'Unlock trading'}</Button>
      <p className="basis-full text-faint">Unlocking allows previews. Each order still needs your confirmation.</p>
    </form>}
    {status?.configured === false && <div className="mt-2 leading-5 text-muted">Set up a private trading key in Netlify before using Schwab previews or orders. <details className="mt-1 text-faint"><summary className="cursor-pointer">Deployment setup</summary>Set <code>SIMONFIRE_TRADING_KEY</code> to a unique random key of at least 24 characters, then redeploy. The separate live-order switch must also be enabled for submission.</details></div>}
    {!status && !error && <p className="mt-2 text-faint">Checking trading access…</p>}
    {error && <p role="alert" className="mt-2 text-neg">{error} <button type="button" onClick={() => setAttempt(value => value + 1)} className="font-semibold text-brand">Check access again</button></p>}
  </section>
}

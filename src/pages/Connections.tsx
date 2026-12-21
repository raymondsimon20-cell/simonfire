import { lazy, Suspense, useEffect, useState } from 'react'
import { Building2, Upload, Wallet } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { useStore } from '../lib/store'
import { relTime } from '../lib/format'
import { schwabLoginUrl } from '../lib/api'
import { useSchwabSync } from '../lib/schwab-sync-context'
import { PageHeader, Button, Badge } from '../components/ui'
import { SchwabSyncButton } from '../components/SchwabSyncButton'
import { StatementImportStatus } from '../components/StatementImportStatus'
import { useConfirmDialog } from '../components/ConfirmDialog'
import { dividendLookupStatus } from '../lib/dividend-lookup-status'

const ImportModal = lazy(() => import('../components/ImportModal').then((module) => ({ default: module.ImportModal })))

export default function Connections() {
  const { data } = useStore()
  const shared = useSchwabSync()
  const dialogs = useConfirmDialog()
  const [importOpen, setImportOpen] = useState(false)
  const [params, setParams] = useSearchParams()
  const [authorizationMessage, setAuthorizationMessage] = useState(() => {
    const result = params.get('connected')
    return result && result !== '1' ? 'Schwab authorization was canceled or could not be completed. Connect Schwab to try again. Your saved data is unchanged.' : ''
  })
  const callback = params.get('connected')
  const busy = ['checking', 'syncing', 'disconnecting'].includes(shared.phase)
  const allEvents = data.connections.flatMap((connection) => connection.events).sort((a, b) => b.at.localeCompare(a.at))
  const lastSync = data.source === 'sample' ? undefined : data.accountSyncCoverage?.map((row) => row.syncedAt).filter(Boolean).sort().at(-1)
  const status = shared.phase === 'checking' ? 'Checking connection'
    : shared.phase === 'disconnecting' ? 'Disconnecting'
    : shared.needsReconnect ? 'Reconnect needed'
    : shared.phase === 'syncing' ? 'Syncing'
    : shared.phase === 'error' ? (shared.connected ? 'Connected · sync issue' : 'Connection issue')
    : shared.connected ? 'Connected' : 'Not connected'

  useEffect(() => {
    if (callback === null) return
    const next = new URLSearchParams(params)
    next.delete('connected')
    setParams(next, { replace: true })
  }, [callback, params, setParams])

  const disconnect = async () => {
    if (busy) return
    const confirmed = await dialogs.confirm('Disconnect Schwab?', 'Stop live syncing with Schwab? Your saved accounts, imported statements, and transaction history will remain.', 'Disconnect Schwab')
    if (confirmed) {
      setAuthorizationMessage('')
      await shared.disconnect()
    }
  }

  return (
    <div>
      <PageHeader title="Schwab" subtitle="Keep your Schwab accounts up to date" right={
        <Button onClick={() => setImportOpen(true)}><Upload size={15} /> Import PDF / CSV</Button>
      } />

      <div className="card mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#10233f] text-[#5aa2ff]"><Building2 size={20} /></div>
            <div><h2 className="font-semibold">Charles Schwab</h2><div className="mt-1"><Badge>{status}</Badge></div></div>
          </div>
          <SchwabSyncButton />
        </div>
        <p role="status" className="mt-4 text-sm text-muted">{shared.message || (shared.connected ? 'Sync your authorized Schwab accounts.' : 'Connect Schwab to sync balances, positions, and recent activity.')}</p>
        {authorizationMessage && <div className="mt-3 flex items-start justify-between gap-3 rounded-lg bg-surface-2 p-3 text-xs text-muted" role="status"><p>{authorizationMessage}</p><button className="shrink-0 text-brand" onClick={() => setAuthorizationMessage('')}>Dismiss</button></div>}
        <p className="mt-2 text-xs text-faint">Last Schwab sync: {lastSync ? relTime(lastSync) : 'No recorded sync'}</p>
        <details className="mt-5 border-t border-border-soft pt-4">
          <summary className="cursor-pointer text-sm text-muted">Advanced connection options</summary>
          <p className="mt-3 text-xs text-faint">Choose which accounts Schwab authorizes, or disconnect live syncing while keeping your saved portfolio.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => { setAuthorizationMessage(''); window.location.href = schwabLoginUrl }}>Manage authorized accounts</Button>
            <Button disabled={busy || (!shared.connected && !shared.needsReconnect)} onClick={() => { void disconnect() }}>Disconnect Schwab</Button>
          </div>
        </details>
      </div>

      <div className="card mb-6">
        <h2 className="font-semibold">Saved accounts</h2>
        <p className="mt-1 text-xs text-faint">Saved accounts remain available when Schwab is disconnected.</p>
        <div className="mt-4 space-y-2">
          {data.accounts.map((account) => <div key={account.id} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-3"><Wallet size={16} className="text-muted" /><div><div className="text-sm font-medium">{account.name}</div>{account.mask && <div className="text-xs text-faint">····{account.mask}</div>}</div></div>)}
          {data.accounts.length === 0 && <p className="text-sm text-muted">Connect Schwab or import a statement to get started.</p>}
        </div>
        {data.accounts.length > 0 && <details className="mt-4 border-t border-border-soft pt-4">
          <summary className="cursor-pointer text-sm text-muted">Account details</summary>
          <p className="mt-3 text-xs text-faint">Sync requests one year of transactions for each authorized account. Older history and historical balances may require statements or exports.</p>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead><tr className="border-b border-border-soft text-left text-xs text-muted"><th className="py-2">Account</th><th>Last requested history</th><th>Returned positions / transactions</th><th>Dividends missing tickers</th></tr></thead><tbody>{data.accounts.map((account) => {
          const coverage = data.accountSyncCoverage?.find((row) => row.accountId === account.id)
          const lookup = dividendLookupStatus(data.transactions, account.id)
          return <tr key={account.id} className="border-b border-border-soft"><td className="py-3 font-medium">{account.name}</td><td className="text-xs text-muted">{coverage ? <>{coverage.from} – {coverage.to}<div className="mt-1 text-faint">{relTime(coverage.syncedAt)} · {coverage.method}</div></> : 'Not returned by the latest sync; saved data retained'}</td><td className="num">{coverage ? `${coverage.positionCount} / ${coverage.transactionCount}` : 'Sync to verify'}</td><td className={clsx('num py-3', lookup.missing ? 'text-[#f0a94a]' : 'text-pos')}>{lookup.missing}<div className="mt-1 text-xs text-muted">{lookup.missing === 0 ? 'All dividend tickers assigned' : <>{lookup.deferred > 0 && <div>{lookup.deferred} queued for the next sync</div>}{lookup.unavailable > 0 && <div>{lookup.unavailable} unavailable · retry sync</div>}{lookup.unmatched > 0 && <div>{lookup.unmatched} checked · Schwab returned no matching ticker</div>}{lookup.missing > lookup.deferred + lookup.unavailable + lookup.unmatched && <div>Review unassigned payments in Transactions</div>}</>}</div></td></tr>
        })}</tbody></table></div>
        <p className="mt-3 text-xs text-faint">Counts show what Schwab returned, not a guarantee of all historical activity. Sync also asks Schwab for missing dividend tickers using security identifiers, exact security names, and individual payment details. Manual corrections take precedence. Review remaining payments in Transactions → Review → Dividends missing tickers.</p>

        </details>}
      </div>

      <StatementImportStatus />

      <details className="card mb-6">
        <summary className="cursor-pointer text-sm font-semibold">Connection activity</summary>
        <div className="mt-4 space-y-2">
          {allEvents.map((event, index) => <div key={`${event.at}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm"><span className={event.kind === 'error' ? 'text-neg' : 'text-muted'}>{event.message}</span><span className="text-xs text-faint">{relTime(event.at)}</span></div>)}
          {allEvents.length === 0 && <p className="text-sm text-muted">No connection activity yet.</p>}
        </div>
      </details>

      {importOpen && <Suspense fallback={<p role="status" className="text-sm text-muted">Loading import…</p>}><ImportModal open onClose={() => setImportOpen(false)} /></Suspense>}
    </div>
  )
}

import { useEffect, useState } from 'react'
import {
  RefreshCw,
  Plus,
  Upload,
  History,
  Building2,
  MoreVertical,
  ChevronDown,
  Wallet,
  Eye,
  EyeOff,
  Info,
  Trash2,
  Zap,
  AlertTriangle,
} from 'lucide-react'
import { useStore } from '../lib/store'
import { relTime } from '../lib/format'
import { PageHeader, Button, Badge } from '../components/ui'
import { Modal } from '../components/Modal'
import { ImportModal } from '../components/ImportModal'
import { StatementImportStatus } from '../components/StatementImportStatus'
import { dividendLookupStatus } from '../lib/dividend-lookup-status'
import { schwabStatus, schwabSync, schwabDisconnect, schwabLoginUrl } from '../lib/api'
import clsx from 'clsx'
import { useToast } from '../components/Toast'
import { useConfirmDialog } from '../components/ConfirmDialog'

const BROKERS = [
  { name: 'E*TRADE', status: 'Available' },
  { name: 'Charles Schwab', status: 'Available' },
  { name: 'Fidelity', status: 'Available' },
  { name: 'Robinhood', status: 'Available' },
  { name: 'Interactive Brokers', status: 'Available' },
  { name: 'Webull', status: 'Coming Soon' },
  { name: 'tastytrade', status: 'Available' },
]

export default function Connections() {
  const { data, syncAll, syncConnection, removeConnection, applyImport } = useStore()
  const [modal, setModal] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ conn_schwab: false })
  const [hidden, setHidden] = useState<Record<string, boolean>>({})
  const [showLog, setShowLog] = useState(false)
  const [menu, setMenu] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [liveMsg, setLiveMsg] = useState('')
  const { push } = useToast()
  const dialogs = useConfirmDialog()

  const accountsOf = (ids: string[]) => data.accounts.filter((a) => ids.includes(a.id))
  const allEvents = data.connections.flatMap((c) => c.events).sort((a, b) => (a.at < b.at ? 1 : -1))
  const disconnect = async (id: string, broker: string) => { setMenu(null); if (await dialogs.confirm('Disconnect broker', `Disconnect ${broker}? Saved CSV authority and imported history will remain.`, 'Disconnect')) removeConnection(id) }

  // Live Schwab sync via the Netlify Functions (server-side OAuth).
  const runLiveSync = async () => {
    setSyncing(true)
    setLiveMsg('')
    const r = await schwabSync()
    setSyncing(false)
    if (r.ok && r.payload) {
      applyImport(r.payload, 'replace', 'live')
      setLive(true)
      setLiveMsg(`Synced ${r.payload.accounts.length} account(s) from Schwab.`)
      push('Schwab accounts synchronized', 'success', `${r.payload.accounts.length} accounts · ${r.payload.transactions.length} transactions`)
    } else if (r.error === 'refresh_expired' || r.error === 'not_connected') {
      setLive(false)
      setLiveMsg('Schwab session expired — reconnect to sync again.')
      push('Schwab session expired', 'error', 'Reconnect to resume secure synchronization')
    } else {
      setLiveMsg(
        r.error === 'unreachable'
          ? 'Live sync needs the deployed app (Netlify Functions). Use Import CSV here, or deploy to sync live.'
          : `Sync failed: ${r.error}`,
      )
      push('Synchronization failed', 'error', r.error === 'unreachable' ? 'Netlify Functions are unavailable' : String(r.error))
    }
  }

  // On load: check whether we already hold Schwab tokens, and handle the OAuth return.
  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams(window.location.search)
    const connected = params.get('connected')
    if (connected) {
      window.history.replaceState({}, '', window.location.pathname)
    }
    schwabStatus().then((st) => {
      if (cancelled) return
      setLive(st.connected)
      if (connected === '1') runLiveSync()
      else if (connected === 'error') setLiveMsg('Schwab connection was cancelled or failed. Try again.')
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const doSync = () => {
    if (live) {
      runLiveSync()
      return
    }
    if(data.source==='sample'){syncAll();push('Sample prices refreshed','info')}
    else push('Reconnect Schwab to sync','error','Your saved portfolio has not changed. Reconnect or import a current statement.')
  }

  const refreshConnection=(id:string)=>{
    if(syncing)return
    if(live){void runLiveSync();return}
    if(data.source==='sample'){syncConnection(id);push('Sample prices refreshed','info');return}
    push('Reconnect Schwab to refresh','error','Your saved prices and freshness have not changed.')
  }

  const disconnectSchwab = async () => {
    await schwabDisconnect()
    setLive(false)
    setLiveMsg('Disconnected from Schwab.')
    push('Schwab disconnected', 'info')
  }

  return (
    <div>
      <PageHeader
        title="Brokerage Connections"
        subtitle="Connect and sync your brokerage accounts"
        right={
          <>
            <Button onClick={() => setImportOpen(true)}>
              <Upload size={15} /> Import PDF / CSV
            </Button>
            <Button variant="primary" onClick={() => setModal(true)}>
              <Plus size={15} /> Connect New Broker
            </Button>
          </>
        }
      />

      <div className="card mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 font-semibold">
              Sync Status
              {live && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#123024] px-2 py-0.5 text-xs font-medium text-[#3fd88a]">
                  <Zap size={11} /> Schwab live
                </span>
              )}
            </div>
            <div className="text-sm text-muted">Last synced: {relTime(data.lastSyncAt)}</div>
          </div>
          <div className="flex items-center gap-2">
            {live ? (
              <Button onClick={disconnectSchwab}>Disconnect</Button>
            ) : (
              <Button onClick={() => (window.location.href = schwabLoginUrl)}>
                <Zap size={15} /> Connect Schwab
              </Button>
            )}
            <button className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-surface-2 text-muted hover:text-ink" title="History" onClick={() => setShowLog((s) => !s)}>
              <History size={15} />
            </button>
            <Button variant="primary" onClick={doSync}>
              <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} /> Sync Now
            </Button>
          </div>
        </div>
        {liveMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
            <AlertTriangle size={13} className="text-[#f0a94a]" /> {liveMsg}
          </div>
        )}
      </div>

      <div className="card mb-6 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Schwab account data</h2><p className="mt-1 text-xs text-faint">Sync requests one year of transactions for each authorized account. Older history and historical balances may still require statements or exports.</p></div><Button onClick={() => (window.location.href = schwabLoginUrl)}>Manage authorized accounts</Button></div>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-sm"><thead><tr className="border-b border-border-soft text-left text-xs text-muted"><th className="py-2">Account</th><th>Last requested history</th><th>Returned positions / transactions</th><th>Dividends missing tickers</th></tr></thead><tbody>{data.accounts.map((account) => {
          const coverage = data.accountSyncCoverage?.find((row) => row.accountId === account.id)
          const lookup = dividendLookupStatus(data.transactions, account.id)
          return <tr key={account.id} className="border-b border-border-soft"><td className="py-3 font-medium">{account.name}</td><td className="text-xs text-muted">{coverage ? <>{coverage.from} – {coverage.to}<div className="mt-1 text-faint">{relTime(coverage.syncedAt)} · {coverage.method}</div></> : 'Not returned by the latest sync; saved data retained'}</td><td className="num">{coverage ? `${coverage.positionCount} / ${coverage.transactionCount}` : 'Sync to verify'}</td><td className={clsx('num py-3', lookup.missing ? 'text-[#f0a94a]' : 'text-pos')}>{lookup.missing}<div className="mt-1 text-xs text-muted">{lookup.missing === 0 ? 'All dividend tickers assigned' : <>{lookup.deferred > 0 && <div>{lookup.deferred} queued for the next sync</div>}{lookup.unavailable > 0 && <div>{lookup.unavailable} unavailable · retry sync</div>}{lookup.unmatched > 0 && <div>{lookup.unmatched} checked · Schwab returned no matching ticker</div>}{lookup.missing > lookup.deferred + lookup.unavailable + lookup.unmatched && <div>Review unassigned payments in Transactions</div>}</>}</div></td></tr>
        })}</tbody></table></div>
        <p className="mt-3 text-xs text-faint">Counts show what Schwab returned, not a guarantee of all historical activity. Sync also asks Schwab for missing dividend tickers using security identifiers, exact security names, and individual payment details. Manual corrections take precedence. Review remaining payments in Transactions → Review → Dividends missing tickers.</p>
      </div>

      <StatementImportStatus />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {data.connections.map((c) => {
          const accts = accountsOf(c.accountIds)
          const isOpen = expanded[c.id]
          return (
            <div key={c.id} className="card flex flex-col p-0">
              <div className="flex items-center gap-3 p-5">
                <div className="grid h-11 w-11 place-items-center rounded-xl bg-[#10233f] text-[#5aa2ff]">
                  <Building2 size={20} />
                </div>
                <div className="flex-1">
                  <div className="font-semibold">{c.broker}</div>
                  <div className="text-xs text-faint">
                    {c.accountIds.length} account{c.accountIds.length === 1 ? '' : 's'} linked
                  </div>
                </div>
                <Badge>{c.status}</Badge>
                <div className="relative">
                  <button onClick={() => setMenu((m) => (m === c.id ? null : c.id))} className="text-faint hover:text-ink">
                    <MoreVertical size={18} />
                  </button>
                  {menu === c.id && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
                      <div className="absolute right-0 z-20 mt-1 w-40 overflow-hidden rounded-lg border border-border bg-surface shadow-xl">
                        <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2" onClick={() => { refreshConnection(c.id); setMenu(null) }}>
                          <RefreshCw size={13} /> Sync now
                        </button>
                        <button className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-neg hover:bg-surface-2" onClick={() => { void disconnect(c.id, c.broker) }}>
                          <Trash2 size={13} /> Disconnect
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {c.accountIds.length > 0 && (
                <div className="border-t border-border-soft px-5">
                  <button onClick={() => setExpanded((e) => ({ ...e, [c.id]: !e[c.id] }))} className="flex w-full items-center justify-between py-3 text-sm text-muted">
                    Accounts
                    <ChevronDown size={16} className={clsx('transition-transform', isOpen && 'rotate-180')} />
                  </button>
                  {isOpen && (
                    <div className="space-y-2 pb-3">
                      {accts.map((a) => (
                        <div key={a.id} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2.5">
                          <Wallet size={16} className="text-muted" />
                          <div className="flex-1">
                            <div className="text-sm font-medium">{a.name}</div>
                            <div className="text-xs text-faint">····{a.mask} · USD</div>
                          </div>
                          <button onClick={() => setHidden((h) => ({ ...h, [a.id]: !h[a.id] }))} className="text-faint hover:text-ink">
                            {hidden[a.id] ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-auto flex items-center justify-between border-t border-border-soft px-5 py-3 text-xs text-faint">
                <span>Last synced: {relTime(c.lastSynced)}</span>
                <button onClick={() => refreshConnection(c.id)} className="hover:text-ink">
                  <RefreshCw size={14} />
                </button>
              </div>
            </div>
          )
        })}

        <button
          onClick={() => setModal(true)}
          className="card grid min-h-[180px] place-items-center border-dashed p-5 text-center transition-colors hover:border-brand"
        >
          <div>
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-surface-2 text-brand">
              <Plus size={22} />
            </div>
            <div className="mt-3 font-medium">Add Connection</div>
            <div className="text-xs text-faint">Connect another broker</div>
          </div>
        </button>
      </div>

      <div className="card mt-6">
        <button onClick={() => setShowLog((s) => !s)} className="flex w-full items-center justify-between">
          <span className="flex items-center gap-2 font-semibold">
            <Info size={16} className="text-faint" /> Connection Event Log
          </span>
          <ChevronDown size={16} className={clsx('transition-transform', showLog && 'rotate-180')} />
        </button>
        {showLog && (
          <div className="mt-4 space-y-2">
            {allEvents.map((e, i) => (
              <div key={i} className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <span className={clsx('h-1.5 w-1.5 rounded-full', e.kind === 'error' ? 'bg-neg' : 'bg-[#3fd88a]')} />
                  {e.message}
                </span>
                <span className="text-xs text-faint">{relTime(e.at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal open={modal} onClose={() => setModal(false)} title="Connect a Brokerage" subtitle="Select your brokerage to securely connect your accounts." width="max-w-lg">
        <div className="mb-4 rounded-lg bg-[#10233f] px-3 py-2.5 text-xs text-[#a9c7f0]">
          <span className="font-medium text-ink">Charles Schwab</span> supports live sync via Schwab's official API —
          click Connect to authorize (opens Schwab's secure login). Other brokers currently
          <span className="font-medium text-ink"> import a CSV export</span>.
        </div>
        <div className="space-y-3">
          {BROKERS.map((b) => (
            <div key={b.name} className="flex items-center gap-3 rounded-xl border border-border-soft p-3">
              <div className="grid h-10 w-10 place-items-center rounded-lg bg-[#10233f] text-[#5aa2ff]">
                <Building2 size={18} />
              </div>
              <div className="flex-1">
                <div className="font-medium">{b.name}</div>
                <div className="text-xs text-faint">{b.status === 'Available' ? 'Available' : 'Coming soon'}</div>
              </div>
              {b.status !== 'Available' ? (
                <span className="rounded-md bg-surface-2 px-2.5 py-1 text-xs text-faint">Coming Soon</span>
              ) : b.name === 'Charles Schwab' ? (
                <Button variant="primary" onClick={() => (window.location.href = schwabLoginUrl)}>
                  <Zap size={14} /> Connect
                </Button>
              ) : (
                <Button
                  onClick={() => {
                    setModal(false)
                    setImportOpen(true)
                  }}
                >
                  Connect
                </Button>
              )}
            </div>
          ))}
        </div>
        <p className="mt-5 text-center text-xs text-faint">
          Schwab authorization happens on Schwab’s website. The app stores access tokens on the server. Imported records and preferences can be saved in shared storage and backups.
        </p>
      </Modal>

      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  )
}

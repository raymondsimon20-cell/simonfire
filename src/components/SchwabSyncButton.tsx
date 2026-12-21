import {RefreshCw,Cable} from 'lucide-react'
import {schwabLoginUrl} from '../lib/api'
import {useSchwabSync} from '../lib/schwab-sync-context'
export function SchwabSyncButton({compact=false}:{compact?:boolean}){
  const {phase,connected,needsReconnect,sync,check}=useSchwabSync()
  const busy=['checking','syncing','disconnecting'].includes(phase)
  const retry=phase==='error'
  const label=phase==='checking'?'Checking Schwab…':phase==='syncing'?'Syncing Schwab…':phase==='disconnecting'?'Disconnecting Schwab…':retry?'Retry Schwab':connected?'Sync Schwab':needsReconnect?'Reconnect Schwab':'Connect Schwab'
  const Icon=connected||retry||busy?RefreshCw:Cable
  return <button type="button" disabled={busy} aria-label={label} title={label} onClick={()=>{if(connected)void sync();else if(retry)void check();else window.location.assign(schwabLoginUrl)}} className={compact?'grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border bg-surface text-muted hover:text-ink disabled:cursor-wait disabled:opacity-60':'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-brand/25 bg-brand/10 px-4 py-2 text-sm font-medium text-brand hover:bg-brand/15 disabled:cursor-wait disabled:opacity-60'}><Icon size={15} className={busy?'animate-spin':''}/>{!compact&&label}</button>
}

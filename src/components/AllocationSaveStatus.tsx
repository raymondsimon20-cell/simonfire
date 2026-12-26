import {useStore} from '../lib/store'
export function AllocationSaveStatus(){
 const {settingsPersistence:status,retrySettingsSync,data}=useStore()
 const failed=status.local==='error'||status.shared==='error'
 return <section aria-label="Allocation settings save status" className={`mb-4 rounded-xl border p-3 text-xs leading-5 ${failed?'border-neg/30 bg-neg/5 text-neg':'border-border-soft text-muted'}`}>
 <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span role="status">{status.local==='error'?'Device save failed; keep this page open.':status.local==='saving'?'Saving on this device…':'Saved on this device.'} {status.shared==='loading'?'Checking shared settings…':status.shared==='saving'?'Shared save pending…':status.shared==='saved'?'Shared settings saved.':'Shared sync unavailable.'}</span><button onClick={retrySettingsSync} className="ml-auto shrink-0 font-semibold text-brand">Retry / refresh shared settings</button></div>
 {status.localMessage&&<p role="alert" className="mt-1">{status.localMessage}</p>}
 {status.message&&<p role="alert" className="mt-1">{status.message}</p>}
 {status.warnings.length>0&&<p role="alert" className="mt-1">Some invalid saved allocation records were not loaded. Review evidence and re-enter any missing settings.</p>}
 <details className="mt-1 text-faint"><summary className="cursor-pointer">What is saved and synced</summary><p className="mt-1">New scoring weights, evidence, groups, focus settings, research candidates and account DRIP notes save in the app and shared preferences. They are included in app backups. Newer saved edits win per portfolio view or account election; concurrent changes to the same view can replace that view. Refresh shared settings to pull edits from other devices. Research quotes and evidence still expire.</p><p className="mt-1">Older calculator-input and AI-review caches remain browser-local. Shared saving requires the deployed app and connection; failed sync keeps the device copy. Browser storage failure can prevent local recovery. {data.source==='sample'?'Sample data does not trigger automatic server backups; export a backup if needed.':'Automatic backups follow the app’s existing daily schedule; shared save is separate from backup completion.'}</p>{status.lastSyncedAt&&<p className="mt-1">Last shared save: {new Date(status.lastSyncedAt).toLocaleString()}</p>}</details>
 </section>
}

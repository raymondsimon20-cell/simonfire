import { NavLink, Outlet, ScrollRestoration, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { TrendingUp as TrendingIcon, RefreshCw, ChevronDown, Layers, RotateCcw, Zap, FlaskConical, Upload, LayoutDashboard, ChartNoAxesCombined, ReceiptText, Landmark, Coins, CalendarCheck, BookOpenText, Goal, Cable, History, FileText, ShieldCheck, Settings, Umbrella, Menu } from 'lucide-react'
import { useStore } from '../lib/store'
import { useSchwabSync } from '../lib/schwab-sync-context'
import { SchwabSyncButton } from './SchwabSyncButton'
import { relTime } from '../lib/format'
import clsx from 'clsx'
import { AppTools } from './AppTools'
import { PremiumTools } from './PremiumTools'
import { useConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'
import { NAVIGATION, NAV_GROUPS, primaryNavigation } from '../lib/navigation'
import { preloadPage } from '../lib/page-loaders'

// Brand mark: a rounded gradient tile with an upward "portfolio growth" line.
function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" fill="none" aria-hidden>
      <defs>
        <linearGradient id="sf-mark" x1="0" y1="0" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop stopColor="#d8bd7a" />
          <stop offset="1" stopColor="#9c7a3d" />
        </linearGradient>
      </defs>
      <rect width="34" height="34" rx="9" fill="url(#sf-mark)" />
      <path d="M7 25 L13 19 L18 22 L27 10 L27 27 L7 27 Z" fill="#0a1512" fillOpacity="0.18" />
      <path
        d="M7 25 L13 19 L18 22 L27 10"
        stroke="#ffffff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="27" cy="10" r="2.2" fill="#ffffff" />
    </svg>
  )
}

function Logo() {
  return (
    <NavLink to="/" aria-label="SimonFIRE home" className="flex shrink-0 items-center gap-2.5 pr-1">
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-[-0.03em] max-[420px]:text-[14px]">
        <span className="text-ink">Simon</span>
        <span className="bg-gradient-to-r from-[#e1c887] to-[#a98343] bg-clip-text text-transparent">
          FIRE
        </span>
      </span>
    </NavLink>
  )
}

const NAV_ICONS:Record<string,typeof LayoutDashboard>={'/':LayoutDashboard,'/positions':ChartNoAxesCombined,'/history':History,'/transactions':ReceiptText,'/cash-flow':Landmark,'/dividends':Coins,'/month-close':CalendarCheck,'/ledger':BookOpenText,'/allocation':Goal,'/protection':Umbrella,'/fire-model':TrendingIcon,'/reports':FileText,'/data-quality':ShieldCheck,'/preferences':Settings,'/connections':Cable}
const NAV=NAVIGATION.map(item=>({...item,icon:NAV_ICONS[item.to]}))

// A single compact pill that folds "where the data came from" and "how fresh it
// is" together, replacing the two separate badges that used to sit in the header.
function StatusPill({
  source,
  lastSyncAt,
}: {
  source?: string
  lastSyncAt: string
}) {
  const {phase,connected,needsReconnect}=useSchwabSync()
  const syncing=phase==='syncing'||phase==='checking'
  const cfg = syncing
    ? { dot: 'bg-[#3fd6a8]', text: 'text-muted', icon: <RefreshCw size={11} className="animate-spin" />, label: 'Syncing…' }
    : source === 'live' && !connected
      ? { dot: 'bg-[#f0a94a]', text: 'text-[#f0a94a]', icon: <Cable size={11} />, label: needsReconnect?'Reconnect Schwab':phase==='error'?'Sync unavailable':'Saved Schwab data' }
      : source === 'live'
      ? { dot: 'bg-[#3fd88a]', text: 'text-[#3fd88a]', icon: <Zap size={11} />, label: 'Live · Schwab' }
      : source === 'imported'
        ? { dot: 'bg-[#5aa2ff]', text: 'text-[#5aa2ff]', icon: <Upload size={11} />, label: 'Imported' }
        : { dot: 'bg-[#f0a94a]', text: 'text-[#f0a94a]', icon: <FlaskConical size={11} />, label: 'Sample' }

  return (
    <div className="flex items-center gap-2 rounded-full border border-border bg-white/[0.025] px-3 py-1.5 text-xs">
      <span className={clsx('flex items-center gap-1.5 font-medium', cfg.text)}>
        {cfg.icon}
        {cfg.label}
      </span>
      {!syncing && (
        <>
          <span className="h-3 w-px bg-border" />
          <span className="text-faint">{relTime(lastSyncAt)}</span>
        </>
      )}
    </div>
  )
}

function AvatarMenu({ onReset }: { onReset: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Account menu" aria-expanded={open}
        className="grid h-9 w-9 place-items-center rounded-full border border-[#b99550]/30 bg-gradient-to-br from-[#3a3122] to-[#171a20] text-xs font-semibold text-[#e1c887] outline-none ring-offset-2 ring-offset-bg hover:ring-2 hover:ring-[#b99550]/30"
      >
        RS
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-56 overflow-hidden rounded-xl border border-border bg-surface shadow-xl">
          <div className="border-b border-border-soft px-4 py-3">
            <div className="text-sm font-semibold">Raymond Simon</div>
            <div className="text-xs text-faint">SimonFIRE portfolio</div>
          </div>
          <button
            onClick={() => {
              setOpen(false)
              onReset()
            }}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-muted hover:bg-surface-2 hover:text-ink"
          >
            <RotateCcw size={15} /> Reset to sample data
          </button>
        </div>
      )}
    </div>
  )
}

function AccountScope({ placement = 'bottom' }: { placement?: 'top' | 'bottom' }) {
  const { data, scope, setScope } = useStore()
  const [open, setOpen] = useState(false)
  const current =
    scope === 'all'
      ? `All Accounts (${data.accounts.length})`
      : data.accounts.find((a) => a.id === scope)?.name ?? 'Account'
  return (
    <div className="relative min-w-0 max-w-full">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Select account" aria-expanded={open}
        className="flex min-w-0 max-w-full items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-2 text-xs hover:bg-white/[0.05]"
      >
        <Layers size={15} className="text-brand" />
        <span className="min-w-0 truncate font-medium">{current}</span>
        <ChevronDown size={15} className="shrink-0 text-faint" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className={clsx(
            'absolute z-20 overflow-y-auto rounded-xl border border-border bg-surface shadow-xl',
            placement === 'top'
              ? 'bottom-full left-0 mb-2 w-full max-h-[min(28rem,calc(100vh-8rem))]'
              : 'left-0 top-full mt-1 w-[min(16rem,calc(100vw-2rem))] max-h-[min(28rem,calc(100vh-10rem))]',
          )}>
            <button
              className={clsx(
                'flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-surface-2',
                scope === 'all' && 'text-brand',
              )}
              onClick={() => {
                setScope('all')
                setOpen(false)
              }}
            >
              All Accounts <span className="text-faint">{data.accounts.length}</span>
            </button>
            <div className="h-px bg-border-soft" />
            {data.accounts.map((a) => (
              <button
                key={a.id}
                className={clsx(
                  'flex w-full flex-col px-4 py-2.5 text-left text-sm hover:bg-surface-2',
                  scope === a.id && 'text-brand',
                )}
                onClick={() => {
                  setScope(a.id)
                  setOpen(false)
                }}
              >
                <span className="font-medium">{a.name}</span>
                <span className="text-xs text-faint">
                  {a.broker} ····{a.mask}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

const DESKTOP_PATHS = ['/', '/positions', '/transactions', '/cash-flow', '/dividends', '/month-close', '/ledger']

function NavigationMenu({ label, paths }: { label: string; paths: string[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  useEffect(() => {
    if (!open) return
    const closeOutside = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus() } }
    document.addEventListener('mousedown', closeOutside)
    document.addEventListener('keydown', closeEscape)
    return () => { document.removeEventListener('mousedown', closeOutside); document.removeEventListener('keydown', closeEscape) }
  }, [open])
  return <div ref={ref} className="relative">
    <button type="button" aria-expanded={open} aria-controls={`navigation-${label.toLowerCase()}`} onClick={() => setOpen(!open)} className={clsx('workspace-nav-link flex items-center gap-1', paths.includes(pathname) && 'workspace-nav-active')}>{label}<ChevronDown size={12}/></button>
    {open && <div id={`navigation-${label.toLowerCase()}`} className="absolute right-0 top-full z-50 mt-2 w-64 rounded-lg border border-border bg-surface p-1.5 shadow-xl">{NAV.filter(item => paths.includes(item.to)).map(item => { const Icon = item.icon; return <NavLink key={item.to} to={item.to} end={item.end} onClick={() => setOpen(false)} onFocus={() => preloadPage(item.to)} onMouseEnter={() => preloadPage(item.to)} className={({ isActive }) => clsx('flex items-center gap-3 rounded-md p-2.5', isActive ? 'bg-[#14243b] text-[#7bb6ff]' : 'text-muted hover:bg-surface-2 hover:text-ink')}><Icon size={16}/><span><span className="block text-xs font-medium">{item.label}</span><span className="mt-0.5 block text-[10px] text-faint">{item.description}</span></span></NavLink> })}</div>}
  </div>
}

export default function Layout() {
  const { data, reset, undoLabel, undoLast, settingsPersistence, retrySettingsSync } = useStore()
  const {phase}=useSchwabSync()
  const [navigationOpen,setNavigationOpen] = useState(false)
  const [privacy, setPrivacy] = useState(() => localStorage.getItem('simonfire.privacy') === 'on')
  const compactDensity = localStorage.getItem('simonfire.density') === 'compact'
  const location = useLocation()
  const dialogs = useConfirmDialog()

  useEffect(() => {
    const label = NAV.find((n) => n.to === location.pathname)?.label ?? (location.pathname.startsWith('/account/') ? 'Account' : 'Portfolio')
    document.title = `${label} · SimonFIRE`
  }, [location.pathname])

  const handleReset = async () => { if (await dialogs.confirm('Reset SimonFIRE', 'Replace current local data with the sample portfolio? Export a backup first if you may need this data.', 'Reset data')) reset() }

  return (
    <div className={clsx('min-h-full', privacy && 'privacy-mode', compactDensity && 'density-compact')}>
      <ScrollRestoration getKey={location=>location.pathname}/>
      <header className="sticky top-0 z-30 border-b border-border-soft bg-bg/95 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1920px] items-center gap-4 px-4 sm:px-6 xl:px-8">
          <button type="button" aria-label="All pages" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)} className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-border text-muted min-[1280px]:hidden"><Menu size={18}/></button>
          <Logo />
          <nav aria-label="Main navigation" className="hidden min-w-0 items-center gap-0.5 min-[1280px]:flex">
            {DESKTOP_PATHS.map(path => { const item = NAV.find(n => n.to === path)!; return <NavLink key={item.to} to={item.to} end={item.end} onMouseEnter={() => preloadPage(item.to)} onFocus={() => preloadPage(item.to)} className="workspace-nav-link">{item.label}</NavLink> })}
            <NavigationMenu label="Plan" paths={NAV.filter(n => n.group === 'Plan').map(n => n.to)}/>
            <NavigationMenu label="More" paths={NAV.filter(n => !DESKTOP_PATHS.includes(n.to) && n.group !== 'Plan').map(n => n.to)}/>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <div className="hidden min-[1280px]:block"><StatusPill source={data.source} lastSyncAt={data.lastSyncAt}/></div>
            <div className="hidden sm:block"><PremiumTools /></div>
            <SchwabSyncButton compact />
            <div className="max-[420px]:hidden"><AvatarMenu onReset={handleReset}/></div>
          </div>
        </div>
      </header>
      <div className="border-b border-border-soft bg-surface/35">
        <div className="mx-auto flex min-h-14 max-w-[1920px] flex-wrap items-center justify-between gap-2 px-4 py-2 sm:px-6 xl:px-8">
          <AccountScope />
          <div className="flex items-center gap-3">
            <span role="status" className={clsx('hidden text-[11px] sm:inline', settingsPersistence.local === 'error' ? 'text-neg' : 'text-faint')}>{settingsPersistence.local === 'saving' ? 'Saving changes…' : settingsPersistence.local === 'error' ? 'Unsaved changes' : 'Saved on this device'}</span>
            <div className="hidden sm:block"><AppTools privacy={privacy} onPrivacy={() => setPrivacy(value => { localStorage.setItem('simonfire.privacy', value ? 'off' : 'on'); return !value })}/></div>
            <div className="sm:hidden"><AppTools compact privacy={privacy} onPrivacy={() => setPrivacy(value => { localStorage.setItem('simonfire.privacy', value ? 'off' : 'on'); return !value })}/></div>
          </div>
        </div>
      </div>

      <a href="#main-content" className="fixed left-3 top-3 z-[300] -translate-y-20 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white focus:translate-y-0">Skip to content</a>
      <main id="main-content" tabIndex={-1} className="mx-auto min-w-0 max-w-[1920px] px-4 py-6 pb-28 sm:px-6 min-[1280px]:pb-10 xl:px-8">
        {(phase === 'syncing') && <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#c7a96b]/20 bg-[#c7a96b]/8 px-4 py-2.5 text-xs text-[#dec78f]"><RefreshCw size={13} className="animate-spin" /> Syncing all Schwab accounts…</div>}
        {undoLabel && <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#5aa2ff]/20 bg-[#5aa2ff]/8 px-4 py-2.5 text-xs"><span>{undoLabel} completed.</span><button onClick={undoLast} className="font-semibold text-[#7fb5ff]">Undo</button></div>}
        {location.pathname!=='/allocation'&&(settingsPersistence.local==='error'||data.source!=='sample'&&settingsPersistence.shared==='error')&&<div role="alert" className="mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-neg/30 bg-neg/5 p-3 text-xs leading-5 text-neg"><div className="min-w-0 flex-1"><strong>{settingsPersistence.local==='error'?'Changes could not be saved on this device. Keep this page open.':'Changes are saved on this device; shared sync failed.'}</strong>{settingsPersistence.localMessage&&<p className="mt-1">{settingsPersistence.localMessage}</p>}{settingsPersistence.message&&<p className="mt-1">{settingsPersistence.message}</p>}</div><button onClick={retrySettingsSync} className="shrink-0 font-semibold text-brand">Retry saving</button></div>}
        <Outlet />
      </main>
      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-white/[.08] bg-bg/95 px-2 pt-2 backdrop-blur-xl min-[1280px]:hidden" style={{paddingBottom:'max(.5rem, env(safe-area-inset-bottom))'}}>{primaryNavigation.map(n=>{const Icon=NAV_ICONS[n.to];return <NavLink to={n.to} key={n.to} end={n.end} onFocus={()=>preloadPage(n.to)} className={({isActive})=>clsx('flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-medium',isActive?'bg-brand/10 text-brand':'text-muted')}><Icon size={19}/>{n.label}</NavLink>})}<button type="button" aria-label="All pages" aria-expanded={navigationOpen} onClick={()=>setNavigationOpen(true)} className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl text-[10px] text-muted"><Menu size={19}/>More</button></nav>
      <Modal open={navigationOpen} onClose={()=>setNavigationOpen(false)} title="Your workspace" subtitle="Portfolio, activity, planning and settings" width="max-w-xl"><div className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-soft pb-4"><AppTools privacy={privacy} onPrivacy={() => setPrivacy(value => { localStorage.setItem('simonfire.privacy', value ? 'off' : 'on'); return !value })}/><StatusPill source={data.source} lastSyncAt={data.lastSyncAt}/><div className="sm:hidden"><PremiumTools/></div></div>{NAV_GROUPS.map(group=><div key={group}><h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-faint">{group}</h3><div className="grid gap-1 sm:grid-cols-2">{NAV.filter(n=>n.group===group).map(n=>{const Icon=n.icon;return <NavLink key={n.to} to={n.to} end={n.end} onClick={()=>setNavigationOpen(false)} onFocus={()=>preloadPage(n.to)} className={({isActive})=>clsx('flex items-center gap-3 rounded-xl px-3 py-3',isActive?'bg-brand/10 text-brand':'hover:bg-surface-2')}><Icon size={18}/><span><span className="block text-sm font-medium">{n.label}</span><span className="mt-0.5 block text-[11px] text-muted">{n.description}</span></span></NavLink>})}</div></div>)}<div className="flex items-center justify-between border-t border-border-soft pt-4 min-[421px]:hidden"><span className="text-xs text-muted">Account options</span><AvatarMenu onReset={handleReset}/></div></div></Modal>
    </div>
  )
}

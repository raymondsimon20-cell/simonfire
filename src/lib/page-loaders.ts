// One set of loaders serves routing and intentional hover/focus preloading.
// Preloading imports a screen; it never synchronizes accounts or submits actions.
export const pageLoaders = {
  '/':()=>import('../pages/Dashboard'),
  '/positions':()=>import('../pages/Positions'),
  '/transactions':()=>import('../pages/Transactions'),
  '/cash-flow':()=>import('../pages/CashFlow'),
  '/dividends':()=>import('../pages/Dividends'),
  '/month-close':()=>import('../pages/MonthClose'),
  '/ledger':()=>import('../pages/Ledger'),
  '/connections':()=>import('../pages/Connections'),
  '/account':()=>import('../pages/AccountDetail'),
  '/fire-model':()=>import('../pages/FireModel'),
  '/allocation':()=>import('../pages/Allocation'),
  '/protection':()=>import('../pages/Protection'),
  '/history':()=>import('../pages/HistoricalValue'),
  '/reports':()=>import('../pages/Reports'),
  '/data-quality':()=>import('../pages/DataQuality'),
  '/preferences':()=>import('../pages/Preferences'),
}
const warmed=new Set<string>()
export function preloadPage(path:string) {
  if(typeof navigator!=='undefined'&&'connection' in navigator&&(navigator.connection as {saveData?:boolean}).saveData)return
  const key=path.startsWith('/account/')?'/account':path.split(/[?#]/)[0]
  if(!(key in pageLoaders)||warmed.has(key))return
  warmed.add(key)
  pageLoaders[key as keyof typeof pageLoaders]().catch(()=>warmed.delete(key))
}

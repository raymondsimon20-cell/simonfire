export const NAV_GROUPS = ['Portfolio', 'Activity', 'Plan', 'Manage'] as const
export type NavigationGroup = typeof NAV_GROUPS[number]
export const NAVIGATION: {to:string;label:string;group:NavigationGroup;description:string;end?:boolean}[] = [
  {to:'/',label:'Today',group:'Portfolio',description:'Your daily portfolio overview',end:true},
  {to:'/positions',label:'Positions',group:'Portfolio',description:'Holdings, values and cost basis'},
  {to:'/history',label:'Historical Value',group:'Portfolio',description:'Portfolio value over time'},
  {to:'/transactions',label:'Transactions',group:'Activity',description:'Review and categorize activity'},
  {to:'/cash-flow',label:'Cash Flow',group:'Activity',description:'Income, spending and contributions'},
  {to:'/dividends',label:'Dividends',group:'Activity',description:'Received and upcoming distributions'},
  {to:'/month-close',label:'Month Close',group:'Activity',description:'Reconcile monthly balances'},
  {to:'/ledger',label:'Ledger',group:'Activity',description:'Your complete account ledger'},
  {to:'/allocation',label:'Allocation',group:'Plan',description:'Portfolio targets and investment choices'},
  {to:'/protection',label:'Protection',group:'Plan',description:'Margin safety and protective puts'},
  {to:'/fire-model',label:'FIRE Model',group:'Plan',description:'Explore your income independence plan'},
  {to:'/reports',label:'Reports',group:'Manage',description:'Portfolio reports and exports'},
  {to:'/data-quality',label:'Data Quality',group:'Manage',description:'Sources, imports and reconciliation'},
  {to:'/preferences',label:'Preferences',group:'Manage',description:'Personalize your workspace'},
  {to:'/connections',label:'Connections',group:'Manage',description:'Connect Schwab or import statements'},
]
export const primaryNavigation = ['/', '/positions', '/transactions', '/protection'].map(to=>NAVIGATION.find(n=>n.to===to)!)
export function navigationGroup(pathname:string):NavigationGroup|undefined {
  return pathname.startsWith('/account/')?'Portfolio':NAVIGATION.find(n=>n.to===pathname)?.group
}

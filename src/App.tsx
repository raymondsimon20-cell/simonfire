import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, createHashRouter, RouterProvider } from 'react-router-dom'
import Layout from './components/Layout'
import { PageSkeleton } from './components/Toast'
import NotFound from './pages/NotFound'
import {pageLoaders} from './lib/page-loaders'

const Dashboard = lazy(pageLoaders['/'])
const Positions = lazy(pageLoaders['/positions'])
const Transactions = lazy(pageLoaders['/transactions'])
const CashFlow = lazy(pageLoaders['/cash-flow'])
const Dividends = lazy(pageLoaders['/dividends'])
const MonthClose = lazy(pageLoaders['/month-close'])
const Ledger = lazy(pageLoaders['/ledger'])
const Connections = lazy(pageLoaders['/connections'])
const AccountDetail = lazy(pageLoaders['/account'])
const FireModel = lazy(pageLoaders['/fire-model'])
const Allocation = lazy(pageLoaders['/allocation'])
const Protection = lazy(pageLoaders['/protection'])
const HistoricalValue = lazy(pageLoaders['/history'])
const Reports = lazy(pageLoaders['/reports'])
const DataQuality = lazy(pageLoaders['/data-quality'])
const Preferences = lazy(pageLoaders['/preferences'])
const page = (node: ReactNode) => <Suspense fallback={<PageSkeleton />}>{node}</Suspense>
const makeRouter = import.meta.env.VITE_SINGLEFILE ? createHashRouter : createBrowserRouter
const router = makeRouter([{ path: '/', element: <Layout />, errorElement: <NotFound />, children: [
  { index: true, element: page(<Dashboard />) }, { path: 'positions', element: page(<Positions />) },
  { path: 'account/:id', element: page(<AccountDetail />) }, { path: 'allocation', element: page(<Allocation />) }, { path: 'protection', element: page(<Protection />) }, { path: 'fire-model', element: page(<FireModel />) },
  { path: 'history', element: page(<HistoricalValue />) },
  { path: 'transactions', element: page(<Transactions />) }, { path: 'cash-flow', element: page(<CashFlow />) },
  { path: 'dividends', element: page(<Dividends />) }, { path: 'month-close', element: page(<MonthClose />) },
  { path: 'ledger', element: page(<Ledger />) }, { path: 'connections', element: page(<Connections />) },
  { path: 'reports', element: page(<Reports />) },
  { path: 'data-quality', element: page(<DataQuality />) },
  { path: 'preferences', element: page(<Preferences />) },
  { path: '*', element: <NotFound /> },
] }])

export default function App() { return <RouterProvider router={router} /> }

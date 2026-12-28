import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Copy, Check, ClipboardList, ShieldCheck, LoaderCircle, ListChecks, Download } from 'lucide-react'
import { Button } from './ui'
import { Modal } from './Modal'
import { SummaryMetric } from './SummaryMetric'
import { TradingUnlock } from './TradingUnlock'
import { loadTradingSession } from '../lib/trading-session'
import { schwabLoginUrl, schwabOrderStatus, schwabPlaceOrder, schwabPreviewOrder } from '../lib/api'
import { type MarginCapacity } from '../lib/margin'
import { usd, pct } from '../lib/format'
import { BUCKET_COLOR, type Bucket } from '../lib/buckets'
import { loadSchwabTradingStatus, schwabTradingLabel, type SchwabTradingStatus } from '../lib/schwab-trading'
import {
  createEquityReview, editEquityLimit, editEquityOrderType, equityConfirmationIssue, equityEstimate, equityFingerprint, equityOrderError, equityPreviewSecondsRemaining,
  equityReviewIssue, equitySpend, runEquityOrders, type EquityReview, type EquityReviewContext,
} from '../lib/equity-order-review'

type PlanItem = { symbol: string; name: string; bucket: Bucket; price: number; shares: number; spend: number }
type Batch = { accountId: string; accountName: string; planKey: string; rows: EquityReview[]; stage: 'edit' | 'review' | 'complete' }
type Props = {
  items: PlanItem[]
  wholeShares: boolean
  onUseWholeShares: () => void
  accounts: { id: string; name: string; mask: string; cash: number; buyingPower?: number }[]
  orderAccount: string
  setOrderAccount: (id: string) => void
  live: boolean
  capacity: MarginCapacity | null
  initialSymbol?: string
}
const itemKey = (item: PlanItem) => item.symbol + item.bucket
const requestId = () => crypto.randomUUID()

function OrderType({ row, disabled, onChange }: { row: EquityReview; disabled: boolean; onChange: (type: 'LIMIT' | 'MARKET') => void }) {
  const leg = row.order.orderLegCollection[0]
  return leg.quantity >= 1 && !Number.isInteger(leg.quantity)
    ? <label className="flex items-center justify-between gap-2 text-xs text-muted">Order type
      <select aria-label={`${leg.instrument.symbol} order type`} value={row.order.orderType} disabled={disabled} onChange={event => onChange(event.target.value as 'LIMIT' | 'MARKET')} className="rounded border border-border bg-surface px-2 py-1 text-ink"><option value="LIMIT">Limit</option><option value="MARKET">Market · price varies</option></select>
    </label>
    : <p className="text-xs text-muted">{row.order.orderType === 'MARKET' ? 'Market order · price varies' : 'Limit order'}</p>
}

function MarketNote({ row }: { row: EquityReview }) {
  const liveEstimate = row.preview?.estimatedSpend
  const age = row.preview?.quoteAgeSeconds
  return <p className="text-xs text-muted">Market orders have no price cap. Planning reserve: <strong>{usd(equitySpend(row))}</strong> (estimate + 5%). Final cost can be higher. {typeof liveEstimate === 'number' && Number.isFinite(liveEstimate) && <>Live ask estimate: <strong>{usd(liveEstimate)}</strong>. </>}{typeof age === 'number' && Number.isFinite(age) && age >= 0 && <>Quote age at check: {age}s. </>}Regular market hours only · preview expires after 60 seconds.</p>
}

function previewTimeLeft(row: EquityReview, now: number) {
  const seconds = equityPreviewSecondsRemaining(row, now)
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`
}

export function PreviewResultLabel({ row, now }: { row: EquityReview; now: number }) {
  if (row.state === 'waiting') return <span role="status" className="text-brand">Waiting for market</span>
  if (row.state === 'ready') return <span role="status">{equityPreviewSecondsRemaining(row, now) === 0 ? 'Preview expired' : `Preview received · ${previewTimeLeft(row, now)} left`}</span>
  if (row.state === 'failed') return <span className="text-neg">Failed</span>
  return null
}

export function BrokerPreviewDetails({ preview }: { preview: NonNullable<EquityReview['preview']> }) {
  return <details className="mt-2 text-xs text-muted"><summary className="cursor-pointer">Broker preview details</summary>
    <p className="mt-2">This is Schwab’s preview response. A preview does not submit an order.</p>
    {preview.quoteSymbol && <p className="mt-1">Quote lookup: {preview.quoteSymbol}{preview.quoteAgeSeconds != null ? ` · ${preview.quoteAgeSeconds}s old at check` : ' · timestamp unavailable'}</p>}
    <pre className="mt-2 max-h-64 max-w-full overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(preview.data, null, 2)}</pre>
  </details>
}

export function AllocationOrders({ items, wholeShares, onUseWholeShares, accounts, orderAccount, setOrderAccount, live, capacity, initialSymbol }: Props) {
  const account = accounts.find(row => row.id === orderAccount)
  const accountName = account ? `${account.name}${account.name.includes(account.mask) ? '' : ` ····${account.mask}`}` : 'No account selected'
  // Include actual plan inputs, not array identity, so a changed calculator or
  // account invalidates every reviewed request even during an in-flight preview.
  const planKey = JSON.stringify([orderAccount, live, wholeShares, items, account,
    capacity && [capacity.maxOrderSpend, capacity.currentUsage, capacity.alreadyOverLimit, capacity.basis]])
  const makeReview = (item: PlanItem) => createEquityReview({
    key: itemKey(item), accountId: orderAccount, planKey, requestId: requestId(),
    symbol: item.symbol, quantity: item.shares, price: item.price,
  })
  const [trading, setTrading] = useState<SchwabTradingStatus>({ connected: null, orderPlacementEnabled: null })
  const [tradingUnlocked, setTradingUnlocked] = useState(false)
  const [review, setReview] = useState<EquityReview | null>(() => {
    const item = initialSymbol && items.find(row => row.symbol.trim().toUpperCase() === initialSymbol.trim().toUpperCase())
    return item ? makeReview(item) : null
  })
  const [batch, setBatch] = useState<Batch | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [placed, setPlaced] = useState<Set<string>>(new Set())
  const [copied, setCopied] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const busyRef = useRef(false)
  const mounted = useRef(true)
  const attempted = useRef(new Map<string, EquityReview>())
  const context: EquityReviewContext = { accountId: account?.id ?? '', planKey, live, wholeShares, ...trading, capacity, tradingUnlocked }
  const latest = useRef(context)
  useLayoutEffect(() => { latest.current = context })
  const attemptKey = (row: EquityReview) => JSON.stringify([row.accountId, row.key, row.order])

  useEffect(() => {
    mounted.current = true
    let active = true
    const refresh = async () => {
      const [status, unlocked] = await Promise.all([loadSchwabTradingStatus(), loadTradingSession().then(result => result.ok && result.status.unlocked).catch(() => false)])
      if (active) { setTrading(status); setTradingUnlocked(unlocked) }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('simonfire:trading-session', refresh)
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => { active = false; mounted.current = false; window.removeEventListener('focus', refresh); window.removeEventListener('simonfire:trading-session', refresh); window.clearInterval(timer) }
  }, [])

  const [reviewPlanKey, setReviewPlanKey] = useState(planKey)
  if (reviewPlanKey !== planKey) {
    setReviewPlanKey(planKey)
    setReview(null)
    setBatch(null)
  }

  const refreshTrading = async () => {
    const [status, unlocked] = await Promise.all([loadSchwabTradingStatus(), loadTradingSession().then(result => result.ok && result.status.unlocked).catch(() => false)])
    if (mounted.current) {
      setTrading(status); setTradingUnlocked(unlocked)
      latest.current = { ...latest.current, ...status, tradingUnlocked: unlocked }
    }
  }
  const restoreAttempt = (row: EquityReview) => attempted.current.get(attemptKey(row)) ?? row
  const openOrder = (item: PlanItem) => { setNotice(''); setBatch(null); setReview(restoreAttempt(makeReview(item))) }
  const openBatch = () => {
    if (!selectedItems.length) return
    setNotice(''); setReview(null)
    setBatch({ accountId: orderAccount, accountName, planKey, rows: selectedItems.map(item => restoreAttempt(makeReview(item))), stage: 'edit' })
  }
  const placedKey = (key: string, accountId = orderAccount) => JSON.stringify([accountId, key])
  const eligibleItems = items.filter(item => !placed.has(placedKey(itemKey(item))))
  const selectedItems = eligibleItems.filter(item => selected.has(itemKey(item)))
  const toggleSelected = (key: string) => setSelected(current => {
    const next = new Set(current)
    if (next.has(key)) next.delete(key)
    else if (selectedItems.length < 40) next.add(key)
    return next
  })
  const selectAll = () => {
    const keys = eligibleItems.slice(0, 40).map(itemKey)
    setSelected(keys.length && keys.every(key => selected.has(key)) ? new Set() : new Set(keys))
  }
  const doCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(current => current === key ? null : current), 1500)
    } catch { setNotice('Copy is unavailable in this browser. Use Export plan to save the order list.') }
  }
  const line = (item: PlanItem) => `PLAN: BUY ${item.shares} ${item.symbol} ${item.shares < 1 ? 'MARKET (price varies)' : `LIMIT ${usd(item.price)}`} · DAY · ${accountName} · ≈ ${usd(item.spend)}`
  const exportPlan = () => {
    const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`
    const csv = [['Account', 'Action', 'Symbol', 'Quantity', 'Order type', 'Limit price', 'Duration', 'Estimated spend', 'Planning only'],
      ...items.map(item => [accountName, 'BUY', item.symbol, item.shares, item.shares < 1 ? 'MARKET' : 'LIMIT', item.shares < 1 ? '' : item.price.toFixed(2), 'DAY', item.spend.toFixed(2), 'Yes'])]
      .map(row => row.map(cell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = 'simonfire-allocation-plan.csv'; link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const execute = async (rows: EquityReview[], phase: 'preview' | 'place', isBatch: boolean) => {
    if (busyRef.current || !rows.length) return
    busyRef.current = true; setBusy(true)
    const capturedPlan = rows[0].planKey
    const active = () => mounted.current && latest.current.planKey === capturedPlan
    const update = (row: EquityReview) => {
      // Preserve the same request ID after any placement attempt, including a
      // lost response. Reopening a review must never silently retry a trade.
      if (row.attempted) attempted.current.set(attemptKey(row), structuredClone(row))
      if (row.state === 'accepted') setPlaced(current => new Set(current).add(placedKey(row.key, row.accountId)))
      if (!active()) return
      if (isBatch) setBatch(current => current?.planKey === capturedPlan ? {
        ...current, rows: current.rows.map(value => value.requestId === row.requestId ? row : value),
      } : current)
      else setReview(current => current?.requestId === row.requestId ? row : current)
    }
    try {
      // Re-read capability immediately before a user's placement confirmation.
      // This is read-only and does not request a broker preview or place an order.
      if (phase === 'place') await refreshTrading()
      const result = await runEquityOrders(rows, phase, {
        context: () => latest.current, now: Date.now, isActive: active,
        preview: (accountId, id, order, budget) => schwabPreviewOrder(accountId, id, order, undefined, budget),
        place: schwabPlaceOrder, onUpdate: update,
      })
      if (active() && isBatch) setBatch(current => current?.planKey === capturedPlan
        ? { ...current, rows: result, stage: phase === 'place' ? 'complete' : 'review' } : current)
    } finally { busyRef.current = false; if (mounted.current) setBusy(false) }
  }

  const checkStatus = async (row: EquityReview) => {
    if (!row.orderId || busyRef.current) return
    busyRef.current = true; setBusy(true)
    try {
      await refreshTrading()
      if (!mounted.current || !latest.current.tradingUnlocked) { setNotice('Unlock trading to check Schwab order status.'); return }
      const result = await schwabOrderStatus(row.accountId, row.orderId)
      const next = { ...row, status: result.ok ? result.status ?? 'UNKNOWN' : row.status,
        error: result.ok ? undefined : `Status check: ${equityOrderError(result.error)}` }
      attempted.current.set(attemptKey(next), next)
      if (mounted.current && latest.current.planKey === row.planKey) {
        setReview(current => current?.requestId === row.requestId ? next : current)
        setBatch(current => current ? { ...current, rows: current.rows.map(value => value.requestId === row.requestId ? next : value) } : current)
      }
    } finally { busyRef.current = false; if (mounted.current) setBusy(false) }
  }

  const totalSpend = items.reduce((sum, item) => sum + item.spend, 0)
  const batchSpend = batch?.rows.reduce((sum, row) => sum + equitySpend(row), 0) ?? 0
  const singlePreviewIssue = review ? equityReviewIssue(review, context) : undefined
  const singleConfirmIssue = review ? equityConfirmationIssue(review, context, now) : undefined
  const batchPreviewIssue = batch?.rows.map(row => equityReviewIssue(row, context, batchSpend)).find(Boolean)
  const batchConfirmIssue = batch?.rows.map(row => equityConfirmationIssue(row, context, now, batchSpend)).find(Boolean)
  const batchHasPreviews = !!batch?.rows.length && batch.rows.every(row => row.preview !== undefined)
  const batchWaiting = !!batch?.rows.some(row => row.state === 'waiting') && !batch.rows.some(row => row.state === 'failed')
  const singleHasPreview = review?.preview !== undefined
  const expired = (row: EquityReview) => !!row.preview && equityPreviewSecondsRemaining(row, now) === 0
  const needsNewPreview = !!review && (!singleHasPreview || !review.preview?.executable || expired(review) || review.preview?.fingerprint !== equityFingerprint(review))
  const batchNeedsPreview = !!batch && (!batchHasPreviews || batch.rows.some(row => !row.preview?.executable || expired(row)))
  const fundingNote = capacity
    ? `Account spending limit: ${usd(capacity.maxOrderSpend)} · ${capacity.basis}. Fresh Schwab balances are checked again before every order.`
    : 'The account planning limit is unavailable. Schwab previews remain available; placement requires verified current broker balances.'
  const useWholeShares = () => {
    if (busyRef.current || wholeShares) return
    setReview(null); setBatch(null); setSelected(new Set())
    onUseWholeShares()
    setNotice('Recalculated using whole shares. Review the updated quantities and unassigned dollars before requesting a preview.')
  }
  const shareModeNotice = !wholeShares && <section aria-label="Fractional-share plan" className="rounded-lg border border-brand/30 bg-brand/5 p-3 text-xs text-muted">
    <strong className="text-ink">Fractional shares selected</strong>
    <p className="mt-1">Fractional quantities are kept. Buys of at least one share start as limit orders; smaller buys use market orders with a $1 minimum. Schwab checks eligibility during preview.</p>
    <div className="mt-3 flex flex-wrap items-center gap-3"><Button onClick={useWholeShares} disabled={busy}>Recalculate whole-share plan</Button><a href="https://www.schwab.com/fractional-shares" target="_blank" rel="noreferrer" className="font-medium text-brand">Fractional trading at Schwab ↗</a></div>
    <p className="mt-2 text-faint">Recalculating rounds quantities down, checks the budget again, and saves Whole as your calculator setting. It does not submit orders.</p>
  </section>

  return (
    <div className="mt-4 card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <ClipboardList size={18} className="text-brand" />
        <h3 className="text-lg font-semibold">Trade this plan</h3>
        <span className="rounded-md bg-surface-2 px-2 py-1 text-xs text-muted" role="status">{schwabTradingLabel(trading)}</span>
        <span className="text-xs text-faint">{items.length} buys · ≈ {usd(totalSpend)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-muted">Account
            <select value={orderAccount} disabled={busy} onChange={event => setOrderAccount(event.target.value)} className="rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-sm text-ink">
              {!account && <option value="">Choose an account</option>}
              {accounts.map(row => <option key={row.id} value={row.id}>{row.name}{row.name.includes(row.mask) ? '' : ` ····${row.mask}`}</option>)}
            </select>
          </label>
          <Button onClick={() => doCopy('__all__', items.map(line).join('\n'))}>{copied === '__all__' ? <Check size={14} /> : <Copy size={14} />} Copy plan</Button>
          <Button onClick={exportPlan}><Download size={14} /> Export plan</Button>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">Review → Preview with Schwab → Confirm and place. Orders are day orders in the regular session. A preview does not place an order.</p>
      <TradingUnlock onChange={() => void refreshTrading()} />
      <div className="my-3 space-y-2 rounded-lg border border-border-soft bg-surface-2/40 p-3 text-xs text-muted">
        {trading.connected !== true && <p>{trading.connected === false ? 'Schwab is disconnected.' : 'Schwab connection status is unavailable.'} <a href={schwabLoginUrl} className="font-semibold text-brand">Connect Schwab</a></p>}
        {trading.orderPlacementEnabled === false && <div><p>Live trading is turned off for this deployment. You can preview orders after unlocking, or copy and export your plan.</p><details className="mt-1 text-faint"><summary className="cursor-pointer">Enable live trading</summary>Set <code>SCHWAB_ORDER_PLACEMENT_ENABLED=true</code> in Netlify after configuring the private trading key, then redeploy.</details></div>}
        {trading.orderPlacementEnabled === null && <p>Server trading capability could not be verified. Confirmation is disabled. Update the deployed Schwab status function if needed, then <button className="font-semibold text-brand" onClick={() => void refreshTrading()} disabled={busy}>check connection again</button>.</p>}
        {!live && <p>Planning only. Load a live Schwab sync before requesting a preview.</p>}
        <p>{fundingNote}</p>
      </div>
      {shareModeNotice}
      {notice && <p role="status" className="mb-3 text-xs text-muted">{notice}</p>}
      {items.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-2 text-muted"><input type="checkbox" checked={eligibleItems.length > 0 && eligibleItems.slice(0, 40).every(item => selected.has(itemKey(item)))} onChange={selectAll} disabled={busy} /> Select {eligibleItems.length > 40 ? 'first 40' : 'all'}</label>
        <span className="text-faint">{selectedItems.length} selected · up to 40 · stops on the first failure</span>
        <Button variant="primary" onClick={openBatch} disabled={busy || !selectedItems.length} className="ml-auto"><ListChecks size={14} /> Review selected</Button>
      </div>}
      {!items.length ? <p className="py-8 text-center text-sm text-muted">No buys in this plan. Adjust the investment budget or holding targets to generate orders.</p> : <div className="space-y-2">
        {items.map(item => {
          const key = itemKey(item), accepted = placed.has(placedKey(key))
          return <div key={key} className="flex flex-wrap items-center gap-3 rounded-lg border border-border-soft bg-surface-2/40 px-3 py-2.5 text-sm">
            <input type="checkbox" aria-label={`Select ${item.symbol} for review`} checked={selected.has(key)} disabled={busy || accepted} onChange={() => toggleSelected(key)} />
            <span className="text-xs font-semibold text-pos">BUY</span><span className="num font-semibold">{item.shares}</span><span className="font-semibold">{item.symbol}</span>
            <span className="text-xs text-faint">{item.shares < 1 ? 'Market · price varies' : `Limit ${usd(item.price)}`}</span>
            <span className="rounded-md px-1.5 py-0.5 text-[10px]" style={{ background: BUCKET_COLOR[item.bucket] + '22', color: BUCKET_COLOR[item.bucket] }}>{item.bucket}</span>
            <span className="num ml-auto">≈ {usd(item.spend)}</span>
            <Button onClick={() => doCopy(key, line(item))}>{copied === key ? <Check size={12} /> : <Copy size={12} />} Copy</Button>
            <Button variant="primary" onClick={() => openOrder(item)} disabled={busy || accepted}><ShieldCheck size={12} /> {accepted ? 'Submitted' : 'Review'}</Button>
          </div>
        })}
      </div>}

      <Modal open={!!review} onClose={() => !busy && setReview(null)} title={review?.orderId ? 'Order submitted' : 'Review Schwab order'} subtitle="Review the account, shares, order type and cost before requesting a preview." footer={review && <>
        <Button onClick={() => setReview(null)} disabled={busy}>{review.attempted ? 'Close' : 'Cancel'}</Button>
        {!review.attempted && <Button variant="primary" onClick={() => void execute([review], needsNewPreview ? 'preview' : 'place', false)} disabled={busy || !!(needsNewPreview ? singlePreviewIssue : singleConfirmIssue)}>
          {busy ? <><LoaderCircle size={14} className="animate-spin" /> Working…</> : needsNewPreview ? 'Preview with Schwab' : 'Confirm & place order'}
        </Button>}
      </>}>
        {review && <div className="space-y-4 text-sm">
          {shareModeNotice}
          {!tradingUnlocked && <TradingUnlock onChange={() => void refreshTrading()} />}
          <div className="space-y-3 rounded-xl border border-border-soft bg-surface-2/50 p-4">
            <div className="flex justify-between gap-3"><span className="text-muted">Account</span><span>{review.accountId === orderAccount ? accountName : review.accountId}</span></div>
            <div className="flex justify-between"><span className="text-muted">Buy</span><strong>{review.order.orderLegCollection[0].quantity} {review.order.orderLegCollection[0].instrument.symbol}</strong></div>
            <OrderType row={review} disabled={busy || !!review.attempted} onChange={type => setReview(editEquityOrderType(review, type, requestId()))} />
            {review.order.orderType === 'LIMIT' && <label className="flex items-center justify-between gap-3"><span className="text-muted">Limit price ($)</span><input aria-label="Limit price" type="number" min="0.01" max="1000000" step="0.01" value={review.order.price} disabled={busy || review.attempted} onChange={event => setReview(editEquityLimit(review, event.target.value, requestId()))} className="num w-28 rounded-lg border border-border bg-surface px-2 py-1 text-right" /></label>}
            <div className="flex justify-between"><span className="text-muted">{review.order.orderType === 'MARKET' ? 'Estimated purchase' : 'Maximum purchase'}</span><strong className="num">{Number.isFinite(equityEstimate(review)) ? usd(equityEstimate(review)) : 'Enter a valid price'}</strong></div>
            {review.order.orderType === 'MARKET' && <MarketNote row={review} />}
            <p className="text-xs text-faint">Day · Regular session · {Number.isInteger(review.order.orderLegCollection[0].quantity) ? 'Whole shares' : 'Fractional shares'}. Changes require a new preview.</p>
          </div>
          {capacity && Number.isFinite(equitySpend(review)) && <p className="text-xs text-muted">{review.order.orderType === 'MARKET' ? 'Estimated equity with reserve:' : 'Projected equity:'} {pct((1 - capacity.projectedUsage(equitySpend(review))) * 100)} · Minimum 50% for margin accounts.</p>}
          {(singlePreviewIssue || (singleHasPreview && singleConfirmIssue && !review.attempted)) && <p role={review.state === 'waiting' ? 'status' : 'alert'} className={`text-xs ${review.state === 'waiting' ? 'text-brand' : 'text-neg'}`}>{singlePreviewIssue || singleConfirmIssue}</p>}
          {review.preview && <div className="rounded-lg border border-border-soft p-3 text-xs text-muted">
            <strong>{review.state === 'waiting' ? 'Waiting for market' : review.preview.executable ? 'Schwab preview received' : 'Schwab preview received · placement blocked'}</strong>
            <p className="mt-1">{review.state === 'waiting' ? 'Request a fresh preview and confirm when the regular session opens. Waiting does not queue an order.' : expired(review) ? 'Preview expired. Request a new preview.' : `Preview expires in ${previewTimeLeft(review, now)}. Confirming places this live order.`}</p>
            <BrokerPreviewDetails preview={review.preview} />
          </div>}
          {review.orderId && <div className="rounded-lg border border-border-soft p-3"><strong className="text-pos">Accepted by Schwab</strong><p className="mt-1 text-xs">Order #{review.orderId} · {review.status}. Acceptance does not mean filled.</p><Button onClick={() => void checkStatus(review)} disabled={busy || !tradingUnlocked}>Check order status</Button></div>}
          {review.error && review.state !== 'waiting' && <p role="alert" className="text-xs text-neg">{review.error}</p>}
        </div>}
      </Modal>

      <Modal open={!!batch} onClose={() => !busy && setBatch(null)} title={batch?.stage === 'complete' ? 'Order results' : 'Review selected Schwab orders'} subtitle="Orders run one at a time and stop on the first failure. Your selection is kept." width="max-w-3xl" footer={batch && <>
        <Button onClick={() => setBatch(null)} disabled={busy}>{batch.stage === 'complete' ? 'Close' : 'Cancel'}</Button>
        {batch.stage !== 'complete' && <Button variant="primary" onClick={() => void execute(batch.rows, batchNeedsPreview ? 'preview' : 'place', true)} disabled={busy || batch.rows.some(row => row.attempted) || !!(batchNeedsPreview ? batchPreviewIssue : batchConfirmIssue)}>
          {busy ? <><LoaderCircle size={14} className="animate-spin" /> Working…</> : batchNeedsPreview ? `Preview ${batch.rows.length} orders with Schwab` : `Confirm & place ${batch.rows.length} orders`}
        </Button>}
      </>}>
        {batch && <div className="space-y-4 text-sm">
          {shareModeNotice}
          {!tradingUnlocked && <TradingUnlock onChange={() => void refreshTrading()} />}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><SummaryMetric label="Account" value={batch.accountName} /><SummaryMetric label="Orders" value={String(batch.rows.length)} /><SummaryMetric label={batch.rows.some(row => row.order.orderType === 'MARKET') ? 'Spend incl. market reserves' : 'Maximum purchase'} value={Number.isFinite(batchSpend) ? usd(batchSpend) : 'Invalid limit'} /></div>
          <p className="text-xs text-muted">{fundingNote}</p>
          {(batchPreviewIssue || (batchHasPreviews && batchConfirmIssue && batch.stage !== 'complete')) && <p role={batchWaiting ? 'status' : 'alert'} className={`text-xs ${batchWaiting ? 'text-brand' : 'text-neg'}`}>{batchPreviewIssue || batchConfirmIssue}</p>}
          {batch.rows.some(row => row.state === 'waiting') && <p className="text-xs text-muted">Waiting does not queue orders. Request fresh previews and confirm when the regular session opens.</p>}
          <div className="max-h-[48vh] overflow-auto rounded-xl border border-border-soft"><table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-muted"><th className="px-3 py-2">Buy</th><th className="px-3 py-2">Shares</th><th className="px-3 py-2">Order / price</th><th className="px-3 py-2">Spend / reserve</th><th className="px-3 py-2">Result</th></tr></thead>
            <tbody>{batch.rows.map(row => <tr key={row.key} className="border-t border-border-soft">
              <td className="px-3 py-2 font-semibold">{row.order.orderLegCollection[0].instrument.symbol}</td><td className="num px-3 py-2">{row.order.orderLegCollection[0].quantity}</td>
              <td className="px-3 py-2"><OrderType row={row} disabled={busy || !!row.attempted || batch.stage === 'complete'} onChange={type => setBatch(current => current ? { ...current, stage: 'edit', rows: current.rows.map(value => value.key === row.key ? editEquityOrderType(value, type, requestId()) : value) } : current)} />{row.order.orderType === 'LIMIT' ? <input aria-label={`${row.order.orderLegCollection[0].instrument.symbol} limit price`} type="number" min="0.01" max="1000000" step="0.01" value={row.order.price} disabled={busy || row.attempted || batch.stage === 'complete'} onChange={event => setBatch(current => current ? { ...current, stage: 'edit', rows: current.rows.map(value => value.key === row.key ? editEquityLimit(value, event.target.value, requestId()) : value) } : current)} className="num w-24 rounded border border-border bg-surface px-2 py-1 text-right" /> : <MarketNote row={row} />}</td>
              <td className="num px-3 py-2">{Number.isFinite(equitySpend(row)) ? usd(equitySpend(row)) : 'Invalid limit'}</td>
              <td className="px-3 py-2 text-xs">
                {row.state === 'edit' && 'Ready to preview'}
                {(row.state === 'previewing' || row.state === 'submitting') && <span className="flex items-center gap-1"><LoaderCircle size={12} className="animate-spin" />{row.state === 'previewing' ? 'Previewing…' : 'Submitting…'}</span>}
                <PreviewResultLabel row={row} now={now} />
                {row.state === 'accepted' && <><span className="text-pos">{row.status} · #{row.orderId}</span><button className="ml-2 text-brand" disabled={busy || !tradingUnlocked} onClick={() => void checkStatus(row)}>Check status</button></>}
                {row.state === 'not_attempted' && 'Not attempted'}
                {row.error && <p className={`mt-1 ${row.state === 'waiting' ? 'text-brand' : 'text-neg'}`}>{row.error}</p>}
                {row.preview && <BrokerPreviewDetails preview={row.preview} />}
              </td>
            </tr>)}</tbody>
          </table></div>
          {batch.stage === 'review' && batchHasPreviews && !batchConfirmIssue && <p className="text-xs text-muted">All previews received. The next confirmation places these live orders in the reviewed account.</p>}
          {batch.stage === 'complete' && <p className="text-xs text-muted">Accepted orders may still be working. Check Schwab order status before creating any replacement orders.</p>}
        </div>}
      </Modal>
    </div>
  )
}

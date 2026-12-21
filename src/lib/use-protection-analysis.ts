import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ProtectionOrderDraft } from './portfolio-protection'
import type { ProtectionAnalysisRequest, ProtectionAnalysisResult, ProtectionWorkerRequest, ProtectionWorkerResponse } from '../workers/protection-analysis.worker'

/** Invalidating synchronously also covers the debounce and unmount windows. */
export function createLatestProtectionTask() {
  let sequence = 0
  return {
    cancel() { sequence++ },
    async run<T>(work: () => Promise<T>): Promise<T | null> {
      const started = ++sequence
      try {
        const value = await work()
        return started === sequence ? value : null
      } catch (error) {
        if (started !== sequence) return null
        throw error
      }
    },
  }
}

// The engine uses time only for these freshness gates. Ordinary clock ticks do
// not change the numerical analysis; crossing a gate does.
export function protectionFreshnessKey(now: number, timestamps: (number | undefined | null)[]) {
  return timestamps.map(time => {
    if (time == null || !Number.isFinite(time)) return 'missing'
    const age = now - time
    return age < -60000 ? 'future' : age < 0 ? 'ahead' : age <= 300000 ? 'fresh' : 'stale'
  }).join('|')
}

export function useProtectionAnalysis(request: ProtectionAnalysisRequest) {
  const key = JSON.stringify(request)
  // Content equality prevents parent renders and callbacks from restarting work.
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- content identity deliberately replaces object identity
  const current = useMemo(() => request, [key])
  const latest = useRef(current)
  useLayoutEffect(() => { latest.current = current }, [current])
  const [state, setState] = useState<{ request: ProtectionAnalysisRequest; result?: ProtectionAnalysisResult; error?: string } | null>(null)
  const [drafting, setDrafting] = useState(false)
  const [fallback, setFallback] = useState(false)
  const worker = useRef<Worker | null>(null)
  const workerFailed = useRef(false)
  const task = useRef(createLatestProtectionTask())
  const draftTask = useRef(createLatestProtectionTask())
  const sequence = useRef(0)
  const transportEpoch = useRef(0)
  const draftLock = useRef(false)
  const mounted = useRef(true)
  const cancelTransport = useRef<(() => void) | null>(null)

  const send = useCallback(async (message: ProtectionWorkerRequest): Promise<ProtectionWorkerResponse> => {
    const epoch = transportEpoch.current
    // Single-file exports must work from file:// without a companion worker URL.
    if (!workerFailed.current && !import.meta.env.VITE_SINGLEFILE && typeof Worker !== 'undefined') {
      try {
        worker.current ??= new Worker(new URL('../workers/protection-analysis.worker.ts', import.meta.url), { type: 'module' })
        const activeWorker = worker.current
        return await new Promise<ProtectionWorkerResponse>((resolve, reject) => {
          const cleanup = () => {
            activeWorker.onmessage = null
            activeWorker.onerror = null
            activeWorker.onmessageerror = null
            cancelTransport.current = null
          }
          cancelTransport.current = () => { cleanup(); resolve({ id: message.id, cancelled: true }) }
          activeWorker.onmessage = (event: MessageEvent<ProtectionWorkerResponse>) => {
            if (event.data.id !== message.id) return
            cleanup()
            resolve(event.data)
          }
          activeWorker.onerror = activeWorker.onmessageerror = () => { cleanup(); reject(new Error('Analysis worker unavailable')) }
          activeWorker.postMessage(message)
        })
      } catch {
        cancelTransport.current?.()
        worker.current?.terminate()
        worker.current = null
        workerFailed.current = true // Fail over once; never recreate a broken worker in a loop.
      }
    }
    if (transportEpoch.current !== epoch) return { id: message.id, cancelled: true }
    setFallback(true)
    const { runProtectionRequest } = await import('../workers/protection-analysis.worker')
    return runProtectionRequest(message, () => new Promise(resolve => setTimeout(resolve, 0)), () => transportEpoch.current !== epoch || latest.current !== current)
  }, [current])

  useEffect(() => {
    const analysisTask = task.current
    const orderTask = draftTask.current
    let active = true
    const timer = window.setTimeout(() => {
      void analysisTask.run(async () => {
        const response = await send({ id: ++sequence.current, kind: 'analysis', request: current })
        if (response.error) throw new Error(response.error)
        return response.result
      }).then(result => {
        if (active && result && latest.current === current) setState({ request: current, result })
      }).catch(error => {
        if (active && latest.current === current) setState({ request: current, error: error instanceof Error ? error.message : 'Analysis unavailable' })
      })
    }, 150)
    return () => {
      active = false
      window.clearTimeout(timer)
      analysisTask.cancel()
      orderTask.cancel()
      // This is a cancellation counter, not a DOM ref; invalidate the live transport.
      // oxlint-disable-next-line react-hooks/exhaustive-deps
      transportEpoch.current++
      const computing = !!cancelTransport.current
      cancelTransport.current?.()
      // Termination interrupts synchronous numerical work immediately.
      if (computing) { worker.current?.terminate(); worker.current = null }
    }
  }, [current, send])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; worker.current?.terminate(); worker.current = null }
  }, [])

  const result = state?.request === current ? state.result : undefined
  const error = state?.request === current ? state.error : undefined
  const pending = !result && !error

  async function prepareDraft(selection: { symbol: string; contracts: number }, mode: 'model' | 'on-demand'): Promise<ProtectionOrderDraft | null | undefined> {
    if (!result || latest.current !== current || draftLock.current) return null
    draftLock.current = true
    setDrafting(true)
    try {
      const draft = await draftTask.current.run(async () => {
        const response = await send({ id: ++sequence.current, kind: 'draft', request: current, selection, mode })
        if (response.error) throw new Error(response.error)
        return latest.current === current ? response.draft ?? null : null
      })
      return mounted.current && latest.current === current ? draft : undefined
    } finally { draftLock.current = false; if (mounted.current) setDrafting(false) }
  }

  return { result, pending, error, fallback, drafting, prepareDraft }
}

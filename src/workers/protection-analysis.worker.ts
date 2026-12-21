import { rankPortfolioProtection, protectionChoice, protectionTradeQuotes, buildProtectionOrderDraft, type ProtectionInput, type ProtectionOrderDraft } from '../lib/portfolio-protection'

export interface ProtectionAnalysisRequest {
  input: ProtectionInput
  selected: string
  manualSymbol: string
  manualContracts: number
  orderMode: 'model' | 'on-demand'
  accountId: string
  balancesConfirmed: boolean
  balanceFetchedAt?: string
  snapshot: boolean
}
export interface ProtectionAnalysisResult {
  ranking: ReturnType<typeof rankPortfolioProtection>
  manualCandidate: ReturnType<typeof protectionChoice>
  manualSelection?: { symbol: string; contracts: number }
  draft: ProtectionOrderDraft | null
}
export type ProtectionWorkerRequest = { id: number; request: ProtectionAnalysisRequest } & (
  { kind: 'analysis' } | { kind: 'draft'; selection: { symbol: string; contracts: number }; mode: 'model' | 'on-demand' }
)
export interface ProtectionWorkerResponse {
  id: number
  result?: ProtectionAnalysisResult
  draft?: ProtectionOrderDraft | null
  error?: string
  cancelled?: boolean
}

let cached: { key: string; ranking: ReturnType<typeof rankPortfolioProtection> } | undefined

/** Yield between indivisible engine calls in the single-file/no-worker fallback. */
export async function runProtectionRequest(message: ProtectionWorkerRequest, yieldControl = async () => {}, cancelled = () => false): Promise<ProtectionWorkerResponse> {
  const { id, request } = message
  const { input } = request
  const canDraft = () => {
    const age = Date.now() - Date.parse(request.balanceFetchedAt ?? '')
    return !request.snapshot && request.balancesConfirmed && Number.isFinite(age) && age >= -60000 && age <= 300000
  }
  try {
    await yieldControl()
    if (cancelled()) return { id, cancelled: true }
    if (message.kind === 'draft') {
      return { id, draft: canDraft() ? buildProtectionOrderDraft({ ...input, now: Date.now() }, message.selection, request.accountId, request.balancesConfirmed, message.mode) : null }
    }
    // Changing a manual quantity or acknowledging risk does not rerank the model.
    const key = JSON.stringify({ ...input, riskAcknowledged: undefined, limitOverride: undefined })
    const ranking = cached?.key === key ? cached.ranking : rankPortfolioProtection(input)
    cached = { key, ranking }
    await yieldControl()
    if (cancelled()) return { id, cancelled: true }
    const model = ranking.candidates.find(c => `${c.quote.symbol}|${c.contracts}` === request.selected) ?? ranking.recommendation ?? ranking.candidates[0]
    const quotes = protectionTradeQuotes(input)
    const quote = quotes.find(q => q.symbol === request.manualSymbol) ?? quotes.find(q => q.symbol === model?.quote.symbol) ?? quotes[0]
    const manualSelection = quote ? { symbol: quote.symbol, contracts: request.manualContracts } : undefined
    const manualCandidate = request.orderMode === 'on-demand' && manualSelection ? protectionChoice(input, manualSelection) : null
    await yieldControl()
    if (cancelled()) return { id, cancelled: true }
    // Preserve the engine's complete draft gates; these no longer run in render.
    const draft = request.orderMode === 'on-demand' && manualSelection && canDraft()
      ? buildProtectionOrderDraft({ ...input, now: Date.now() }, manualSelection, request.accountId, request.balancesConfirmed, 'on-demand') : null
    return { id, result: { ranking, manualCandidate, manualSelection, draft } }
  } catch (error) {
    return { id, error: error instanceof Error ? error.message : 'Protection analysis failed' }
  }
}

// The same module is imported on the main thread only for the deferred fallback.
if (typeof document === 'undefined' && typeof self !== 'undefined') {
  self.onmessage = async (event: MessageEvent<ProtectionWorkerRequest>) => {
    self.postMessage(await runProtectionRequest(event.data))
  }
}

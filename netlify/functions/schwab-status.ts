// Reports whether we currently hold valid Schwab tokens.
import { readTokens, json } from './lib/schwab'

export function createSchwabStatusHandler(deps: { readTokens: typeof readTokens; orderPlacementEnabled: boolean; now: () => number }) {
  return async () => {
    const orderPlacementEnabled = deps.orderPlacementEnabled
    try {
      const t = await deps.readTokens()
      if (!t) return json({ connected: false, orderPlacementEnabled })
      const refreshAgeDays = (deps.now() - t.refresh_saved_at) / (24 * 3600 * 1000)
      return json({ connected: refreshAgeDays >= 0 && refreshAgeDays < 7, needsReconnect: refreshAgeDays >= 7, refreshAgeDays, orderPlacementEnabled })
    } catch { return json({ connected: false, orderPlacementEnabled, error: 'unavailable' }, 503) }
  }
}

export default () => createSchwabStatusHandler({
  readTokens, orderPlacementEnabled: process.env.SCHWAB_ORDER_PLACEMENT_ENABLED === 'true', now: Date.now,
})()

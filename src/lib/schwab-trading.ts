export interface SchwabTradingStatus {
  connected: boolean | null
  orderPlacementEnabled: boolean | null
}

export async function loadSchwabTradingStatus(fetcher: typeof fetch = fetch): Promise<SchwabTradingStatus> {
  try {
    const response = await fetcher('/.netlify/functions/schwab-status', { cache: 'no-store', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error('unavailable')
    const value = await response.json()
    if (typeof value?.connected !== 'boolean' || value.error) throw new Error('unavailable')
    return { connected: value.connected, orderPlacementEnabled: typeof value.orderPlacementEnabled === 'boolean' ? value.orderPlacementEnabled : null }
  } catch { return { connected: null, orderPlacementEnabled: null } }
}

export function schwabTradingLabel(status: SchwabTradingStatus): string {
  if (status.connected === null) return 'Unavailable'
  if (!status.connected) return 'Disconnected'
  if (status.orderPlacementEnabled === true) return 'Connected · Trading enabled'
  if (status.orderPlacementEnabled === false) return 'Connected · Server disabled'
  return 'Connected · Trading unavailable'
}

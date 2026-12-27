export interface TradingSessionStatus { configured: boolean; unlocked: boolean }
export type TradingSessionResult = { ok: true; status: TradingSessionStatus } | { ok: false; code: string; message: string; httpStatus?: number }
const path = '/.netlify/functions/schwab-trading-session'
async function request(method: 'GET' | 'POST' | 'DELETE', key?: string, fetcher: typeof fetch = fetch): Promise<TradingSessionResult> {
  try {
    const response = await fetcher(path, {
      method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15_000),
      ...(method !== 'GET' ? { headers: { 'Content-Type': 'application/json', 'X-SimonFIRE-Order-Request': '1' } } : {}),
      ...(method === 'POST' ? { body: JSON.stringify({ action: 'unlock', key }) } : {}),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      const code = typeof body?.error === 'string' ? body.error : `http_${response.status}`
      const messages: Record<string, string> = {
        invalid_key: 'That trading key was not accepted.', too_many_attempts: 'Too many unlock attempts. Try again in 15 minutes.',
        trading_not_configured: 'Trading unlock has not been set up on this deployment.',
        trading_storage_unavailable: 'Trading access could not be verified. Try again shortly.', forbidden: 'Trading access must be requested from this app.',
      }
      return { ok: false, code, httpStatus: response.status, message: messages[code] ?? 'Trading access could not be updated. Try again.' }
    }
    if (typeof body?.configured !== 'boolean' || typeof body?.unlocked !== 'boolean' || (!body.configured && body.unlocked)) return { ok: false, code: 'invalid_response', message: 'Trading access could not be verified. Refresh and try again.' }
    return { ok: true, status: { configured: body.configured, unlocked: body.unlocked } }
  } catch { return { ok: false, code: 'network', message: 'Trading access is unavailable. Check your connection and retry.' } }
}
export const loadTradingSession = (fetcher?: typeof fetch) => request('GET', undefined, fetcher)
export const unlockTrading = (key: string, fetcher?: typeof fetch) => request('POST', key, fetcher)
export const lockTrading = (fetcher?: typeof fetch) => request('DELETE', undefined, fetcher)

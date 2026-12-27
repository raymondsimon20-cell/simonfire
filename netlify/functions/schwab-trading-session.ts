import { tradingAuth, type createTradingAuth } from './lib/trading-auth'

export function createTradingSessionHandler(deps: { auth: ReturnType<typeof createTradingAuth>; appUrl: () => string }) {
  return async (request: Request): Promise<Response> => {
    const reply = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), {
      status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
    })
    const configured = deps.auth.configured()
    if (request.method === 'GET') return reply({ configured, unlocked: configured && await deps.auth.requireTradingSession(request) })
    if (!['POST', 'DELETE'].includes(request.method)) return reply({ error: 'method_not_allowed' }, 405)
    const allowed = (deps.appUrl() || new URL(request.url).origin).replace(/\/$/, '')
    if (request.headers.get('origin') !== allowed || request.headers.get('x-simonfire-order-request') !== '1') return reply({ error: 'forbidden' }, 403)
    let result
    if (request.method === 'DELETE') result = await deps.auth.lock(request)
    else {
      const raw = await request.text().catch(() => '')
      if (new TextEncoder().encode(raw).length > 8192) return reply({ error: 'invalid_request' }, 400)
      let body
      try { body = JSON.parse(raw) } catch { return reply({ error: 'invalid_request' }, 400) }
      if (body?.action !== 'unlock') return reply({ error: 'invalid_request' }, 400)
      result = await deps.auth.unlock(request, body.key)
    }
    return reply(result.status === 200 ? { configured, unlocked: request.method === 'POST' } : { error: result.code }, result.status, {
      ...(result.cookie ? { 'set-cookie': result.cookie } : {}),
      ...(result.retryAfter ? { 'retry-after': String(result.retryAfter) } : {}),
    })
  }
}
export default createTradingSessionHandler({ auth: tradingAuth, appUrl: () => process.env.APP_URL ?? '' })

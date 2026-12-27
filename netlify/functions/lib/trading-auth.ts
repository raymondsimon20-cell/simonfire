import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { getStore } from '@netlify/blobs'

const COOKIE = '__Host-simonfire-trading'
const TTL = 8 * 60 * 60_000
const WINDOW = 15 * 60_000
const LIMIT = 5
type Conditions = { onlyIfNew: true } | { onlyIfMatch: string }
export interface TradingAuthStorage {
  getWithMetadata(key: string, options: { type: 'json' }): Promise<{ data: unknown; etag?: string } | null>
  setJSON(key: string, data: unknown, options: Conditions): Promise<{ modified: boolean }>
  delete(key: string): Promise<unknown>
}
type Session = { createdAt: number; expiresAt: number; owner: string }
type Counter = { startedAt: number; count: number }
type Outcome = { status: number; code?: string; cookie?: string; retryAfter?: number }
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const clearCookie = `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`
const sessionCookie = (token: string) => `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${TTL / 1000}`

function cookieToken(request: Request): string | null {
  const matches = (request.headers.get('cookie') ?? '').split(';').map(row => row.trim()).filter(row => row.startsWith(`${COOKIE}=`))
  if (matches.length !== 1) return null
  const token = matches[0].slice(COOKIE.length + 1)
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null
}

export function createTradingAuth(deps: { storage: () => TradingAuthStorage; key: () => string | undefined; now?: () => number }) {
  const now = deps.now ?? Date.now
  const ownerKey = () => { const key = deps.key(); return key && key.trim().length >= 24 && key.length <= 4096 ? key : null }
  const configured = () => ownerKey() !== null
  const binding = (key: string) => digest(`simonfire-trading-owner\0${key}`)
  async function requireTradingSession(request: Request): Promise<boolean> {
    const key = ownerKey(), token = cookieToken(request)
    if (!key || !token) return false
    try {
      const row = await deps.storage().getWithMetadata(`sessions/${digest(token)}`, { type: 'json' })
      const session = row?.data as Session | undefined, time = now()
      return !!session && session.owner === binding(key)
        && Number.isFinite(session.createdAt) && Number.isFinite(session.expiresAt) && Number.isFinite(time)
        && session.createdAt <= time && session.expiresAt === session.createdAt + TTL && time < session.expiresAt
    } catch { return false }
  }
  async function reserveAttempt(request: Request, key: string): Promise<Outcome | null> {
    const client = request.headers.get('x-nf-client-connection-ip') || 'unknown-client'
    const id = `attempts/${createHmac('sha256', key).update(client).digest('hex')}`
    const storage = deps.storage(), time = now()
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await storage.getWithMetadata(id, { type: 'json' })
      if (existing && !existing.etag) return { status: 503, code: 'trading_storage_unavailable' }
      const prior = existing?.data as Counter | undefined
      const current = prior && Number.isFinite(prior.startedAt) && Number.isSafeInteger(prior.count) && prior.count >= 0 && time >= prior.startedAt && time < prior.startedAt + WINDOW
        ? prior : { startedAt: time, count: 0 }
      if (current.count >= LIMIT) return { status: 429, code: 'too_many_attempts', retryAfter: Math.max(1, Math.ceil((current.startedAt + WINDOW - time) / 1000)) }
      const written = await storage.setJSON(id, { startedAt: current.startedAt, count: current.count + 1 }, existing ? { onlyIfMatch: existing.etag! } : { onlyIfNew: true })
      if (written.modified) return null
    }
    return { status: 503, code: 'trading_storage_unavailable' }
  }
  async function unlock(request: Request, supplied: unknown): Promise<Outcome> {
    const key = ownerKey()
    if (!key) return { status: 503, code: 'trading_not_configured' }
    if (typeof supplied !== 'string' || supplied.length > 4096) return { status: 400, code: 'invalid_request' }
    try {
      const denied = await reserveAttempt(request, key)
      if (denied) return denied
      // Fixed-length hashes keep comparison independent of the supplied length.
      if (!timingSafeEqual(Buffer.from(digest(supplied), 'hex'), Buffer.from(digest(key), 'hex'))) return { status: 401, code: 'invalid_key' }
      const storage = deps.storage(), previous = cookieToken(request)
      if (previous) await storage.delete(`sessions/${digest(previous)}`)
      const token = randomBytes(32).toString('base64url'), createdAt = now()
      const written = await storage.setJSON(`sessions/${digest(token)}`, { createdAt, expiresAt: createdAt + TTL, owner: binding(key) }, { onlyIfNew: true })
      return written.modified ? { status: 200, cookie: sessionCookie(token) } : { status: 503, code: 'trading_storage_unavailable' }
    } catch { return { status: 503, code: 'trading_storage_unavailable' } }
  }
  async function lock(request: Request): Promise<Outcome> {
    try {
      const token = cookieToken(request)
      if (token) await deps.storage().delete(`sessions/${digest(token)}`)
      return { status: 200, cookie: clearCookie }
    } catch { return { status: 503, code: 'trading_storage_unavailable', cookie: clearCookie } }
  }
  return { configured, requireTradingSession, unlock, lock }
}

export const tradingAuth = createTradingAuth({
  key: () => process.env.SIMONFIRE_TRADING_KEY,
  storage: () => getStore({ name: 'simonfire-trading-auth', consistency: 'strong' }),
})
export const requireTradingSession = (request: Request) => tradingAuth.requireTradingSession(request)

import assert from 'node:assert/strict'
import test from 'node:test'

// All keys, IPs, cookies and storage in these tests are synthetic. No Netlify calls.
const KEY = 'fixture-only-owner-key-2bb10b0afed84a95'
const ORIGIN = 'https://simonfire.example'
const COOKIE = '__Host-simonfire-trading'
const START = 1_800_000_000_000
type Conditions = { onlyIfNew?: boolean; onlyIfMatch?: string }
class MemoryStore {
  rows = new Map<string, { data: unknown; etag: string }>()
  version = 0
  failRead = false
  failWrite = false
  failDelete = false
  conflict = false
  omitEtag = false
  async getWithMetadata(key: string, _options: { type: 'json' }) {
    if (this.failRead) throw new Error('fixture read failure')
    const row = this.rows.get(key)
    return row ? { data: structuredClone(row.data), etag: this.omitEtag ? undefined : row.etag } : null
  }
  async setJSON(key: string, data: unknown, options: Conditions) {
    if (this.failWrite) throw new Error('fixture write failure')
    const row = this.rows.get(key)
    if (this.conflict || (options.onlyIfNew && row) || (options.onlyIfMatch && options.onlyIfMatch !== row?.etag)) return { modified: false }
    this.rows.set(key, { data: structuredClone(data), etag: String(++this.version) })
    return { modified: true }
  }
  async delete(key: string) {
    if (this.failDelete) throw new Error('fixture deletion failure')
    this.rows.delete(key)
  }
}

// A missing implementation is an explicit assertion before the first implementation run.
function implementation(path: string, name: string): any {
  let module: any = {}
  try { module = require(path) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw error
  }
  assert.equal(typeof module[name], 'function', `${name} must implement the trading session boundary`)
  return module[name]
}
function fixture() {
  const create = implementation('../netlify/functions/lib/trading-auth', 'createTradingAuth')
  const storage = new MemoryStore()
  let key: string | undefined = KEY
  let time = START
  const auth = create({ storage: () => storage, key: () => key, now: () => time })
  const handler = implementation('../netlify/functions/schwab-trading-session', 'createTradingSessionHandler')({ auth, appUrl: () => ORIGIN })
  return { auth, handler, storage, setKey: (value: string | undefined) => { key = value }, setTime: (value: number) => { time = value } }
}
function request(method = 'GET', body?: unknown, cookie?: string, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}/.netlify/functions/schwab-trading-session`, {
    method,
    headers: { Origin: ORIGIN, 'x-simonfire-order-request': '1', 'Content-Type': 'application/json', 'x-nf-client-connection-ip': '192.0.2.10', ...(cookie ? { Cookie: cookie } : {}), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}
async function unlock(f: ReturnType<typeof fixture>, cookie?: string) {
  const response: Response = await f.handler(request('POST', { action: 'unlock', key: KEY }, cookie))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.clone().json(), { configured: true, unlocked: true })
  const setCookie = response.headers.get('set-cookie')!
  assert.ok(setCookie)
  return { response, setCookie, cookie: setCookie.split(';')[0] }
}

test('unconfigured or short keys never unlock and status exposes only booleans', async () => {
  const f = fixture()
  for (const key of [undefined, '', 'a'.repeat(23), ' '.repeat(30)]) {
    f.setKey(key)
    const response = await f.handler(request())
    assert.deepEqual(await response.json(), { configured: false, unlocked: false })
    assert.equal((await f.handler(request('POST', { action: 'unlock', key: KEY }))).status, 503)
    assert.equal(await f.auth.requireTradingSession(request()), false)
  }
  assert.equal(f.storage.rows.size, 0)
})

test('wrong and missing owner keys cannot create a session', async () => {
  const f = fixture()
  for (const key of ['incorrect', 'x'.repeat(1000), undefined]) {
    const response = await f.handler(request('POST', { action: 'unlock', key }))
    assert.equal(response.status, key === undefined ? 400 : 401)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.equal(JSON.stringify(await response.json()).includes(KEY), false)
  }
  assert.equal([...f.storage.rows.keys()].some(key => key.startsWith('sessions/')), false)
})

test('unlock issues a bounded opaque secure cookie and server expiry controls authentication', async () => {
  const f = fixture()
  const { cookie, setCookie, response } = await unlock(f)
  assert.match(cookie, /^__Host-simonfire-trading=[A-Za-z0-9_-]{43}$/)
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=28800']) assert.ok(setCookie.includes(flag))
  assert.ok(!setCookie.includes('Domain='))
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.ok(!setCookie.includes(KEY))
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), true)
  assert.deepEqual(await (await f.handler(request('GET', undefined, cookie))).json(), { configured: true, unlocked: true })
  const persisted = JSON.stringify([...f.storage.rows])
  assert.ok(!persisted.includes(KEY))
  assert.ok(!persisted.includes(cookie.split('=')[1]))
  assert.ok(!persisted.includes('192.0.2.10'))
  f.setTime(START + 28_800_000 - 1)
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), true)
  f.setTime(START + 28_800_000)
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, `${cookie}; expiresAt=9999999999999`)), false)
})

test('logout revokes a copied cookie and clears the browser cookie', async () => {
  const f = fixture()
  const { cookie } = await unlock(f)
  const response = await f.handler(request('DELETE', undefined, cookie))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { configured: true, unlocked: false })
  assert.match(response.headers.get('set-cookie'), /Max-Age=0/)
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), false)
  assert.equal((await f.handler(request('DELETE'))).status, 200)
})

test('owner key rotation and malformed, duplicate, unknown or future sessions fail closed', async () => {
  const f = fixture()
  const { cookie } = await unlock(f)
  for (const bad of ['', `${COOKIE}=x`, `${COOKIE}=${'a'.repeat(44)}`, `${COOKIE}=${'a'.repeat(43)}`, `${cookie}; ${cookie}`, `${COOKIE}=%2e%2e%2f`]) {
    assert.equal(await f.auth.requireTradingSession(request('GET', undefined, bad)), false)
  }
  f.setTime(START - 1)
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), false)
  f.setTime(START)
  f.setKey(`${KEY}-rotated`)
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), false)
  f.setKey(undefined)
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), false)
})

test('all mutations require the matching Origin and app order request header', async () => {
  const f = fixture()
  const { cookie } = await unlock(f)
  const rejectedHeaders: Record<string, string>[] = [{ Origin: '' }, { Origin: 'https://evil.example' }, { 'x-simonfire-order-request': '' }, { Origin: 'null' }]
  for (const method of ['POST', 'DELETE']) for (const headers of rejectedHeaders) {
    const response = await f.handler(request(method, method === 'POST' ? { action: 'unlock', key: KEY } : undefined, cookie, headers))
    assert.equal(response.status, 403)
    assert.equal(response.headers.get('set-cookie'), null)
  }
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), true)
  assert.equal((await f.handler(request('PUT'))).status, 405)
  assert.equal((await f.handler(request('POST', { action: 'place', key: KEY }))).status, 400)
})

test('failed unlocks throttle through conditional writes without persisting raw IPs', async () => {
  const f = fixture()
  for (let i = 0; i < 5; i++) assert.equal((await f.handler(request('POST', { action: 'unlock', key: 'wrong' }))).status, 401)
  const throttled = await f.handler(request('POST', { action: 'unlock', key: KEY }))
  assert.equal(throttled.status, 429)
  assert.ok(Number(throttled.headers.get('retry-after')) > 0)
  assert.ok(!JSON.stringify([...f.storage.rows]).includes('192.0.2.10'))
  assert.equal((await f.handler(request('POST', { action: 'unlock', key: KEY }, undefined, { 'x-nf-client-connection-ip': '192.0.2.11' }))).status, 200)
  f.setTime(START + 900_000)
  await unlock(f)
})

test('concurrent unlock failures cannot bypass the per-client budget', async () => {
  const f = fixture()
  const responses: Response[] = await Promise.all(Array.from({ length: 16 }, () => f.handler(request('POST', { action: 'unlock', key: 'wrong' }))))
  assert.ok(responses.filter(response => response.status === 401).length <= 5)
  assert.ok(responses.every(response => [401, 429, 503].includes(response.status)))
  assert.ok(responses.some(response => response.status !== 401))
})

test('missing storage, failed writes, conflicts and unreadable sessions never authenticate', async () => {
  const f = fixture()
  const { cookie } = await unlock(f)
  f.storage.failRead = true
  assert.equal(await f.auth.requireTradingSession(request('GET', undefined, cookie)), false)
  assert.deepEqual(await (await f.handler(request('GET', undefined, cookie))).json(), { configured: true, unlocked: false })
  assert.equal((await f.handler(request('POST', { action: 'unlock', key: KEY }))).status, 503)
  f.storage.failRead = false
  f.storage.failWrite = true
  assert.equal((await f.handler(request('POST', { action: 'unlock', key: KEY }))).status, 503)
  f.storage.failWrite = false
  f.storage.failDelete = true
  const lock = await f.handler(request('DELETE', undefined, cookie))
  assert.equal(lock.status, 503, 'a failed revocation must never claim the session was revoked')
  assert.match(lock.headers.get('set-cookie'), /Max-Age=0/)
  f.storage.failDelete = false
  f.storage.conflict = true
  assert.equal((await f.handler(request('POST', { action: 'unlock', key: KEY }))).status, 503)
  f.storage.conflict = false
  f.storage.omitEtag = true
  assert.equal((await f.handler(request('POST', { action: 'unlock', key: KEY }))).status, 503)
  const create = implementation('../netlify/functions/lib/trading-auth', 'createTradingAuth')
  const unavailable = create({ storage: () => { throw new Error('not configured') }, key: () => KEY })
  assert.equal(await unavailable.requireTradingSession(request('GET', undefined, cookie)), false)
})

test('client helpers use same-origin cookies and structured errors without persisting the key', async () => {
  const load = implementation('../src/lib/trading-session', 'loadTradingSession')
  const unlockClient = implementation('../src/lib/trading-session', 'unlockTrading')
  const lockClient = implementation('../src/lib/trading-session', 'lockTrading')
  const f = fixture()
  let browserCookie = ''
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(input, '/.netlify/functions/schwab-trading-session')
    assert.equal(init?.credentials, 'same-origin')
    assert.equal(init?.cache, 'no-store')
    const headers = new Headers(init?.headers)
    headers.set('Origin', ORIGIN)
    if (browserCookie) headers.set('Cookie', browserCookie)
    const response = await f.handler(new Request(`${ORIGIN}${input}`, { ...init, headers }))
    if (response.headers.has('set-cookie')) browserCookie = response.headers.get('set-cookie')!.split(';')[0]
    return response
  }
  assert.deepEqual(await load(fetcher), { ok: true, status: { configured: true, unlocked: false } })
  assert.deepEqual(await unlockClient(KEY, fetcher), { ok: true, status: { configured: true, unlocked: true } })
  assert.deepEqual(await lockClient(fetcher), { ok: true, status: { configured: true, unlocked: false } })
  const wrong = await unlockClient('wrong', fetcher)
  assert.equal(wrong.ok, false)
  assert.equal(wrong.code, 'invalid_key')
  assert.equal(wrong.httpStatus, 401)
  const offline = await load(async () => { throw new Error('offline') })
  assert.equal(offline.ok, false)
  assert.equal(offline.code, 'network')
  for (const body of [{}, { configured: 'true', unlocked: true }, { configured: false, unlocked: true }]) {
    const result = await load(async () => new Response(JSON.stringify(body)))
    assert.equal(result.ok, false)
    assert.equal(result.code, 'invalid_response')
  }
})

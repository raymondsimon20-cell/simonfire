import assert from 'node:assert/strict'
import { createLatestProtectionTask, protectionFreshnessKey } from '../src/lib/use-protection-analysis.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

// A slow account A must never replace account B, even if A finishes last.
const task = createLatestProtectionTask()
const a = deferred<string>(), b = deferred<string>()
const first = task.run(() => a.promise)
const second = task.run(() => b.promise)
b.resolve('account B')
assert.equal(await second, 'account B')
a.resolve('account A')
assert.equal(await first, null)

// Unmount/input invalidation also cancels a draft which is already in flight.
const draft = deferred<string>()
const pendingDraft = task.run(() => draft.promise)
task.cancel()
draft.resolve('old draft')
assert.equal(await pendingDraft, null)

// A late worker failure cannot overwrite the current successful calculation.
const failed = deferred<string>()
const obsolete = task.run(() => failed.promise)
assert.equal(await task.run(async () => 'current'), 'current')
failed.reject(new Error('old worker failed'))
assert.equal(await obsolete, null)
await assert.rejects(task.run(async () => { throw new Error('current worker failed') }), /current worker failed/)
console.log('Protection latest-request sequencing passed')

// Ordinary 30-second ticks reuse the analysis; exact expiry and future-clock gates invalidate it.
const timestamp = 1000000
assert.equal(protectionFreshnessKey(timestamp+1,[timestamp]),protectionFreshnessKey(timestamp+30000,[timestamp]))
assert.notEqual(protectionFreshnessKey(timestamp+300000,[timestamp]),protectionFreshnessKey(timestamp+300001,[timestamp]))
assert.notEqual(protectionFreshnessKey(timestamp-1,[timestamp]),protectionFreshnessKey(timestamp,[timestamp]))
assert.notEqual(protectionFreshnessKey(timestamp-60001,[timestamp]),protectionFreshnessKey(timestamp-60000,[timestamp]))
assert.equal(protectionFreshnessKey(timestamp,[undefined,null,NaN]),'missing|missing|missing')
console.log('Protection freshness boundaries passed')

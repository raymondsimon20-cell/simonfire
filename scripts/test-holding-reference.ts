import assert from 'node:assert/strict'
import {validateHoldingElection,holdingElectionStatus,observedIncomeCadence} from '../src/lib/holding-reference'
const now=Date.parse('2026-10-15T18:00:00Z')
const raw={accountId:'a',symbol:'CLM',drip:'reinvest',cadence:'Monthly',terms:'Broker confirms issuer plan participation',asOf:'2026-10-14',source:'document: Schwab elections screen October 14'}
const evidence=validateHoldingElection(raw,now)
assert.match(holdingElectionStatus(evidence,now),/user-recorded/i)
assert.match(holdingElectionStatus({...evidence,asOf:'2025-10-14'},now),/stale/i)
assert.match(holdingElectionStatus(undefined,now),/unavailable/i)
assert.throws(()=>validateHoldingElection({...raw,source:''},now),/source/i)
assert.throws(()=>validateHoldingElection({...raw,asOf:'2026-10-16'},now),/date/i)
assert.throws(()=>validateHoldingElection({...raw,drip:'verified'},now),/election/i)
assert.equal(observedIncomeCadence(['2026-07-15','2026-08-15','2026-09-15','2026-10-15']), 'Monthly')
assert.equal(observedIncomeCadence(['2026-10-01','2026-10-08','2026-10-15','2026-10-22']), 'Weekly')
assert.equal(observedIncomeCadence(['2026-10-01']),null)
assert.equal(observedIncomeCadence(['2026-10-01','2026-10-01','2026-10-01','2026-10-01']),null,'duplicate payments do not establish cadence')
console.log('holding reference: account election evidence, dates, unavailable/stale states and observed cadence passed')

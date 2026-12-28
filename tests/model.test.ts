import test from 'node:test'
import assert from 'node:assert/strict'
import {
  launchTimes,
  parseId,
  readEntries,
  mergeEntries,
  streamId,
  encode,
  addressHash,
  backup,
  amount,
  units,
  accrued,
  maxAmount,
  status,
  type Stream,
} from '../src/model'
const testId = 'tstream1yxruadr5c02n37sn392ejrvczsyfrmjv7m0ynjpgkrhhzym66n5qez4qck'
const hash = parseId(testId).hash
const id = streamId('mainnet', hash)
test('imports either dashboard, savedStreams, legacy IDs and de-duplicates', () => {
  const list = readEntries(
    [
      id,
      id.toUpperCase(),
      'https://streaming.kuhi.to/stream/' + id,
      'https://streaming.fireacademy.io/stream/' + id + '?old=1',
      encode('s', hash),
    ].join('\n'),
    'mainnet',
  )
  assert.deepEqual(list, [{ id, label: '' }])
  assert.deepEqual(readEntries(JSON.stringify([id]), 'mainnet'), list)
  assert.deepEqual(readEntries(JSON.stringify({ savedStreams: [id] }), 'mainnet'), list)
  assert.deepEqual(readEntries(encode('ts', hash), 'testnet11'), [{ id: testId, label: '' }])
})
test('rejects invalid checksums, foreign sites, network confusion and wrong-sized payloads', () => {
  for (const s of [
    id.slice(0, -1) + '!',
    id + 'a',
    testId,
    'https://example.org/stream/' + id,
    encode('stream', new Uint8Array(25)),
    encode('xch', hash),
  ])
    assert.throws(() => readEntries(s, 'mainnet'))
  assert.throws(() => addressHash(encode('txch', hash), 'mainnet'))
  assert.throws(() => readEntries(id + '\nbad', 'mainnet'))
})
test('backup contains only portable labels and IDs, and merges keep existing names', () => {
  const original = [{ id, label: 'Payroll', error: 'private metadata' }]
  const saved = backup(original, 'mainnet')
  assert.ok(!saved.includes('private metadata'))
  const imported = readEntries(saved, 'mainnet')
  assert.equal(imported[0].label, 'Payroll')
  assert.deepEqual(mergeEntries(imported, [{ id, label: 'replacement' }]), imported)
  assert.throws(() => readEntries(saved, 'testnet11'))
})
test('decimal processing avoids floating point, overflow, and rounding up', () => {
  assert.equal(amount('0.000000000001', 12), 1n)
  assert.equal(units(1234567n, 3), '1,234.567')
  assert.equal(amount('18446744.073709551615', 12), maxAmount)
  assert.equal(units(1n, 12, 6), '<0.000001')
  for (const n of ['18446744.073709551616', '0', '1e3', '.1', '-6', '0.0000000000001'])
    assert.throws(() => amount(n, 12))
  assert.throws(() => amount('1.0001', 3))
})
test('vesting floors once per claim and uses the remaining coin, including after maturity', () => {
  const stream = { remaining: 7n, start: 1, last: 5, end: 10 } as Stream
  assert.equal(accrued(stream, 2), 0n)
  assert.equal(accrued(stream, 6), 1n)
  assert.equal(accrued(stream, 100), 7n)
  assert.equal(status(stream, 0), 'Scheduled')
  assert.equal(status(stream, 10), 'Matured')
})

test('start now uses the review clock and reports end and scheduled start errors separately', () => {
  const at = 1_800_000_000
  const when = (delta: number) => new Date((at + delta) * 1000).toISOString()
  assert.deepEqual(launchTimes(undefined, when(60), at), { start: at, end: at + 60 })
  assert.deepEqual(launchTimes(when(300), when(600), at), { start: at + 300, end: at + 600 })
  for (const invalid of [when(-10), when(59), '']) {
    assert.throws(() => launchTimes(undefined, invalid, at), /end (date|time)/)
  }
  assert.throws(() => launchTimes(when(-5), when(600), at), /future date/)
  assert.throws(() => launchTimes(when(601), when(600), at), /end time after/)
})

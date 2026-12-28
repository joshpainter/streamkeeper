import test from 'node:test'
import assert from 'node:assert/strict'
import { availablePayments, paymentTotals } from '../src/claims'
import { type Row, type Stream } from '../src/model'

function row(id: string, fields: Partial<Stream> = {}): Row {
  return {
    id,
    label: '',
    data: {
      role: 'incoming',
      recipient: 'test',
      start: 100,
      last: 100,
      end: 200,
      checked: 120,
      total: 100n,
      remaining: 100n,
      returned: 0n,
      history: [],
      ...fields,
    },
  }
}

test('the summary and Claim all include only payable incoming and self streams at a verified cutoff', () => {
  const assetId = 'a'.repeat(64)
  const rows: Row[] = [
    row('one'),
    row('two', { role: 'both', assetId }),
    row('matured', { assetId, end: 130 }),
    row('watch', { role: 'watching' }),
    row('out', { role: 'outgoing' }),
    row('empty', { remaining: 0n }),
    row('future', { start: 170, last: 170 }),
    row('fraction', { assetId: 'b'.repeat(64), remaining: 1n }),
    { ...row('pending'), pending: { kind: 'claim', until: 900 } },
    { ...row('loading'), loading: true },
    { ...row('stale'), error: 'network' },
    { id: 'unknown', label: '' },
  ]
  assert.deepEqual(availablePayments(rows, undefined, 190), [])
  const payable = availablePayments(rows, 150, 190)
  assert.deepEqual(
    payable.map((c) => [c.id, c.time, c.payout]),
    [
      ['one', 150, 50n],
      ['two', 150, 50n],
      ['matured', 130, 100n],
    ],
  )
  assert.deepEqual(
    paymentTotals(payable).map((t) => [t.id, t.amount, t.count]),
    [
      ['base', 50n, 1],
      [assetId, 150n, 2],
    ],
  )
  assert.deepEqual(
    availablePayments(rows, 150, 120).map((c) => c.payout),
    [20n, 20n, 66n],
  )
})

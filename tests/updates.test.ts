import test from 'node:test'
import assert from 'node:assert/strict'
import { changedStreams, coinFromJson } from '../src/chain'
import { bytes, hex, streamId, type Row, type Stream } from '../src/model'

function record(parent: string, spent = 0) {
  const coin = { parent_coin_info: parent.repeat(32), puzzle_hash: 'aa'.repeat(32), amount: '10' }
  const name = hex(coinFromJson(coin).coinId())
  return { name, id: streamId('testnet11', bytes(name)), result: { coin, spent_block_index: spent } }
}

test('batched checks follow current coins by ID and ignore response order', async (t) => {
  const unchanged = record('01')
  const claimed = record('02', 30)
  const created = record('03')
  const missing = record('04')
  const unknown = record('05')
  const original = record('06')
  const rows: Row[] = [
    { id: unchanged.id, label: '', data: { liveCoinId: unchanged.name } as Stream },
    { id: original.id, label: '', data: { liveCoinId: claimed.name } as Stream },
    { id: created.id, label: '' },
    { id: missing.id, label: '', data: { liveCoinId: missing.name } as Stream },
    { id: unknown.id, label: '' },
    { id: record('07').id, label: '', data: {} as Stream },
    { id: record('08').id, label: '', loading: true },
  ]
  const calls: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push([url, JSON.parse(String(options.body))])
    return Response.json({
      success: true,
      coin_records: [created.result, claimed.result, unchanged.result],
    })
  })
  const signal = new AbortController().signal
  const changed = await changedStreams('testnet11', rows, signal)
  assert.deepEqual(new Set(changed), new Set([original.id, created.id, missing.id]))
  assert.deepEqual(await changedStreams('testnet11', rows.slice(-2), signal), [])
  assert.deepEqual(calls, [
    [
      'https://testnet11.api.coinset.org/get_coin_records_by_names',
      {
        names: [unchanged, claimed, created, missing, unknown].map((r) => '0x' + r.name),
        include_spent_coins: true,
      },
    ],
  ])
})

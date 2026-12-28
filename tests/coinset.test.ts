import test from 'node:test'
import assert from 'node:assert/strict'
import { coinsetPost, transactionBlock } from '../src/coinset'
import { claimTime, type Stream } from '../src/model'

function state(timestamp: number | null, synced = true) {
  return {
    success: true,
    blockchain_state: {
      sync: { synced, sync_mode: false },
      peak: { height: 124, timestamp, prev_transaction_block_height: 120 },
    },
  }
}

test('a transaction peak provides the clock and never advances a claim past maturity', async (t) => {
  const rpc = t.mock.method(globalThis, 'fetch', async () => Response.json(state(1550)))
  const block = await transactionBlock('mainnet')
  assert.deepEqual(block, { height: 124, timestamp: 1550 })
  assert.equal(rpc.mock.callCount(), 1)
  const stream = { end: 1600 } as Stream
  assert.equal(claimTime(stream, block.timestamp, 1800), 1550)
  assert.equal(claimTime(stream, 1800, 1900), 1600)
  assert.equal(claimTime(stream, 1800, 1400), 1400)
})
test('a non-transaction peak uses the exact prior transaction height on the selected network', async (t) => {
  const calls: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    calls.push([url, JSON.parse(String(options.body))])
    return Response.json(
      calls.length === 1
        ? state(null)
        : { success: true, block_record: { height: 120, timestamp: 1421 } },
    )
  })
  assert.deepEqual(await transactionBlock('testnet11'), { height: 120, timestamp: 1421 })
  assert.deepEqual(calls, [
    ['https://testnet11.api.coinset.org/get_blockchain_state', {}],
    ['https://testnet11.api.coinset.org/get_block_record_by_height', { height: 120 }],
  ])
})
test('missing, mismatched, or unsynced chain time fails closed', async (t) => {
  const queue = [
    state(1500, false),
    state(0),
    state(null),
    { success: true, block_record: { height: 119, timestamp: 1485 } },
    state(null),
    { success: true, block_record: { height: 120, timestamp: null } },
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(queue.shift()))
  await assert.rejects(transactionBlock('mainnet'), /not synced/)
  for (let i = 0; i < 3; i++) await assert.rejects(transactionBlock('mainnet'), /Could not verify/)
  assert.equal(queue.length, 0)
})

test('Coinset number parsing preserves amounts larger than safe JavaScript integers', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{"success":true,"height":9999999,"amount":18446744073709551615}'),
  )
  const result = await coinsetPost<{ height: number; amount: bigint }>(
    'mainnet',
    'get_coin_records_by_names',
    {},
  )
  assert.equal(result.height, 9999999)
  assert.equal(result.amount, 18446744073709551615n)
})

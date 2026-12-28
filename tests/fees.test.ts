import test from 'node:test'
import assert from 'node:assert/strict'
import { ConsensusConstants, Simulator, minimumFee, spendBundleCost } from 'chia-wallet-sdk-wasm'
import { standardRate, withFee } from '../src/fees'
import { launch, toWallet } from '../src/spends'
import { issue } from './simulator'

const quote = {
  success: true,
  full_node_synced: true,
  target_times: [60, 300, 3600],
  last_tx_block_height: 5155871,
  estimates: [900000000, 305000001, 250000000],
}

test('Sage Standard pricing rounds up in hundredths and respects both floors', () => {
  assert.equal(standardRate(quote), 611n)
  assert.equal(standardRate({ ...quote, estimates: [1, 2, 3] }), minimumFee(100n))
  assert.equal(standardRate({ ...quote, estimates: [900000000, 250000000, 400000000] }), 800n)
  assert.throws(() => standardRate({ ...quote, full_node_synced: false }))
  assert.throws(() => standardRate({ ...quote, estimates: [1, -1, 3] }))
  assert.throws(() => standardRate({ ...quote, target_times: [60, 3600, 300] }))
})

test('the suggested CAT fee includes the extra XCH input, and the final bundle remains spendable', async (t) => {
  const sim = new Simulator()
  const sender = sim.bls(50000n),
    receiver = sim.bls(5n),
    payer = sim.bls(5000000000n)
  const token = issue(sim, sender)
  const requests: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    requests.push([url, JSON.parse(String(options.body))])
    return Response.json(quote)
  })
  const built = await withFee('testnet11', 'suggested', async (fee) => {
    const inputs = [{ coin: token.coin, cat: token, pk: sender.pk }, ...(fee ? [payer] : [])]
    return launch(inputs, {
      network: 'testnet11',
      recipient: receiver.puzzleHash,
      assetId: token.info.assetId,
      start: 1000,
      end: 3000,
      amount: 30000n,
      fee,
    })
  })
  assert.equal(built.feeSource, 'standard')
  assert.deepEqual(requests, [
    [
      'https://testnet11.api.coinset.org/get_fee_estimate',
      { cost: 50000000, target_times: [60, 300, 3600] },
    ],
  ])
  assert.equal(built.spends.length, 2)
  const cost = spendBundleCost(built.spends, ConsensusConstants.testnet11(), quote.last_tx_block_height)
  assert.equal(built.fee, (cost * 611n + 99n) / 100n)
  assert.ok(built.spends.map(toWallet).every((s) => s.solution.length > 0))
  sim.spendCoins(built.spends, [sender.sk, payer.sk])
})
test('manual fees skip estimates, and an unavailable estimate is labeled as a minimum', async (t) => {
  const rpc = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  const sim = new Simulator()
  const sender = sim.bls(5000000000n),
    receiver = sim.bls(5n)
  const build = async (fee: bigint) =>
    launch([sender], {
      network: 'mainnet',
      recipient: receiver.puzzleHash,
      start: 1000,
      end: 3000,
      amount: 30000n,
      fee,
    })
  const manual = await withFee('mainnet', 12n, build)
  assert.equal(manual.fee, 12n)
  assert.equal(manual.feeSource, undefined)
  assert.equal(rpc.mock.callCount(), 0)
  const fallback = await withFee('mainnet', 'suggested', build)
  assert.equal(fallback.feeSource, 'minimum')
  assert.equal(rpc.mock.callCount(), 1)
  assert.equal(fallback.fee, minimumFee(spendBundleCost(fallback.spends, ConsensusConstants.mainnet())))
})

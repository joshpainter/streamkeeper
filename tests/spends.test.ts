import test from 'node:test'
import assert from 'node:assert/strict'
import { Simulator, type Coin, type CoinSpend } from 'chia-wallet-sdk-wasm'
import { issue } from './simulator'
import { follow, type Chain } from '../src/chain'
import { launch, settle, settleMany, walletInput, type Input } from '../src/spends'
import { claimTime, hex, paid, parseId } from '../src/model'

function simulatorChain(sim: Simulator): Chain {
  return {
    async record(id) {
      const s = sim.coinState(id)!
      return { coin: s.coin, created: s.createdHeight!, spent: s.spentHeight ?? 0, timestamp: 0 }
    },
    async spend(id) {
      return sim.coinSpend(id)!
    },
  }
}
function fromWallet(coin: Coin, spend: CoinSpend, source: Input) {
  const proof = source.cat?.lineageProof
  return walletInput(
    {
      coin: {
        parent_coin_info: hex(coin.parentCoinInfo),
        puzzle_hash: hex(coin.puzzleHash),
        amount: String(coin.amount),
      },
      coinName: hex(coin.coinId()),
      puzzle: hex(spend.puzzleReveal),
      confirmedBlockIndex: 1,
      locked: false,
      lineageProof: proof
        ? {
            parentName: hex(proof.parentParentCoinInfo),
            amount: String(proof.parentAmount),
            innerPuzzleHash: hex(proof.parentInnerPuzzleHash),
          }
        : null,
    },
    source.cat?.info.assetId,
  )
}

for (const cat of [false, true])
  for (const stop of [false, true])
    test(
      (cat ? 'CAT' : 'XCH') + ' launch, partial claim, ' + (stop ? 'clawback' : 'final payout'),
      async () => {
        const sim = new Simulator()
        const chain = simulatorChain(sim)
        const user = sim.bls(25000n),
          receiver = sim.bls(10n),
          fees = sim.bls(500n)
        const token = cat ? issue(sim, user) : undefined
        const inputs: Input[] = [
          { coin: token?.coin ?? user.coin, pk: user.pk, cat: token },
          { coin: fees.coin, pk: fees.pk },
        ]
        const plan = {
          network: 'testnet11' as const,
          recipient: receiver.puzzleHash,
          clawback: stop ? user.puzzleHash : undefined,
          assetId: token?.info.assetId,
          start: 1000,
          end: 3000,
          fee: 1n,
          amount: 20000n,
        }
        const { spends, id } = launch(inputs, plan)
        for (const i of inputs) {
          const rebuilt = fromWallet(
            i.coin,
            spends.find((p) => hex(p.coin.coinId()) === hex(i.coin.coinId()))!,
            i,
          )
          assert.equal(hex(rebuilt.pk.toBytes()), hex(i.pk.toBytes()))
        }
        sim.spendCoins(spends, [user.sk, fees.sk])
        assert.ok(sim.coinState(parseId(id).hash))
        const first = await follow(id, chain)
        assert.equal(first.stream.liveCoinId, hex(first.live!.coin.coinId()))
        assert.equal(first.stream.total, 20000n)
        assert.equal(first.stream.assetId, token && hex(token.info.assetId))
        sim.setNextTimestamp(1500n)
        sim.passTime(1n)
        const payer = sim.bls(10000n)
        const deviceTime = 1600
        // Reproduce the previous behavior with the device ahead of the last block.
        if (!stop) {
          const early = settle([payer], receiver.pk, first.live!, deviceTime, false, 10n)
          assert.throws(
            () => sim.spendCoins(early, [payer.sk, receiver.sk]),
            /AssertSecondsAbsoluteFailed/,
          )
        }
        const cutoff = claimTime(first.stream, 1500, deviceTime)
        const claim = settle([payer], receiver.pk, first.live!, cutoff, false, 10n)
        sim.spendCoins(claim, [payer.sk, receiver.sk])
        const second = await follow(id, chain)
        assert.equal(second.stream.liveCoinId, hex(second.live!.coin.coinId()))
        assert.notEqual(second.stream.liveCoinId, first.stream.liveCoinId)
        assert.equal(second.stream.remaining, 15000n)
        assert.equal(second.stream.last, 1500)
        assert.equal(second.stream.history[0].amount, 5000n)
        const secondPayer = sim.bls(1000n)
        sim.setNextTimestamp(stop ? 1900n : 3100n)
        sim.passTime(1n)
        const signer = stop ? user : receiver
        const final = settle([secondPayer], signer.pk, second.live!, stop ? 2000 : 3000, stop, 0n)
        sim.spendCoins(final, [secondPayer.sk, signer.sk])
        const closed = await follow(id, chain)
        assert.equal(closed.live, undefined)
        assert.equal(closed.stream.liveCoinId, undefined)
        assert.equal(paid(closed.stream), stop ? 10000n : 20000n)
        assert.equal(closed.stream.returned, stop ? 10000n : 0n)
        assert.equal(closed.stream.history.length, 2)
      },
    )

test('one atomic claim covers XCH and CAT streams, repeated addresses, distinct addresses and cutoffs', async () => {
  const sim = new Simulator()
  const chain = simulatorChain(sim)
  const receiver = sim.bls(1n)
  const other = sim.bls(1n)
  const payer = sim.bls(7n)
  const extra = sim.bls(5n)
  const streams: (Parameters<typeof settleMany>[1][number] & { id: string })[] = []
  for (const [recipient, cat, end] of [
    [receiver, false, 2000],
    [receiver, true, 1500],
    [receiver, false, 2000],
    [other, true, 3000],
  ] as const) {
    const user = sim.bls(2000n)
    const token = cat ? issue(sim, user) : undefined
    const tx = launch([{ coin: token?.coin ?? user.coin, pk: user.pk, cat: token }], {
      network: 'testnet11',
      recipient: recipient.puzzleHash,
      assetId: token?.info.assetId,
      start: 1000,
      end,
      amount: 1000n,
      fee: 0n,
    })
    sim.spendCoins(tx.spends, [user.sk])
    const { live, stream } = await follow(tx.id, chain)
    streams.push({
      id: tx.id,
      authority: recipient.pk,
      live: live!,
      time: claimTime(stream, 1600, 1700),
    })
  }
  sim.setNextTimestamp(1600n)
  sim.passTime(1n)
  const inputs = [payer, extra]
  assert.throws(() => settleMany(inputs, [], 0n), /selection/)
  assert.throws(() => settleMany(inputs, [streams[0], streams[0]], 0n), /Duplicate/)
  assert.throws(
    () => settleMany(inputs, [streams[0], { ...streams[1], authority: other.pk }], 0n),
    /cannot authorize/,
  )
  const spends = settleMany(inputs, streams, 10n)
  assert.equal(spends.length, 8)
  assert.equal(spends.filter((s) => s.coin.amount === 0n).length, 2)
  const keys = [payer.sk, extra.sk, receiver.sk, other.sk]
  assert.throws(() => sim.spendCoins(spends.slice(0, -1), keys))
  sim.spendCoins(spends, keys)
  const states = await Promise.all(streams.map(({ id }) => follow(id, chain)))
  assert.deepEqual(
    states.map(({ stream }) => paid(stream)),
    [600n, 1000n, 600n, 300n],
  )
  assert.deepEqual(
    states.map(({ stream }) => stream.remaining),
    [400n, 0n, 400n, 700n],
  )
  assert.deepEqual(
    states.map(({ stream }) => stream.last),
    [1600, 1500, 1600, 1600],
  )
})

test('two streams of the same CAT pay the same recipient in one bundle with no fee', async () => {
  const sim = new Simulator()
  const chain = simulatorChain(sim)
  const sender = sim.bls(3000n)
  const recipient = sim.bls(5n)
  const token = issue(sim, sender)
  const streams = []
  for (const cat of [token, token.child(sender.puzzleHash, 2000n)]) {
    const { id, spends } = launch([{ coin: cat.coin, pk: sender.pk, cat }], {
      network: 'testnet11',
      recipient: recipient.puzzleHash,
      assetId: token.info.assetId,
      start: 1000,
      end: 2000,
      amount: 1000n,
      fee: 0n,
    })
    sim.spendCoins(spends, [sender.sk])
    const { live } = await follow(id, chain)
    streams.push({ id, live: live!, authority: recipient.pk, time: 1500 })
  }
  sim.setNextTimestamp(1500n)
  sim.passTime(1n)
  const batch = settleMany([recipient], streams, 0n)
  assert.equal(batch.length, 4)
  sim.spendCoins(batch, [recipient.sk])
  for (const { id } of streams) {
    const { stream } = await follow(id, chain)
    assert.equal(stream.remaining, 500n)
    assert.equal(stream.assetId, hex(token.info.assetId))
  }
})

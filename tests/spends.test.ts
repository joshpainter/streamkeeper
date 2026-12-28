import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Action,
  Clvm,
  Simulator,
  Spends,
  type BlsPairWithCoin,
  type Coin,
  type CoinSpend,
} from 'chia-wallet-sdk-wasm'
import { follow, type Chain } from '../src/chain'
import { launch, settle, walletInput, type Input } from '../src/spends'
import { hex, paid, parseId } from '../src/model'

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
function issue(sim: Simulator, user: BlsPairWithCoin) {
  const ctx = new Clvm()
  const spends = new Spends(ctx, user.puzzleHash)
  spends.addXch(user.coin)
  const finish = spends.prepare(spends.apply([Action.singleIssueCat(undefined, user.coin.amount)]))
  for (const pending of finish.pendingSpends())
    finish.insert(
      pending.coin().coinId(),
      ctx.standardSpend(user.pk, ctx.delegatedSpend(pending.conditions())),
    )
  const result = finish.spend()
  sim.spendCoins(ctx.coinSpends(), [user.sk])
  return result.cat(result.cats()[0])[0]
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
        assert.equal(first.stream.total, 20000n)
        assert.equal(first.stream.assetId, token && hex(token.info.assetId))
        sim.setNextTimestamp(1500n)
        sim.passTime(1n)
        const payer = sim.bls(10000n)
        const claim = settle([payer], receiver.pk, first.live!, 1500, false, 10n)
        sim.spendCoins(claim, [payer.sk, receiver.sk])
        const second = await follow(id, chain)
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
        assert.equal(paid(closed.stream), stop ? 10000n : 20000n)
        assert.equal(closed.stream.returned, stop ? 10000n : 0n)
        assert.equal(closed.stream.history.length, 2)
      },
    )

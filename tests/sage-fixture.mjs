// Emit only the public inputs for the browser's simulated Sage bridge.
import { Clvm, Simulator, Address } from 'chia-wallet-sdk-wasm'
import { issue } from './simulator.ts'
import { launch, settle } from '../src/spends.ts'
import { parseLaunch } from '../src/chain.ts'
import { hex, parseId } from '../src/model.ts'
const sim = new Simulator()
const ctx = new Clvm()
const u = sim.bls(3_000_000_000_000n)
const coin = u.coin
const coinJSON = (c) => ({
  parent_coin_info: hex(c.parentCoinInfo),
  puzzle_hash: hex(c.puzzleHash),
  amount: String(c.amount),
})
const fixture = {
  recipient: new Address(sim.bls(10n).puzzleHash, 'txch').encode(),
  input: {
    coin: coinJSON(coin),
    coinName: hex(coin.coinId()),
    puzzle: hex(ctx.standardSpend(u.pk, ctx.delegatedSpend([])).puzzle.serialize()),
    confirmedBlockIndex: 10,
    locked: false,
    lineageProof: null,
  },
}
// The simulated stream earns its first mojo ten seconds after launch.
function sample(cat, start = 1_800_000_000) {
  const sender = sim.bls(25000n)
  const token = cat ? issue(sim, sender) : undefined
  const assetId = token?.info.assetId
  const { id, spends } = launch([{ coin: token?.coin ?? sender.coin, pk: sender.pk, cat: token }], {
    network: 'testnet11',
    recipient: u.puzzleHash,
    clawback: cat ? undefined : sender.puzzleHash,
    assetId,
    start,
    end: start + 100,
    amount: 10n,
    fee: 0n,
  })
  // Snapshot the simulator CAT before its launch to exercise the New stream picker.
  if (token && !fixture.catInput) {
    const proof = token.lineageProof
    fixture.catInput = {
      coin: coinJSON(token.coin),
      coinName: hex(token.coin.coinId()),
      puzzle: hex(spends[0].puzzleReveal),
      confirmedBlockIndex: 10,
      locked: false,
      lineageProof: {
        parentName: hex(proof.parentParentCoinInfo),
        amount: String(proof.parentAmount),
        innerPuzzleHash: hex(proof.parentInnerPuzzleHash),
      },
    }
  }
  sim.spendCoins(spends, [sender.sk])
  const eve = sim.coinState(parseId(id).hash).coin
  const spend = sim.coinSpend(eve.parentCoinInfo)
  return {
    start,
    id,
    assetId: assetId && hex(assetId),
    record: { coin: coinJSON(eve), confirmed_block_index: 120, spent_block_index: 0, timestamp: start },
    spend: {
      coin: coinJSON(spend.coin),
      puzzle_reveal: hex(spend.puzzleReveal),
      solution: hex(spend.solution),
    },
  }
}
// Three confirmed states for the browser's mock Coinset endpoint. The second
// spend consumes the continuation coin, not the original stream ID.
function lifecycle(start, stop) {
  const end = start + 2000
  const sender = sim.bls(20000n)
  const { id, spends } = launch([sender], {
    network: 'testnet11',
    recipient: u.puzzleHash,
    clawback: sender.puzzleHash,
    start,
    end,
    amount: 2000n,
    fee: 0n,
  })
  sim.spendCoins(spends, [sender.sk])
  const original = sim.coinState(parseId(id).hash).coin
  const launchSpend = sim.coinSpend(original.parentCoinInfo)
  const live = parseLaunch(launchSpend, original, 'testnet11', 120)
  sim.setNextTimestamp(BigInt(start + 100))
  sim.passTime(1n)
  const payer = sim.bls(1000n)
  sim.spendCoins(settle([payer], u.pk, live, start + 100, false, 0n), [u.sk, payer.sk])
  const claim = sim.coinSpend(original.coinId())
  const child = ctx.parseChildStreamedAsset(claim).streamedAsset
  sim.setNextTimestamp(BigInt(stop ? start + 160 : end))
  sim.passTime(1n)
  const second = sim.bls(1000n)
  const signer = stop ? sender : u
  const final = settle([second], signer.pk, child, stop ? start + 760 : end, stop, 0n)
  sim.spendCoins(final, [signer.sk, second.sk])
  return {
    id,
    start,
    end,
    sender: {
      address: new Address(sender.puzzleHash, 'txch').encode(),
      public_key: hex(sender.pk.toBytes()),
    },
    ids: [original, child.coin].map((c) => '0x' + hex(c.coinId())),
    coins: [original, child.coin].map(coinJSON),
    solutions: [launchSpend, claim, sim.coinSpend(child.coin.coinId())].map((spend) => ({
      coin: coinJSON(spend.coin),
      puzzle_reveal: hex(spend.puzzleReveal),
      solution: hex(spend.solution),
    })),
  }
}
const stream = sample(false)
const cat = sample(true)
const delayed = sample(true, cat.start + 50)
const changes = lifecycle(1_800_000_000, true)
const payout = lifecycle(changes.end + 100, false)
process.stdout.write(JSON.stringify({ ...fixture, stream, cat, delayed, changes, payout }))

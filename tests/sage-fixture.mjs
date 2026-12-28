// Emit only the public inputs for the browser's simulated Sage bridge.
import { Clvm, Simulator, Address } from 'chia-wallet-sdk-wasm'
const sim = new Simulator()
const ctx = new Clvm()
const u = sim.bls(3_000_000_000_000n)
const coin = u.coin
const hex = (b) => Buffer.from(b).toString('hex')
const fixture = {
  recipient: new Address(sim.bls(10n).puzzleHash, 'txch').encode(),
  input: {
    coin: {
      parent_coin_info: hex(coin.parentCoinInfo),
      puzzle_hash: hex(coin.puzzleHash),
      amount: String(coin.amount),
    },
    coinName: hex(coin.coinId()),
    puzzle: hex(ctx.standardSpend(u.pk, ctx.delegatedSpend([])).puzzle.serialize()),
    confirmedBlockIndex: 10,
    locked: false,
    lineageProof: null,
  },
}
process.stdout.write(JSON.stringify(fixture))

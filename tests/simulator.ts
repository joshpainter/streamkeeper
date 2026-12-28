import { Action, Clvm, Spends, type Simulator, type BlsPairWithCoin } from 'chia-wallet-sdk-wasm'

export function issue(sim: Simulator, user: BlsPairWithCoin) {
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

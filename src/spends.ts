import {
  Action,
  Cat,
  Clvm,
  Coin,
  Id,
  LineageProof,
  PublicKey,
  Relation,
  Spends,
  StreamingPuzzleInfo,
  catPuzzleHash,
  standardPuzzleHash,
  type CoinSpend,
  type Program,
  type StreamedAsset,
} from 'chia-wallet-sdk-wasm'
import type { WalletSpendableAssetCoin, WalletSignCoinSpend } from 'sage-app-sdk'
import { bytes, hex, maxAmount, streamId, type Network } from './model'
import { coinFromJson } from './chain'
import { integer } from './coinset'

export interface Input {
  coin: Coin
  pk: PublicKey
  cat?: Cat
}
export interface Launch {
  network: Network
  recipient: Uint8Array
  clawback?: Uint8Array
  assetId?: Uint8Array
  start: number
  end: number
  amount: bigint
  fee: bigint
}
export function walletInput(raw: WalletSpendableAssetCoin, asset?: Uint8Array): Input {
  if (raw.locked || raw.confirmedBlockIndex <= 0) throw Error('Coin is unconfirmed or locked.')
  const ctx = new Clvm()
  const coin = coinFromJson(raw.coin)
  const puzzle = ctx.deserialize(bytes(raw.puzzle)).puzzle()
  if (
    hex(coin.coinId()) !== hex(bytes(raw.coinName, 32)) ||
    hex(puzzle.puzzleHash) !== hex(coin.puzzleHash)
  )
    throw Error('Wallet coin mismatch.')
  const info = asset ? puzzle.parseCatInfo() : undefined
  if (asset && (!info || hex(info.info.assetId) !== hex(asset) || info.info.hiddenPuzzleHash))
    throw Error('Expected a standard, non-revocable CAT.')
  const p2 = info ? info.p2Puzzle : puzzle
  const key = p2?.program.uncurry()?.args[0]?.toAtom()
  if (!p2 || !key) throw Error('Expected a standard Sage coin.')
  const pk = PublicKey.fromBytes(key)
  if (hex(standardPuzzleHash(pk)) !== hex(p2.puzzleHash)) throw Error('Unsupported wallet puzzle.')
  if (!info) return { coin, pk }
  const proof = raw.lineageProof
  if (!proof?.parentName || !proof.innerPuzzleHash || proof.amount === null)
    throw Error('Missing CAT lineage.')
  const lineage = new LineageProof(
    bytes(proof.parentName, 32),
    bytes(proof.innerPuzzleHash, 32),
    integer(proof.amount),
  )
  const parent = new Coin(
    lineage.parentParentCoinInfo,
    catPuzzleHash(info.info.assetId, lineage.parentInnerPuzzleHash),
    lineage.parentAmount,
  )
  if (hex(parent.coinId()) !== hex(coin.parentCoinInfo)) throw Error('Invalid CAT lineage.')
  return { coin, pk, cat: new Cat(coin, lineage, info.info) }
}

function validate(inputs: Input[], fee: bigint) {
  if (fee < 0n || fee > maxAmount || !inputs.length || inputs.length > 100)
    throw Error('Invalid fee or number of inputs.')
  if (new Set(inputs.map((i) => hex(i.coin.coinId()))).size !== inputs.length)
    throw Error('Duplicate funding coin.')
}
export function launch(inputs: Input[], plan: Launch) {
  validate(inputs, plan.fee)
  if (plan.start < 0 || plan.end <= plan.start || plan.amount < 1n || plan.amount > maxAmount)
    throw Error('Invalid stream schedule or amount.')
  const ctx = new Clvm()
  const keys = new Map(inputs.map((i) => [hex(standardPuzzleHash(i.pk)), i.pk]))
  const stream = new StreamingPuzzleInfo(
    plan.recipient,
    plan.clawback,
    BigInt(plan.end),
    BigInt(plan.start),
  )
  const spends = new Spends(ctx, standardPuzzleHash(inputs[0].pk))
  for (const i of inputs) {
    if (i.cat) spends.addCat(i.cat)
    else spends.addXch(i.coin)
  }
  const target = stream.innerPuzzleHash()
  const asset = plan.assetId ? Id.existing(plan.assetId) : Id.xch()
  const actions = [Action.send(asset, target, plan.amount, ctx.alloc(stream.getLaunchHints()))]
  if (plan.fee) actions.push(Action.fee(plan.fee))
  const finish = spends.prepare(spends.apply(actions), Relation.CoinAnnouncementRing)
  for (const pending of finish.pendingSpends()) {
    const pk = keys.get(hex(pending.p2PuzzleHash()))
    if (!pk) throw Error('Unknown funding puzzle.')
    finish.insert(
      pending.coin().coinId(),
      ctx.standardSpend(pk, ctx.delegatedSpend(pending.conditions())),
    )
  }
  const outputs = finish.spend()
  const ph = plan.assetId ? catPuzzleHash(plan.assetId, target) : target
  const coins = plan.assetId ? outputs.cat(asset).map((c) => c.coin) : outputs.xch()
  const eve = coins.find((c) => hex(c.puzzleHash) === hex(ph) && c.amount === plan.amount)
  if (!eve || outputs.fee() !== plan.fee) throw Error('Unexpected stream output or network fee.')
  return { spends: ctx.coinSpends(), id: streamId(plan.network, eve.coinId()) }
}

interface Settlement {
  authority: PublicKey
  live: StreamedAsset
  time: number
}

export function settle(
  inputs: Input[],
  authority: PublicKey,
  live: StreamedAsset,
  time: number,
  stop: boolean,
  fee: bigint,
) {
  return settleMany(inputs, [{ authority, live, time }], fee, stop)
}

// For each recipient create one ephemeral authorization coin and send one
// CHIP-0041 message per stream. Two coins with the same parent, puzzle and
// amount would be duplicate outputs, even for different stream assets.
export function settleMany(inputs: Input[], items: Settlement[], fee: bigint, stop = false) {
  validate(inputs, fee)
  if (!items.length || (stop && items.length !== 1)) throw Error('Invalid stream selection.')
  const total = inputs.reduce((s, i) => s + i.coin.amount, 0n)
  if (inputs.some((i) => i.cat) || total < fee || total - fee > maxAmount)
    throw Error('Invalid XCH funding.')
  const ctx = new Clvm()
  const seen = new Set(inputs.map((i) => hex(i.coin.coinId())))
  const groups = new Map<string, { coin: Coin; key: PublicKey; messages: Program[] }>()
  for (const { authority, live, time } of items) {
    const id = hex(live.coin.coinId())
    if (seen.has(id)) throw Error('Duplicate stream coin. Refresh before claiming.')
    seen.add(id)
    const ph = stop ? live.info.clawbackPh : live.info.recipient
    if (!ph || hex(standardPuzzleHash(authority)) !== hex(ph))
      throw Error('This wallet cannot authorize that action.')
    const at = BigInt(time)
    if (at > live.info.endTime || at < live.info.lastPaymentTime)
      throw Error('Payment time outside this stream.')
    const payout = live.info.amountToBePaid(live.coin.amount, at)
    if (!stop && !payout) throw Error('Nothing available yet.')
    if (stop && payout >= live.coin.amount) throw Error('No future payments left to stop.')
    const address = hex(ph)
    let group = groups.get(address)
    if (!group) {
      group = { coin: new Coin(inputs[0].coin.coinId(), ph, 0n), key: authority, messages: [] }
      groups.set(address, group)
    }
    group.messages.push(ctx.sendMessage(23, ctx.int(at).toAtom()!, [ctx.atom(live.coin.coinId())]))
  }

  // The first funding spend requires every authorization. Chain any extra
  // funding coins together so the fee and all claims settle atomically.
  inputs.forEach((i, n) => {
    const conditions = []
    if (inputs.length > 1)
      conditions.push(ctx.assertConcurrentSpend(inputs[(n + 1) % inputs.length].coin.coinId()))
    if (n === 0) {
      for (const { coin } of groups.values()) {
        conditions.push(ctx.createCoin(coin.puzzleHash, 0n), ctx.assertConcurrentSpend(coin.coinId()))
      }
      if (fee) conditions.push(ctx.reserveFee(fee))
      if (total > fee) conditions.push(ctx.createCoin(i.coin.puzzleHash, total - fee))
    }
    ctx.spendStandardCoin(i.coin, i.pk, ctx.delegatedSpend(conditions))
  })
  for (const { coin, key, messages } of groups.values())
    ctx.spendStandardCoin(coin, key, ctx.delegatedSpend([ctx.assertEphemeral(), ...messages]))
  for (const { live, time } of items) ctx.spendStreamedAsset(live, BigInt(time), stop)
  return ctx.coinSpends()
}
export function toWallet(s: CoinSpend): WalletSignCoinSpend {
  return {
    coin: {
      parent_coin_info: hex(s.coin.parentCoinInfo),
      puzzle_hash: hex(s.coin.puzzleHash),
      amount: String(s.coin.amount),
    },
    puzzle_reveal: hex(s.puzzleReveal),
    solution: hex(s.solution),
  }
}

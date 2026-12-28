import { PublicKey, standardPuzzleHash, type CoinSpend } from 'chia-wallet-sdk-wasm'
import {
  accrued,
  addressHash,
  bytes,
  claimTime,
  hasRecipient,
  hex,
  now,
  parseId,
  short,
  type Stream,
} from './model'
import { changedStreams, follow } from './chain'
import { StreamChanged, type Claim } from './claims'
import { transactionBlock } from './coinset'
import { checkBundleCost, withFee, type FeeChoice, type FeeSource } from './fees'
import { launch, settle, settleMany, toWallet, walletInput, type Input, type Launch } from './spends'
import { addressFor, request, requireSession, type Session } from './sage'

async function funding(s: Session, target: bigint, assetId?: Uint8Array) {
  if (target === 0n) return []
  const client = await request(s, ['wallet.get_asset_coins'])
  const candidates: Input[] = []
  let total = 0n
  for (let offset = 0; offset < 5000; offset += 100) {
    const coins = await client.wallet.getAssetCoins({
      ...(assetId ? ({ type: 'cat', assetId: hex(assetId) } as const) : {}),
      includedLocked: false,
      limit: 100,
      offset,
    })
    for (const raw of coins) {
      try {
        const i = walletInput(raw, assetId)
        candidates.push(i)
        total += i.coin.amount
      } catch {
        /* Nonstandard and unconfirmed coins are ineligible. */
      }
    }
    if (total >= target || coins.length < 100) break
  }
  if (total < target)
    throw Error(
      'Not enough confirmed, unlocked ' +
        (assetId ? 'standard CAT' : 'base currency') +
        ' coins. Check your balance and fee.',
    )
  candidates.sort((a, b) => (a.coin.amount > b.coin.amount ? -1 : a.coin.amount < b.coin.amount ? 1 : 0))
  let left = target
  const inputs: Input[] = []
  for (const c of candidates) {
    inputs.push(c)
    left -= c.coin.amount
    if (left <= 0n) break
  }
  if (inputs.length > 100) throw Error('Too many inputs. Consolidate coins in Sage and try again.')
  return inputs
}

// Resolve each address once, even across multiple assets or fee rebuilds.
async function authorityKeys(s: Session, inputs: Input[], targets: Uint8Array[]) {
  const keys = new Map(inputs.map(({ pk }) => [hex(standardPuzzleHash(pk)), pk]))
  const missing = new Map(
    targets.filter((ph) => !keys.has(hex(ph))).map((ph) => [addressFor(s, ph), hex(ph)]),
  )
  if (missing.size) {
    const client = await request(s, ['wallet.get_derivations'])
    for (const hardened of [false, true]) {
      if (!missing.size) break
      for (let offset = 0; offset < 50000; offset += 250) {
        const { derivations, total } = await client.wallet.getDerivations({
          hardened,
          offset,
          limit: 250,
        })
        for (const record of derivations) {
          const target = missing.get(record.address)
          if (!target) continue
          const key = PublicKey.fromBytes(bytes(record.public_key, 48))
          if (hex(standardPuzzleHash(key)) !== target) throw Error('Signing address mismatch.')
          keys.set(target, key)
          missing.delete(record.address)
        }
        if (!missing.size || offset + derivations.length >= total || !derivations.length) break
      }
    }
  }
  if (missing.size) throw Error('This wallet does not control a required address.')
  return targets.map((ph) => keys.get(hex(ph))!)
}

// Keep the same coins during fee estimation unless the new amount requires more.
function baseFunding(s: Session) {
  let inputs: Input[] = []
  return async (target: bigint) => {
    if (inputs.reduce((sum, i) => sum + i.coin.amount, 0n) < target) inputs = await funding(s, target)
    return inputs
  }
}

interface Transaction {
  spends: CoinSpend[]
  expires: number
  fee: bigint
  feeSource?: FeeSource
}
interface Single extends Transaction {
  id: string
  clawback?: string
  kind: 'create' | 'claim' | 'stop'
  time: number
  payout: bigint
  returned: bigint
}
interface Combined extends Transaction {
  kind: 'claimAll'
  claims: Claim[]
}
export type Prepared = Single | Combined

export async function prepareLaunch(
  s: Session,
  plan: Omit<Launch, 'clawback' | 'fee'> & { fee: FeeChoice },
  cancelable: boolean,
): Promise<Single> {
  if (plan.network !== s.network) throw Error('Wrong wallet network.')
  const cats = plan.assetId ? await funding(s, plan.amount, plan.assetId) : []
  const base = baseFunding(s)
  const built = await withFee(s.network, plan.fee, async (fee) => {
    const inputs = [...cats, ...(await base(plan.assetId ? fee : plan.amount + fee))]
    const clawback = cancelable ? standardPuzzleHash(inputs[0].pk) : undefined
    if (clawback && hex(clawback) === hex(plan.recipient))
      throw Error(
        'Choose a different recipient or turn off clawback. The two authorization addresses must differ.',
      )
    return {
      ...launch(inputs, { ...plan, fee, clawback }),
      clawback: clawback && addressFor(s, clawback),
    }
  })
  return {
    ...built,
    expires: Math.min(now() + 600, plan.end),
    kind: 'create',
    time: plan.start,
    payout: plan.amount,
    returned: 0n,
  }
}

async function verifyStream(s: Session, id: string, shown: Stream) {
  if (parseId(id).network !== s.network) throw Error('Wrong network.')
  const { stream, live } = await follow(id)
  if (
    !live ||
    stream.liveCoinId !== shown.liveCoinId ||
    stream.last !== shown.last ||
    stream.end !== shown.end ||
    stream.remaining !== shown.remaining ||
    stream.recipient !== shown.recipient ||
    stream.clawback !== shown.clawback ||
    stream.assetId !== shown.assetId
  )
    throw new StreamChanged()
  return { stream, live }
}

export async function preparePayment(
  s: Session,
  id: string,
  shown: Stream,
  stop: boolean,
  fee: FeeChoice,
): Promise<Single> {
  const { stream, live } = await verifyStream(s, id, shown)
  // A claim needs a time already reached by the network, whereas a clawback
  // has an upper time bound that must still be in the future when confirmed.
  const block = stop ? undefined : await transactionBlock(s.network)
  const time = block ? claimTime(stream, block.timestamp, now()) : Math.max(now() + 600, stream.last)
  if (stop && time >= stream.end) throw Error('Too close to the end to stop this stream.')
  if (!stop && accrued(stream, time) === 0n)
    throw Error(
      'No payment has accrued at the latest transaction block. Wait for another block and refresh.',
    )
  const base = baseFunding(s)
  const authority = addressHash(stop ? (stream.clawback ?? '') : stream.recipient, s.network)
  let key: PublicKey | undefined
  const built = await withFee(
    s.network,
    fee,
    async (amount) => {
      const inputs = await base(amount || 1n)
      key ??= (await authorityKeys(s, inputs, [authority]))[0]
      return { spends: settle(inputs, key, live, time, stop, amount) }
    },
    block?.height,
  )
  const payout = live.info.amountToBePaid(stream.remaining, BigInt(time))
  return {
    id,
    ...built,
    expires: now() + 480,
    kind: stop ? 'stop' : 'claim',
    time,
    payout,
    returned: stop ? stream.remaining - payout : 0n,
  }
}

export async function prepareClaims(s: Session, selection: Claim[], fee: FeeChoice): Promise<Combined> {
  if (!selection.length) throw Error('No payments available to claim.')
  if (new Set(selection.map((c) => c.id)).size !== selection.length) throw Error('Duplicate stream.')
  // Rebuild each verified stream without overwhelming Coinset. A failure
  // invalidates the entire selection, never silently drops one payment.
  const verified: Awaited<ReturnType<typeof verifyStream>>[] = []
  for (let i = 0; i < selection.length; i += 3) {
    verified.push(
      ...(await Promise.all(
        selection.slice(i, i + 3).map(({ id, data }) => {
          if (!hasRecipient(data.role)) throw Error('This stream is not incoming.')
          return verifyStream(s, id, data)
        }),
      )),
    )
  }
  const block = await transactionBlock(s.network)
  const clock = now()
  const claims = verified.map(({ stream, live }, i) => {
    const time = claimTime(stream, block.timestamp, clock)
    const payout = accrued(stream, time)
    if (payout <= 0n || payout !== live.info.amountToBePaid(stream.remaining, BigInt(time)))
      throw Error('No payment has accrued for one of the selected streams. Refresh before claiming.')
    return { ...selection[i], time, payout }
  })
  const base = baseFunding(s)
  let keys: PublicKey[] | undefined
  const built = await withFee(
    s.network,
    fee,
    async (amount) => {
      const inputs = await base(amount || 1n)
      keys ??= await authorityKeys(
        s,
        inputs,
        verified.map(({ live }) => live.info.recipient),
      )
      const items = verified.map(({ live }, i) => ({ live, time: claims[i].time, authority: keys![i] }))
      return { spends: settleMany(inputs, items, amount) }
    },
    block.height,
  )
  if (fee !== 'suggested') checkBundleCost(built.spends, s.network, block.height)
  return { ...built, kind: 'claimAll', claims, expires: now() + 480 }
}

export async function submit(s: Session, built: Prepared, beforeBroadcast: () => void) {
  const ids = built.kind === 'claimAll' ? built.claims.map((c) => c.id) : [built.id]
  if (!ids.length || ids.some((id) => parseId(id).network !== s.network)) throw Error('Wrong network.')
  function checkTime() {
    if (now() >= built.expires) throw Error('Review expired. Rebuild the transaction.')
  }
  checkTime()
  const client = await request(s, ['wallet.sign_coin_spends', 'wallet.send_transaction'])
  if (built.kind === 'claimAll') {
    // A claim from another wallet can invalidate the review while it is open.
    for (let i = 0; i < built.claims.length; i += 50) {
      const changed = await changedStreams(
        s.network,
        built.claims.slice(i, i + 50),
        AbortSignal.timeout(18000),
      )
      if (changed.length) throw new StreamChanged()
    }
    await requireSession(s)
  }
  checkTime()
  const coinSpends = built.spends.map(toWallet)
  const signature = await client.wallet.signCoinSpends({ coinSpends, partialSign: false })
  if (!signature) throw Error('Sage did not sign the transaction.')
  await requireSession(s)
  checkTime()
  beforeBroadcast()
  const { status, error } = await client.wallet.sendTransaction({
    spendBundle: { coin_spends: coinSpends, aggregated_signature: signature },
  })
  if (error || ![1, 2].includes(status))
    throw Error(
      error ||
        (built.kind === 'claimAll'
          ? 'Submission unconfirmed. Check Sage before trying again.'
          : 'Submission unconfirmed for ' + short(built.id) + '. Check Sage before trying again.'),
    )
  return status
}

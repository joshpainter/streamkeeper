import { PublicKey, standardPuzzleHash, type CoinSpend } from 'chia-wallet-sdk-wasm'
import { accrued, addressHash, bytes, claimTime, hex, now, parseId, short, type Stream } from './model'
import { follow } from './chain'
import { transactionBlock } from './coinset'
import { withFee, type FeeChoice, type FeeSource } from './fees'
import { launch, settle, toWallet, walletInput, type Input, type Launch } from './spends'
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

async function authorityKey(s: Session, inputs: Input[], target: Uint8Array) {
  const match = (pk: PublicKey) => hex(standardPuzzleHash(pk)) === hex(target)
  const present = inputs.find((i) => match(i.pk))
  if (present) return present.pk
  const client = await request(s, ['wallet.get_derivations'])
  for (const hardened of [false, true]) {
    for (let offset = 0; offset < 50000; offset += 250) {
      const { derivations, total } = await client.wallet.getDerivations({ hardened, offset, limit: 250 })
      const record = derivations.find((d) => d.address === addressFor(s, target))
      if (record) {
        const key = PublicKey.fromBytes(bytes(record.public_key, 48))
        if (match(key)) return key
        throw Error('Signing address mismatch.')
      }
      if (offset + derivations.length >= total || !derivations.length) break
    }
  }
  throw Error('This wallet does not control the required address.')
}

// Keep the same coins during fee estimation unless the new amount requires more.
function baseFunding(s: Session) {
  let inputs: Input[] = []
  return async (target: bigint) => {
    if (inputs.reduce((sum, i) => sum + i.coin.amount, 0n) < target) inputs = await funding(s, target)
    return inputs
  }
}

export interface Prepared {
  id: string
  spends: CoinSpend[]
  expires: number
  clawback?: string
  kind: 'create' | 'claim' | 'stop'
  time: number
  payout: bigint
  returned: bigint
  fee: bigint
  feeSource?: FeeSource
}

export async function prepareLaunch(
  s: Session,
  plan: Omit<Launch, 'clawback' | 'fee'> & { fee: FeeChoice },
  cancelable: boolean,
): Promise<Prepared> {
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

export async function preparePayment(
  s: Session,
  id: string,
  shown: Stream,
  stop: boolean,
  fee: FeeChoice,
): Promise<Prepared> {
  if (parseId(id).network !== s.network) throw Error('Wrong network.')
  const { stream, live } = await follow(id)
  if (
    !live ||
    stream.last !== shown.last ||
    stream.end !== shown.end ||
    stream.remaining !== shown.remaining ||
    stream.recipient !== shown.recipient ||
    stream.clawback !== shown.clawback ||
    stream.assetId !== shown.assetId
  )
    throw Error('Stream changed. Refresh before continuing.')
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
      key ??= await authorityKey(s, inputs, authority)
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

export async function submit(s: Session, built: Prepared, beforeBroadcast: () => void) {
  if (parseId(built.id).network !== s.network) throw Error('Wrong network.')
  function checkTime() {
    if (now() >= built.expires) throw Error('Review expired. Rebuild the transaction.')
  }
  checkTime()
  const client = await request(s, ['wallet.sign_coin_spends', 'wallet.send_transaction'])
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
      error || 'Submission unconfirmed for ' + short(built.id) + '. Check Sage before trying again.',
    )
  return status
}

import { ConsensusConstants, minimumFee, spendBundleCost, type CoinSpend } from 'chia-wallet-sdk-wasm'
import { blockHeight, coinsetPost, integer } from './coinset'
import { maxAmount, type Network } from './model'

export type FeeChoice = bigint | 'suggested'
export type FeeSource = 'standard' | 'minimum'

interface Estimate {
  full_node_synced?: boolean
  estimates: unknown[]
  target_times: number[]
  last_tx_block_height?: number
}

// Match Sage's Standard tier. Coinset only sees the fixed public request,
// never the spend bundle, its real cost, or wallet identifiers.
const targets = [60, 300, 3600]
const sampleCost = 50_000_000
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d
export function standardRate(data: Estimate) {
  if (
    data.full_node_synced === false ||
    !Array.isArray(data.estimates) ||
    data.estimates.length !== targets.length ||
    !Array.isArray(data.target_times) ||
    data.target_times.length !== targets.length ||
    targets.some((t, i) => t !== data.target_times[i])
  )
    throw Error('Invalid Coinset fee estimate.')
  const [, standard, economy] = data.estimates.map(integer)
  // Sage rounds up to hundredths of a mojo per cost unit. A faster tier
  // cannot be cheaper than a slower tier or the SDK minimum.
  const rate = ceil(standard > economy ? standard : economy, BigInt(sampleCost / 100))
  const minimum = minimumFee(100n)
  return rate > minimum ? rate : minimum
}

async function estimate(network: Network) {
  try {
    const data = await coinsetPost<Estimate>(
      network,
      'get_fee_estimate',
      { cost: sampleCost, target_times: targets },
      undefined,
      5000,
    )
    return {
      rate: standardRate(data),
      source: 'standard' as const,
      height: blockHeight(data.last_tx_block_height) ? data.last_tx_block_height : undefined,
    }
  } catch {
    return { rate: minimumFee(100n), source: 'minimum' as const, height: undefined }
  }
}

// Match the reference node's default per-transaction mempool cost limit.
export function checkBundleCost(spends: CoinSpend[], network: Network, height?: number) {
  const constants = network === 'mainnet' ? ConsensusConstants.mainnet() : ConsensusConstants.testnet11()
  const cost = spendBundleCost(spends, constants, height)
  if (cost > constants.maxBlockCostClvm() / 2n)
    throw Error('This transaction is too large. Claim individual streams and try again.')
  return cost
}

// Adding a fee can change inputs, change outputs, and the cost itself.
// Rebuild until the exact bundle shown for approval covers its own cost.
export async function withFee<T extends { spends: CoinSpend[] }>(
  network: Network,
  choice: FeeChoice,
  build: (fee: bigint) => Promise<T>,
  height?: number,
): Promise<T & { fee: bigint; feeSource?: FeeSource }> {
  if (choice !== 'suggested') return { ...(await build(choice)), fee: choice }
  const quote = await estimate(network)
  let fee = 0n
  for (let attempt = 0; attempt < 8; attempt++) {
    const tx = await build(fee)
    const cost = checkBundleCost(tx.spends, network, height ?? quote.height)
    const needed = ceil(cost * quote.rate, 100n)
    if (needed <= fee) return { ...tx, fee, feeSource: quote.source }
    if (needed > maxAmount) break
    fee = needed
  }
  throw Error('Could not calculate a suggested fee. Enter a fee manually.')
}

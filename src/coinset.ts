import { parse, parseNumberAndBigInt } from 'lossless-json'
import { maxAmount, type Network } from './model'

const hosts = {
  mainnet: 'https://api.coinset.org',
  testnet11: 'https://testnet11.api.coinset.org',
}

export function integer(n: unknown) {
  if (!['string', 'number', 'bigint'].includes(typeof n)) throw Error('Invalid chain amount.')
  if (typeof n === 'number' && !Number.isSafeInteger(n)) throw Error('Unsafe amount.')
  if (!/^[0-9]{1,20}$/.test(String(n)) || BigInt(String(n)) > maxAmount)
    throw Error('Invalid chain amount.')
  return BigInt(String(n))
}

// Heights and timestamps fit JS numbers. Larger coin amounts must keep
// their full integer precision before conversion to mojos.
function rpcNumber(raw: string) {
  const value = parseNumberAndBigInt(raw)
  return typeof value === 'bigint' && Number.isSafeInteger(Number(value)) ? Number(value) : value
}

export async function coinsetPost<T>(
  network: Network,
  path: string,
  params: object,
  signal?: AbortSignal,
  timeoutMs = 18000,
): Promise<T> {
  const timeout = new AbortController()
  const stop = () => timeout.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, timeoutMs)
  try {
    const res = await fetch(hosts[network] + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: timeout.signal,
    })
    if (!res.ok) throw Error('Coinset returned HTTP ' + res.status + '. Try refreshing later.')
    const body = await res.text()
    if (body.length > 2_000_000) throw Error('Coinset response is too large.')
    const data = parse(body, null, rpcNumber) as T & { success: boolean }
    if (data?.success !== true) throw Error('Coinset could not return the chain record.')
    return data
  } catch (e) {
    if (e instanceof TypeError || timeout.signal.aborted)
      throw Error('Could not reach Coinset. Check your connection and refresh.')
    throw e
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

interface Peak {
  height: number
  timestamp: number | null
  prev_transaction_block_height: number
}
interface StateResponse {
  blockchain_state?: {
    sync?: { synced: boolean; sync_mode: boolean }
    peak?: Peak
  }
}

export function blockHeight(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffffffff
}

// Chia checks ASSERT_SECONDS_ABSOLUTE against the most recent transaction
// block. An ordinary peak has no timestamp, so follow its transaction pointer.
export async function transactionBlock(network: Network, signal?: AbortSignal) {
  const { blockchain_state: state } = await coinsetPost<StateResponse>(
    network,
    'get_blockchain_state',
    {},
    signal,
  )
  if (state?.sync?.synced !== true || state.sync.sync_mode) {
    throw Error('Coinset is not synced. Refresh before claiming.')
  }
  const peak = state.peak
  const invalid = 'Could not verify the latest transaction block. Refresh before claiming.'
  if (!peak || !blockHeight(peak.height)) throw Error(invalid)
  let block = peak
  if (peak.timestamp === null) {
    const height = peak.prev_transaction_block_height
    if (!blockHeight(height) || height >= peak.height) throw Error(invalid)
    const { block_record } = await coinsetPost<{ block_record?: Peak }>(
      network,
      'get_block_record_by_height',
      { height },
      signal,
    )
    if (block_record?.height !== height) throw Error(invalid)
    block = block_record
  }
  const timestamp = block.timestamp
  if (
    timestamp === null ||
    !Number.isSafeInteger(timestamp) ||
    timestamp <= 0 ||
    timestamp > 8640000000000
  )
    throw Error(invalid)
  return { height: block.height, timestamp }
}

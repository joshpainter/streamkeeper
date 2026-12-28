import { parse, parseNumberAndBigInt } from 'lossless-json'
import {
  Clvm,
  Coin,
  CoinSpend,
  ConsensusConstants,
  LineageProof,
  StreamedAsset,
  StreamingPuzzleInfo,
  catPuzzleHash,
  type Program,
} from 'chia-wallet-sdk-wasm'
import {
  addressPrefix,
  bytes,
  encode,
  hex,
  maxAmount,
  now,
  parseId,
  type Network,
  type Stream,
} from './model'

export interface RecordState {
  coin: Coin
  created: number
  spent: number
  timestamp: number
}
export interface Chain {
  record(id: Uint8Array): Promise<RecordState>
  spend(id: Uint8Array, height: number): Promise<CoinSpend>
}
export const hosts = {
  mainnet: 'https://api.coinset.org',
  testnet11: 'https://testnet11.api.coinset.org',
}

export function integer(n: unknown) {
  if (typeof n === 'number' && !Number.isSafeInteger(n)) throw Error('Unsafe amount.')
  if (!/^[0-9]{1,20}$/.test(String(n)) || BigInt(String(n)) > maxAmount)
    throw Error('Invalid chain amount.')
  return BigInt(String(n))
}
function number(n: unknown) {
  const value = Number(integer(n))
  if (!Number.isSafeInteger(value) || value > 8640000000000) throw Error('Invalid height or time.')
  return value
}
export function coinFromJson(c: { parent_coin_info: string; puzzle_hash: string; amount: unknown }) {
  return new Coin(bytes(c.parent_coin_info, 32), bytes(c.puzzle_hash, 32), integer(c.amount))
}

interface RPCResponse {
  success: boolean
  coin_solution?: { coin: Parameters<typeof coinFromJson>[0]; puzzle_reveal: string; solution: string }
  coin_records?: {
    coin: Parameters<typeof coinFromJson>[0]
    confirmed_block_index: unknown
    spent_block_index: unknown
    timestamp: unknown
  }[]
}
export function coinset(network: Network, signal?: AbortSignal): Chain {
  async function post(path: string, params: object) {
    const timeout = new AbortController()
    const stop = () => timeout.abort()
    signal?.throwIfAborted()
    signal?.addEventListener('abort', stop, { once: true })
    const timer = setTimeout(stop, 18000)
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
      const data = parse(body, null, parseNumberAndBigInt) as RPCResponse
      if (!data?.success) throw Error('Coinset could not return the chain record.')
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
  return {
    async record(id) {
      const r = (
        await post('get_coin_records_by_names', { names: ['0x' + hex(id)], include_spent_coins: true })
      ).coin_records?.[0]
      if (!r) throw Error('No confirmed coin yet. Check the ID or refresh after confirmation.')
      const coin = coinFromJson(r.coin)
      if (hex(coin.coinId()) !== hex(id)) throw Error('Coin record does not match the requested ID.')
      return {
        coin,
        created: number(r.confirmed_block_index),
        spent: number(r.spent_block_index),
        timestamp: number(r.timestamp),
      }
    },
    async spend(id, height) {
      const s = (await post('get_puzzle_and_solution', { coin_id: '0x' + hex(id), height }))
        .coin_solution
      if (!s) throw Error('Missing spend at block ' + height + '.')
      return new CoinSpend(coinFromJson(s.coin), bytes(s.puzzle_reveal), bytes(s.solution))
    },
  }
}

// Limit program cost before inspecting outputs. Coinset supplies records, never transaction outputs to sign.
function inspect(spend: CoinSpend, expected: Uint8Array, network: Network, height: number) {
  const ctx = new Clvm()
  if (hex(spend.coin.coinId()) !== hex(expected)) throw Error('Unexpected parent coin.')
  const puzzle = ctx.deserialize(spend.puzzleReveal)
  if (hex(puzzle.treeHash()) !== hex(spend.coin.puzzleHash))
    throw Error('Puzzle does not match the coin.')
  const constants = network === 'mainnet' ? ConsensusConstants.mainnet() : ConsensusConstants.testnet11()
  const output = puzzle
    .run(ctx.deserialize(spend.solution), 100_000_000n, false, constants, height)
    .value.toList()
  if (!output) throw Error('Invalid spend conditions.')
  return { ctx, puzzle: puzzle.puzzle(), outputs: output.flatMap((c) => c.parseCreateCoin() ?? []) }
}
function memoAtoms(memos?: Program) {
  const list = memos?.toList()
  if (!list || (list.length !== 4 && list.length !== 5)) return
  const atoms = list.map((m) => m.toAtom())
  if (atoms.every((a) => a !== undefined)) return atoms
}
// Match the requested ID even when a single spend opens multiple streams.
export function parseLaunch(spend: CoinSpend, coin: Coin, network: Network, height: number) {
  const { puzzle, outputs } = inspect(spend, coin.parentCoinInfo, network, height)
  const cat = puzzle.parseCatInfo()?.info
  const out = outputs.find((o) => o.amount === coin.amount && hex(o.puzzleHash) === hex(coin.puzzleHash))
  const memos = memoAtoms(out?.memos)
  const info = memos && StreamingPuzzleInfo.fromMemos(memos)
  if (!info || info.lastPaymentTime >= info.endTime || !coin.amount)
    throw Error('This coin has no valid CHIP-0041 launch memos.')
  const inner = info.innerPuzzleHash()
  const ph = cat ? catPuzzleHash(cat.assetId, inner) : inner
  if (hex(ph) !== hex(coin.puzzleHash)) throw Error('Launch memos do not match the stream puzzle.')
  if (!cat) return StreamedAsset.xch(coin, info)
  const proof = new LineageProof(spend.coin.parentCoinInfo, cat.innerPuzzleHash(), spend.coin.amount)
  return StreamedAsset.cat(coin, cat.assetId, proof, info)
}

export async function follow(
  id: string,
  chain?: Chain,
): Promise<{ stream: Stream; live?: StreamedAsset }> {
  const { network, hash } = parseId(id)
  const source = chain ?? coinset(network)
  let state = await source.record(hash)
  if (hex(state.coin.coinId()) !== hex(hash)) throw Error('Stream ID mismatch.')
  const launch = await source.spend(state.coin.parentCoinInfo, state.created)
  let live = parseLaunch(launch, state.coin, network, state.created)
  const initial = live.info
  const encodePH = (hash: Uint8Array) => encode(addressPrefix(network), hash)
  const stream: Stream = {
    total: state.coin.amount,
    remaining: state.coin.amount,
    returned: 0n,
    start: number(initial.lastPaymentTime),
    end: number(initial.endTime),
    last: number(initial.lastPaymentTime),
    recipient: encodePH(initial.recipient),
    clawback: initial.clawbackPh && encodePH(initial.clawbackPh),
    assetId: live.assetId && hex(live.assetId),
    history: [],
    role: 'watching',
    checked: now(),
  }
  while (state.spent) {
    if (stream.history.length >= 512)
      throw Error('More than 512 claims. History is too long to load in one pass.')
    const current = state.coin.coinId()
    const spend = await source.spend(current, state.spent)
    const { ctx, outputs } = inspect(spend, current, network, state.spent)
    const result = ctx.parseChildStreamedAsset(spend)
    const next = result.streamedAsset
    const stopped = result.lastSpendWasClawback
    const amount = stopped
      ? result.lastPaymentAmountIfClawback
      : state.coin.amount - (next?.coin.amount ?? 0n)
    const recipientPH = live.assetId ? catPuzzleHash(live.assetId, initial.recipient) : initial.recipient
    if (
      amount < 0n ||
      amount > state.coin.amount ||
      (amount > 0n &&
        !outputs.some((o) => o.amount === amount && hex(o.puzzleHash) === hex(recipientPH)))
    )
      throw Error('Payment output mismatch.')
    if (
      next &&
      !outputs.some(
        (o) => o.amount === next.coin.amount && hex(o.puzzleHash) === hex(next.coin.puzzleHash),
      )
    )
      throw Error('Stream continuation does not match its output.')
    // Payment time is part of the stream solution, not the wall clock or block's creation time.
    const solution = ctx.deserialize(spend.solution)
    const paymentTime = (live.assetId ? solution.first() : solution).rest().first().toInt()
    if (paymentTime === undefined) throw Error('Missing payment time.')
    stream.last = number(paymentTime)
    stream.history.push({
      time: stream.last,
      amount,
      kind: stopped ? 'clawback' : 'claim',
      coin: hex(current),
    })
    stream.remaining = next?.coin.amount ?? 0n
    if (!next) {
      if (stopped) stream.returned = state.coin.amount - amount
      stream.checked = now()
      return { stream }
    }
    const child = await source.record(next.coin.coinId())
    if (child.created !== state.spent || hex(next.coin.coinId()) !== hex(child.coin.coinId()))
      throw Error('Inconsistent stream history. Refresh to try again.')
    state = child
    live = next
  }
  stream.checked = now()
  return { stream, live }
}

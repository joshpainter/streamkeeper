import { coinsetPost, integer } from './coinset'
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
  now,
  parseId,
  type Network,
  type Row,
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
function number(n: unknown) {
  const value = Number(integer(n))
  if (!Number.isSafeInteger(value) || value > 8640000000000) throw Error('Invalid height or time.')
  return value
}
export function coinFromJson(c: { parent_coin_info: string; puzzle_hash: string; amount: unknown }) {
  return new Coin(bytes(c.parent_coin_info, 32), bytes(c.puzzle_hash, 32), integer(c.amount))
}

interface RPCResponse {
  coin_solution?: { coin: Parameters<typeof coinFromJson>[0]; puzzle_reveal: string; solution: string }
  coin_records?: {
    coin: Parameters<typeof coinFromJson>[0]
    confirmed_block_index: unknown
    spent_block_index: unknown
    timestamp: unknown
  }[]
}
async function records(network: Network, ids: string[], signal?: AbortSignal) {
  const { coin_records } = await coinsetPost<RPCResponse>(
    network,
    'get_coin_records_by_names',
    {
      names: ids.map((id) => '0x' + id),
      include_spent_coins: true,
    },
    signal,
  )
  if (!Array.isArray(coin_records)) throw Error('Missing coin records from Coinset.')
  return coin_records
}

// Check only the current coin. A spend is a signal to re-verify the complete
// stream, never enough on its own to change a balance or mark a stream closed.
export async function changedStreams(network: Network, rows: Row[], signal: AbortSignal) {
  const targets = new Map<string, Row>()
  for (const row of rows) {
    if (row.loading) continue
    const id = row.data ? row.data.liveCoinId : hex(parseId(row.id).hash)
    if (id) targets.set(id, row)
  }
  if (!targets.size) return []
  const found = await records(network, [...targets.keys()], signal)
  const changed = new Set<string>()
  for (const record of found) {
    const id = hex(coinFromJson(record.coin).coinId())
    const row = targets.get(id)
    if (!row) continue
    if (!row.data || row.error || number(record.spent_block_index) > 0) changed.add(row.id)
    targets.delete(id)
  }
  // Recheck previously confirmed coins that disappeared, e.g. after a reorg.
  for (const row of targets.values()) if (row.data) changed.add(row.id)
  return [...changed]
}

export function coinset(network: Network, signal?: AbortSignal): Chain {
  const post = (path: string, params: object) => coinsetPost<RPCResponse>(network, path, params, signal)
  return {
    async record(id) {
      const [r] = await records(network, [hex(id)], signal)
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
  stream.liveCoinId = hex(state.coin.coinId())
  return { stream, live }
}

import type { Asset, SageClient } from 'sage-app-sdk'
import mainnet from './tokens.mainnet.json' with { type: 'json' }
import { currency, scale, short, units, type Network, type Row, type Stream } from './model'

const directory: Record<string, string[]> = mainnet
export function assetKey(input: string) {
  const id = input.trim().toLowerCase().replace(/^0x/, '')
  return /^[a-f0-9]{64}$/.test(id) ? id : ''
}

export interface TokenInfo {
  name: string
  ticker: string
  title: string
}
function info(name: string, code: string): TokenInfo {
  const ticker = /^t?xch$/i.test(code) ? 'CAT' : code
  return { name, ticker, title: name === ticker ? name : name + ' (' + ticker + ')' }
}
function directoryToken(id: string, network: Network) {
  const entry = network === 'mainnet' && directory[id]
  return entry ? info(entry[0], entry[1]) : undefined
}

const clean = (value: string | null, size: number) =>
  value
    ?.replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .slice(0, size)

export function walletTokenInfo(asset: Asset, network: Network, id: string) {
  const name = clean(asset.name, 80)
  const ticker = clean(asset.ticker, 24)
  const fallback = directoryToken(id, network)
  if (!name && !ticker) return fallback
  return info(name || fallback?.name || ticker!, ticker || fallback?.ticker || 'CAT')
}

// The search can also match unrelated records by text. Only accept the exact CAT.
export async function sageToken(client: SageClient, network: Network, input: string) {
  const id = assetKey(input)
  if (!id) return
  const { transactions } = await client.wallet.getTransactions({
    find_value: id,
    limit: 1,
    offset: 0,
    ascending: false,
  })
  const result = transactions[0]
  if (!result) return
  for (const { asset } of [...result.created, ...result.spent]) {
    if (asset.kind !== 'token' || assetKey(asset.asset_id ?? '') !== id) continue
    const label = walletTokenInfo(asset, network, id)
    if (label) return label
  }
}

// Display only. Amounts and transaction construction always use the network and asset ID.
export function tokenDisplay(network: Network, names?: ReadonlyMap<string, TokenInfo>) {
  function catInfo(assetId: string) {
    const id = assetKey(assetId)
    return names?.get(id) ?? directoryToken(id, network)
  }
  const catTitle = (id: string) => catInfo(id)?.title ?? 'Unlisted CAT'
  const name = (row: Row) =>
    row.label || (row.data?.assetId && catInfo(row.data.assetId)?.title) || short(row.id, 13)
  const token = (s: Stream) => (s.assetId ? (catInfo(s.assetId)?.ticker ?? 'CAT') : currency(network))
  const balance = (s: Stream, value: bigint, compact = false) =>
    units(value, scale(s), compact ? 6 : scale(s)) + ' ' + token(s)
  return { catInfo, catTitle, name, token, balance }
}
export type TokenDisplay = ReturnType<typeof tokenDisplay>

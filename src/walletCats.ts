import type { SageClient } from 'sage-app-sdk'
import type { Network } from './model'
import { assetKey, walletTokenInfo, type TokenInfo } from './tokens'

export interface WalletCat {
  id: string
  label: TokenInfo | undefined
  spendable: bigint
}

// The Sage 0.14 app bridge needs a known ID for each CAT balance query.
// Keep only the visible standard CATs from each page, never transaction records.
export async function walletCats(client: SageClient, network: Network, signal: AbortSignal) {
  const candidates = new Map<string, TokenInfo | undefined>()
  let offset = 0
  let total = Infinity
  while (offset < total) {
    signal.throwIfAborted()
    const page = await client.wallet.getTransactions({
      find_value: null,
      ascending: false,
      offset,
      limit: 50,
    })
    signal.throwIfAborted()
    if (!page.transactions.length) break
    total = Math.min(total, page.total)
    offset += page.transactions.length
    for (const tx of page.transactions) {
      for (const { asset } of [...tx.created, ...tx.spent]) {
        if (
          asset.kind !== 'token' ||
          !asset.is_visible ||
          asset.is_sensitive_content ||
          asset.revocation_address ||
          asset.precision !== 3
        )
          continue
        const id = assetKey(asset.asset_id ?? '')
        if (!id || /^0+$/.test(id) || candidates.has(id)) continue
        candidates.set(id, walletTokenInfo(asset, network, id))
      }
    }
  }

  // A token in history may already have been spent or be locked in an offer.
  const items: WalletCat[] = []
  let partial = false
  for (const [id, label] of candidates) {
    signal.throwIfAborted()
    try {
      const balance = await client.wallet.getAssetBalance({ type: 'cat', assetId: id })
      if (!/^\d{1,39}$/.test(balance.spendable)) throw Error('Invalid CAT balance.')
      const spendable = BigInt(balance.spendable)
      if (spendable > 0n) items.push({ id, label, spendable })
    } catch {
      partial = true
    }
  }
  signal.throwIfAborted()
  items.sort(
    (a, b) =>
      (a.label?.title ?? 'Unlisted CAT').localeCompare(b.label?.title ?? 'Unlisted CAT') ||
      a.id.localeCompare(b.id),
  )
  return { items, partial }
}

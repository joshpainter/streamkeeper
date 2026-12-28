// Fetch the complete public catalogue at maintenance time. Wallet and stream
// identifiers never leave the app for a token lookup.
import { writeFile } from 'node:fs/promises'

const tokens = new Map()
for (let page = 1; ; page++) {
  const response = await fetch(
    'https://api.dexie.space/v1/assets?page_size=100&page=' + page + '&type=cat',
    {
      signal: AbortSignal.timeout(15000),
    },
  )
  if (!response.ok) throw Error('Dexie returned HTTP ' + response.status)
  const data = await response.json()
  if (!data.success || !Array.isArray(data.assets) || data.page !== page || !data.assets.length)
    throw Error('Missing CAT directory page ' + page)
  for (const asset of data.assets) {
    const id = asset.id.replace(/^0x/i, '').toLowerCase()
    const name = asset.name
      ?.replace(/[\p{Cc}\p{Cf}]/gu, '')
      .trim()
      .slice(0, 80)
    const ticker = asset.code
      ?.replace(/[\p{Cc}\p{Cf}]/gu, '')
      .trim()
      .slice(0, 24)
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid asset ID on page ' + page)
    if (name || ticker) tokens.set(id, [name || ticker, ticker || 'CAT'])
  }
  if (page * data.page_size >= data.count) break
  if (page > 100) throw Error('Unexpected directory size')
}
const entries = [...tokens].sort(([a], [b]) => a.localeCompare(b))
const json = entries
  .map(([id, token]) => '  ' + JSON.stringify(id) + ': ' + JSON.stringify(token))
  .join(',\n')
await writeFile(new URL('../src/tokens.mainnet.json', import.meta.url), '{\n' + json + '\n}\n')
console.log('Fetched', tokens.size, 'named mainnet CATs')

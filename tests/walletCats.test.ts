import assert from 'node:assert/strict'
import test from 'node:test'
import type { SageClient } from 'sage-app-sdk'
import { walletCats } from '../src/walletCats'

const asset = {
  asset_id: 'a'.repeat(64),
  kind: 'token',
  name: 'My token',
  ticker: 'MYT',
  precision: 3,
  is_visible: true,
  is_sensitive_content: false,
  revocation_address: null,
}

test('collect visible standard CATs by full ID across pages and use exact spendable balances', async () => {
  const second = 'b'.repeat(64)
  const locked = 'c'.repeat(64)
  const ignored = [
    { asset_id: null },
    { asset_id: '0'.repeat(64) },
    { asset_id: 'bad' },
    { asset_id: '1'.repeat(64), kind: 'nft' },
    { asset_id: '2'.repeat(64), revocation_address: 'revocable' },
    { asset_id: '3'.repeat(64), is_visible: false },
    { asset_id: '4'.repeat(64), is_sensitive_content: true },
    { asset_id: '5'.repeat(64), precision: 12 },
  ]
  const pages = [
    { created: [{ asset }, ...ignored.map((patch) => ({ asset: { ...asset, ...patch } }))], spent: [] },
    {
      created: [{ asset: { ...asset, asset_id: locked } }],
      spent: [
        { asset: { ...asset, asset_id: second } },
        { asset: { ...asset, asset_id: asset.asset_id.toUpperCase() } },
      ],
    },
  ]
  const reads: string[] = []
  const client = {
    wallet: {
      getTransactions: async ({ offset }: { offset: number }) => ({
        total: pages.length,
        transactions: pages.slice(offset, offset + 1),
      }),
      getAssetBalance: async ({ assetId }: { assetId: string }) => {
        reads.push(assetId)
        return {
          confirmed: '9007199254740993',
          spendable: assetId === locked ? '0' : '9007199254740993',
        }
      },
    },
  } as unknown as SageClient
  const { items, partial } = await walletCats(client, 'testnet11', new AbortController().signal)
  assert.deepEqual(reads.sort(), [asset.asset_id, second, locked])
  assert.deepEqual(
    items.map((item) => item.id),
    [asset.asset_id, second],
  )
  assert.equal(items[0].label?.title, 'My token (MYT)')
  assert.equal(items[0].spendable, 9007199254740993n)
  assert.equal(partial, false)
})

test('failed balance checks omit the affected CAT and keep good results', async () => {
  const client = {
    wallet: {
      getTransactions: async () => ({
        total: 1,
        transactions: [
          { created: [{ asset }, { asset: { ...asset, asset_id: 'e'.repeat(64) } }], spent: [] },
        ],
      }),
      getAssetBalance: async ({ assetId }: { assetId: string }) => {
        if (assetId === asset.asset_id) throw Error('Unavailable')
        return { spendable: '10' }
      },
    },
  } as unknown as SageClient
  const { items, partial } = await walletCats(client, 'testnet11', new AbortController().signal)
  assert.equal(partial, true)
  assert.deepEqual(
    items.map((item) => item.id),
    ['e'.repeat(64)],
  )
})

test('cancelled discovery discards the page and stops before reading any balances', async () => {
  const controller = new AbortController()
  let calls = 0
  const client = {
    wallet: {
      getTransactions: async () => {
        calls++
        controller.abort()
        return { total: 2, transactions: [{ created: [{ asset }], spent: [] }] }
      },
      getAssetBalance: async () => {
        calls++
        return { spendable: '5' }
      },
    },
  } as unknown as SageClient
  await assert.rejects(walletCats(client, 'mainnet', controller.signal), { name: 'AbortError' })
  assert.equal(calls, 1)
})

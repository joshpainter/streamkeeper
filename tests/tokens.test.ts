import test from 'node:test'
import assert from 'node:assert/strict'
import type { SageClient } from 'sage-app-sdk'
import { sageToken, tokenDisplay } from '../src/tokens'
import type { Stream } from '../src/model'

const assetId = 'a628c1c2c6fcb74d53746157e438e108eab5c0bb3e5c80ff9b1910b3e4832913'
const stream = { assetId } as Stream
test('directory names match full asset IDs only on mainnet', () => {
  const display = tokenDisplay('mainnet')
  assert.equal(display.catTitle('0x' + assetId.toUpperCase()), 'Spacebucks (SBX)')
  assert.equal(display.balance(stream, 3210n), '3.21 SBX')
  assert.equal(display.catTitle(assetId.slice(1)), 'Unlisted CAT')
  assert.equal(display.catTitle('a'.repeat(64)), 'Unlisted CAT')
  assert.equal(tokenDisplay('testnet11').catTitle(assetId), 'Unlisted CAT')
  assert.equal(tokenDisplay('testnet11').token({} as Stream), 'TXCH')
})

function clientWith(assets: object[]) {
  return {
    wallet: {
      async getTransactions(query: unknown) {
        assert.deepEqual(query, { find_value: assetId, limit: 1, offset: 0, ascending: false })
        return { transactions: [{ created: [], spent: assets.map((asset) => ({ asset })) }] }
      },
    },
  } as unknown as SageClient
}
test('Sage lookup ignores nonmatches, strips format controls and respects stream labels', async () => {
  const other = { kind: 'token', asset_id: 'b'.repeat(64), name: 'Another token', ticker: 'ALT' }
  const nft = { ...other, asset_id: assetId, kind: 'nft' }
  assert.equal(await sageToken(clientWith([other, nft]), 'mainnet', assetId), undefined)
  assert.equal(await sageToken(clientWith([]), 'mainnet', 'short'), undefined)
  const coin = { ...other, asset_id: assetId, name: 'My\u202etoken', ticker: 'LOCAL' }
  const label = await sageToken(clientWith([other, coin]), 'mainnet', assetId)
  assert.ok(label)
  const display = tokenDisplay('mainnet', new Map([[assetId, label]]))
  assert.equal(display.catTitle(assetId), 'Mytoken (LOCAL)')
  assert.equal(display.token(stream), 'LOCAL')
  assert.equal(display.name({ id: '', label: 'My grant', data: stream }), 'My grant')
  assert.equal(display.name({ id: '', label: '', data: stream }), 'Mytoken (LOCAL)')
  const fake = await sageToken(clientWith([{ ...coin, ticker: 'xch' }]), 'mainnet', assetId)
  assert.equal(fake?.ticker, 'CAT')
})

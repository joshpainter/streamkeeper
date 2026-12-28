import { expect, test } from '@playwright/test'
import { encode, streamId } from '../src/model'
import { readFile } from 'node:fs/promises'
const id = streamId('mainnet', new Uint8Array(32).fill(4))

test('demo is isolated, filterable and fits narrow screens', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Try demo').click()
  await expect(page.locator('.stream-row')).toHaveCount(5)
  await page.getByRole('button', { name: 'Incoming', exact: true }).click()
  await expect(page.locator('.stream-row')).toHaveCount(4)
  await page.getByPlaceholder('Find a stream').fill('orchard')
  await expect(page.locator('.stream-row')).toHaveCount(1)
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375)
  await page.getByText('Orchard grant').click()
  await expect(page.getByText('Payment history', { exact: false })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByText('Exit demo').click()
  await expect(page.getByText('Import existing streams')).toBeVisible()
})

test('invalid input, failed lookup, restore, merge and local removal', async ({ page }) => {
  await page.route('https://*.coinset.org/**', (route) => route.fulfill({ status: 503 }))
  await page.goto('/')
  const text = page.getByLabel('Stream IDs or links')
  await text.fill('bad')
  await page.getByText('Import streams', { exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Invalid stream ID')
  await text.fill(id + '\nhttps://streaming.kuhi.to/stream/' + id)
  await page.getByText('Import streams', { exact: true }).click()
  await expect(page.locator('.row-message')).toContainText('503')
  await page.locator('.stream-row').click()
  await page.getByLabel('Edit stream name').click()
  await page.getByLabel('Stream name').fill('My grant')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByText('My grant')).toBeVisible()
  await page.getByRole('button', { name: 'Backup and restore', exact: true }).first().click()
  const downloaded = page.waitForEvent('download')
  await page.getByText('Download JSON').click()
  const path = await (await downloaded).path()
  const saved = JSON.parse(await readFile(path, 'utf8'))
  expect(saved.streams).toEqual([{ id, label: 'My grant' }])
  await page.keyboard.press('Escape')
  await page.getByText('My grant').click()
  await page.getByText('Remove', { exact: true }).click()
  await page.getByText('Remove from watchlist').click()
  await page.locator('input[type=file]').setInputFiles(path)
  await page.getByText('Import streams', { exact: true }).click()
  await expect(page.getByText('My grant')).toBeVisible()
  await page.getByLabel('Network', { exact: true }).selectOption('testnet11')
  await expect(page.getByText('Import existing streams')).toBeVisible()
})

test('wallet-less preview calculates a CAT rate without signing', async ({ page }) => {
  await page.goto('/')
  await page.getByText('New stream').click()
  await page.getByRole('combobox', { name: 'Asset', exact: true }).selectOption('cat')
  await page
    .getByRole('textbox', { name: 'Recipient', exact: true })
    .fill(encode('xch', new Uint8Array(32)))
  await page.getByRole('textbox', { name: 'Total amount', exact: true }).fill('300')
  await expect(page.getByText('Average rate')).toBeVisible()
  await expect(page.getByText(/Preview only/)).toBeVisible()
  await expect(page.getByText('Sign and submit in Sage')).toHaveCount(0)
})

import { execFileSync } from 'node:child_process'
test('Sage creation needs review and a signature before submission', async ({ page }) => {
  const fixture = JSON.parse(
    execFileSync(process.execPath, ['--experimental-wasm-modules', 'tests/sage-fixture.mjs'], {
      encoding: 'utf8',
    }),
  )
  await page.route('https://*.coinset.org/**', (route) =>
    route.fulfill({ json: { success: true, coin_records: [] } }),
  )
  await page.addInitScript(({ input }) => {
    const wallet = { name: 'Test wallet', kind: 'bls', fingerprint: 1234, network_id: 'testnet11' }
    const noop = () => () => {}
    let approved = false
    const calls: string[] = []
    Object.assign(window, {
      calls,
      __SAGE__: {
        app: {
          getCapabilities: async () => [],
          requestPermissionGrants: async () => ({ granted: true }),
        },
        environment: {
          getNetwork: async () => ({ networkId: 'testnet11' }),
          theme: {
            onChanged: noop,
            mountCssVars: async () => {},
            getCurrent: async () => ({ theme: { name: 'Light' } }),
          },
        },
        wallet: {
          onSelectedWalletChanged: noop,
          getWallet: async () => ({ wallet }),
          getAssetCoins: async () => [input],
          signCoinSpends: async () => {
            calls.push('sign')
            if (!approved) {
              approved = true
              throw Error('Rejected in Sage')
            }
            return 'simulated'
          },
          sendTransaction: async () => {
            calls.push('send')
            return { status: 1, error: null }
          },
        },
      },
    })
  }, fixture)
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  await page.goto('/')
  await page.getByText('New stream').click()
  await page.getByRole('textbox', { name: 'Recipient', exact: true }).fill(fixture.recipient)
  await page.getByRole('textbox', { name: 'Total amount', exact: true }).fill('1.5')
  await page.getByText('Review in Testnet11').click()
  const sign = page.getByText('Sign and submit in Sage')
  await expect(sign).toBeDisabled()
  await expect(page.getByText('1.5 TXCH', { exact: true })).toBeVisible()
  expect(await calls()).toEqual([])
  await page.getByRole('checkbox').check()
  await sign.click()
  await expect(page.getByRole('alert')).toHaveText('Rejected in Sage')
  expect(await calls()).toEqual(['sign'])
  await sign.click()
  await expect(page.getByText('Submitted to Sage', { exact: true })).toBeVisible()
  expect(await calls()).toEqual(['sign', 'sign', 'send'])
  await page.getByText('Done', { exact: true }).click()
  await expect(page.locator('.stream-row')).toHaveCount(1)
})

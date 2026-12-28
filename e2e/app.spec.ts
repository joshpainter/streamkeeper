import { expect, test, type Page } from '@playwright/test'
import { encode, hex, parseId, streamId } from '../src/model'
import { publishedManifest, repository, version } from '../src/project'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
const sbx = 'a628c1c2c6fcb74d53746157e438e108eab5c0bb3e5c80ff9b1910b3e4832913'
const id = streamId('mainnet', new Uint8Array(32).fill(4))

test.beforeEach(async ({ page }) => {
  await page.route(publishedManifest, (route) =>
    route.fulfill({ json: { name: 'Streamkeeper', version } }),
  )
})

test('demo is isolated, filterable and fits narrow screens', async ({ page }) => {
  await page.goto('/')
  await page.getByText('Try demo').click()
  const filters = page.locator('.filters button')
  await expect(filters).toHaveText(['Active', 'Incoming', 'Outgoing', 'Closed', 'All'])
  await expect(filters.first()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.stream-row')).toHaveCount(3)
  await filters.last().click()
  await expect(page.locator('.stream-row')).toHaveCount(5)
  await page.getByRole('button', { name: 'Streamkeeper', exact: true }).click()
  await expect(filters.first()).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Incoming', exact: true }).click()
  await expect(page.locator('.stream-row')).toHaveCount(4)
  await page.getByPlaceholder('Find a stream').fill('spacebucks')
  await expect(page.locator('.stream-row')).toHaveCount(1)
  await page.getByLabel('Summary asset').selectOption(sbx)
  await expect(page.locator('.hero p')).toContainText('Spacebucks (SBX)')
  await page.locator('.stream-row').click()
  await expect(page.getByRole('dialog')).toContainText('Spacebucks (SBX)')
  await expect(page.getByRole('dialog')).toContainText(sbx)
  await page.keyboard.press('Escape')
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

test('Active includes matured outgoing streams in preview and excludes scheduled and paid streams', async ({
  page,
}) => {
  await page.clock.install()
  await page.goto('/')
  await page.getByText('Try demo').click()
  const rows = page.locator('.stream-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Research stipend' })).toHaveCount(0)
  await page.clock.fastForward(20 * 86_400_000)
  await expect(rows).toHaveCount(4)
  await expect(rows.filter({ hasText: 'Research stipend' })).toContainText('Active')
  await expect(rows.filter({ hasText: 'Contributor bonus' })).toHaveCount(0)
  const matured = rows.filter({ hasText: 'Design retainer' })
  await expect(matured).toContainText('Matured')
  await matured.click()
  await expect(page.getByRole('dialog').locator('.status')).toHaveText('Matured')
  await expect(page.getByRole('dialog')).toContainText('Estimated accrual')
})

test('invalid input, failed lookup, restore, merge and local removal', async ({ page }) => {
  await page.route('https://*.coinset.org/**', (route) => route.fulfill({ status: 503 }))
  await page.goto('/')
  const text = page.getByLabel('Stream IDs or links')
  const submit = page.getByRole('button', { name: 'Import streams', exact: true })
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await text.fill('bad')
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('Invalid stream ID')
  await text.fill(id + '\n' + id.slice(0, -1) + (id.endsWith('q') ? 'p' : 'q'))
  await expect(page.getByRole('alert')).toContainText('Item 2. Invalid stream ID')
  await expect(text).toHaveAttribute('aria-invalid', 'true')
  await expect(submit).toBeDisabled()
  await text.fill(streamId('testnet11', new Uint8Array(32)))
  await expect(page.getByRole('alert')).toContainText('Switch to Testnet11')
  await text.fill(id + '\nhttps://streaming.kuhi.to/stream/' + id)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('1 valid stream ID')
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page.locator('.filters button')).toHaveText(['Active', 'Closed', 'All'])
  await expect(page.locator('.filters button').first()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.list .error')).toContainText('503')
  await expect(page.locator('.list .report')).toHaveAttribute('href', /Coinset\+HTTP\+503/)
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await text.fill('[]')
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('No stream IDs')
  await text.fill(id + ' ' + streamId('mainnet', new Uint8Array(32)))
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('2 valid stream IDs')
  await expect(submit).toBeEnabled()
  await page.keyboard.press('Escape')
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
  await page.getByPlaceholder('64-character hex ID').fill('b'.repeat(64))
  await expect(page.locator('.token-name')).toHaveText('Unlisted CAT')
  await page.getByPlaceholder('64-character hex ID').fill(sbx)
  await expect(page.locator('.token-name')).toHaveText('Spacebucks (SBX)')
  await expect(page.locator('.rate')).toContainText('SBX')
  await expect(page.getByText('Average rate')).toBeVisible()
  await expect(page.getByText(/Preview only/)).toBeVisible()
  await expect(page.getByText('Sign and submit in Sage')).toHaveCount(0)
})

async function mockSage(page: Page, network = 'testnet11') {
  const fixture = JSON.parse(
    execFileSync(
      process.execPath,
      ['--experimental-wasm-modules', '--import', 'tsx', 'tests/sage-fixture.mjs'],
      {
        encoding: 'utf8',
      },
    ),
  )
  await page.addInitScript(
    ({ input, network, catInput, assetId, sender }) => {
      const wallet = { name: 'Test wallet', kind: 'bls', fingerprint: 1234, network_id: network }
      const listeners = new Set<(event: { full: string[] }) => void>()
      const changed = (event: { full: string[] }) => listeners.forEach((listener) => listener(event))
      const balance = 'wallet.get_asset_balance'
      const permission = 'wallet.get_transactions'
      const external = 'environment.open_external_url'
      const grants = () => [
        ...(sessionStorage.granted ? [permission] : []),
        ...(sessionStorage.links ? [external] : []),
        ...(sessionStorage.balances ? [balance] : []),
      ]
      const queries: object[] = []
      const noop = () => () => {}
      let approved = false
      const calls: string[] = []
      const themes = new Set<(event: { theme: { name: string; mostLike: string } }) => void>()
      Object.assign(window, {
        changeTheme: (mostLike: string) => {
          for (const notify of themes) notify({ theme: { name: 'Custom', mostLike } })
        },
        calls,
        queries,
        revoke: () => {
          sessionStorage.removeItem('granted')
          sessionStorage.removeItem('balances')
          changed({ full: [] })
        },
        __SAGE__: {
          app: {
            getCapabilities: async () => grants(),
            onGrantedCapabilitiesChange: (fn: typeof changed) => {
              listeners.add(fn)
              return () => listeners.delete(fn)
            },
            requestPermissionGrants: async ({ capabilities }: { capabilities: string[] }) => {
              if (capabilities.some((c) => [external, permission, balance].includes(c))) {
                calls.push(...capabilities)
                if (sessionStorage.decline) return { granted: false }
                if (capabilities.includes(external)) sessionStorage.links = 'yes'
                if (capabilities.includes(permission)) sessionStorage.granted = 'yes'
                if (capabilities.includes(balance)) sessionStorage.balances = 'yes'
                changed({ full: grants() })
              }
              return { granted: true }
            },
          },
          environment: {
            getNetwork: async () => ({ networkId: network }),
            openExternalUrl: async ({ url }: { url: string }) => {
              if (!sessionStorage.links) throw Error('Permission required')
              sessionStorage.externalUrl = url
              return { opened: !sessionStorage.cancelLink }
            },
            theme: {
              onChanged: (fn: (event: { theme: { name: string; mostLike: string } }) => void) => {
                themes.add(fn)
                return () => themes.delete(fn)
              },
              mountCssVars: async () => {},
              getCurrent: async () => ({ theme: { name: 'Light' } }),
            },
          },
          wallet: {
            onSelectedWalletChanged: noop,
            getWallet: async () => {
              if (sessionStorage.startupFailure) throw Error(sessionStorage.startupFailure)
              return { wallet }
            },
            checkAddress: async () => ({ valid: true }),
            getTransactions: async (query: { find_value: string | null }) => {
              queries.push(query)
              if (!sessionStorage.granted) throw Error('Permission denied')
              if (query.find_value === null) {
                const asset = {
                  kind: 'token',
                  asset_id: assetId,
                  name: sessionStorage.walletName || 'Garden rewards',
                  ticker: 'LEAF',
                  is_visible: true,
                  precision: 3,
                  revocation_address: null,
                }
                return {
                  total: 1,
                  transactions: [
                    {
                      created: [
                        { asset },
                        { asset: { ...asset, asset_id: 'e'.repeat(64), name: 'Spent token' } },
                      ],
                      spent: [{ asset }],
                    },
                  ],
                }
              }
              const asset = {
                kind: 'token',
                asset_id: query.find_value,
                name: sessionStorage.catName || 'My renamed token',
                ticker: 'MYT',
              }
              return { transactions: [{ created: [{ asset }], spent: [] }] }
            },
            getAssetBalance: async (query: { assetId: string }) => {
              if (!sessionStorage.balances) throw Error('Permission denied')
              queries.push(query)
              const spendable = query.assetId === assetId && !sessionStorage.locked ? '25000' : '0'
              return { spendable, confirmed: '25000' }
            },
            getAssetCoins: async (query: { type?: string; assetId?: string }) => {
              if (query.type !== 'cat') return [input]
              if (query.assetId !== assetId) throw Error('Unexpected CAT ID')
              return [catInput]
            },
            getDerivations: async () => ({ total: 1, derivations: [sender] }),
            signCoinSpends: async (request: unknown) => {
              Object.assign(window, { signedRequest: request })
              calls.push('sign')
              if (!approved && !sessionStorage.rejectTime && !sessionStorage.simulateSuccess) {
                approved = true
                throw Error('Rejected in Sage')
              }
              return 'simulated'
            },
            sendTransaction: async (request: unknown) => {
              Object.assign(window, { sentRequest: request })
              calls.push('send')
              if (sessionStorage.rejectTime)
                return { status: 3, error: 'ASSERT_SECONDS_ABSOLUTE_FAILED' }
              return { status: 1, error: null }
            },
          },
        },
      })
    },
    {
      input: fixture.input,
      network,
      catInput: fixture.catInput,
      assetId: fixture.cat.assetId,
      sender: fixture.changes.sender,
    },
  )
  return fixture
}

test('Sage creation needs review and a signature before submission', async ({ page }) => {
  const fixture = await mockSage(page)
  await page.route('https://*.coinset.org/**', (route) =>
    route.fulfill({ json: { success: true, coin_records: [] } }),
  )
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  await page.goto('/')
  await page.getByText('New stream').click()
  await page.getByText('Review in Testnet11').click()
  const form = page.getByRole('dialog')
  await expect(form.getByRole('alert')).toContainText('required fields')
  await expect(form.getByRole('button', { name: 'Report a bug' })).toBeVisible()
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

test('Start now works after a slow first review and flags a past end time separately', async ({
  page,
}) => {
  const { recipient } = await mockSage(page)
  const start = 1_800_000_000
  await page.clock.setFixedTime(new Date(start * 1000))
  let delayed = false
  await page.route('**/transactions-*.js', async (route) => {
    delayed = true
    await page.clock.setFixedTime(new Date((start + 25) * 1000))
    await route.continue()
  })
  await page.route('https://*.coinset.org/**', (route) => route.fulfill({ status: 503 }))
  await page.goto('/')
  await page.getByText('New stream').click()
  await page.getByRole('textbox', { name: 'Recipient' }).fill(recipient)
  await page.getByRole('textbox', { name: 'Total amount' }).fill('1')
  await expect(page.getByRole('combobox', { name: 'Start', exact: true })).toHaveValue('now')
  await page.getByText('Review in Testnet11').click()
  await expect(page.getByRole('heading', { name: 'Review transaction' })).toBeVisible()
  expect(delayed).toBe(true)
  const expected = await page.evaluate(() =>
    new Date(Date.now()).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    }),
  )
  await expect(page.locator('.fact').filter({ hasText: 'Starts' })).toContainText(expected)
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('End Local time').fill('2025-01-01T00:01')
  await page.getByText('Review in Testnet11').click()
  await expect(page.getByRole('alert')).toHaveText('Choose an end time at least one minute from now.')
})

test('Sage theme variables do not mask action or text colors in either theme', async ({ page }) => {
  await mockSage(page, 'mainnet')
  await page.goto('/')
  await page.addStyleTag({
    content: ':root { --secondary: hsl(0 0% 96.1%); --accent: hsl(0 0% 96.1%); --card: transparent }',
  })
  const text = page.getByLabel('Stream IDs or links')
  const button = page.getByRole('button', { name: 'Import streams', exact: true })
  await expect(button).toHaveCSS('background-color', 'rgb(239, 245, 244)')
  await expect(page.locator('aside p').first()).toHaveCSS('color', 'rgb(62, 85, 93)')
  await text.fill(id)
  await expect(button).toHaveCSS('background-color', 'rgb(0, 110, 91)')
  await page.evaluate(() =>
    (window as Window & { changeTheme?: (theme: string) => void }).changeTheme?.('dark'),
  )
  await expect(button).toHaveCSS('background-color', 'rgb(118, 231, 198)')
  await expect(page.locator('aside p').first()).toHaveCSS('color', 'rgb(209, 225, 228)')
  await text.clear()
  await expect(button).toHaveCSS('background-color', 'rgb(33, 55, 61)')
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(page.getByRole('button', { name: 'Wallet and network' })).toBeVisible()
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375)
})

function state(timestamp: number | null, synced = true) {
  return {
    success: true,
    blockchain_state: {
      sync: { synced, sync_mode: false },
      peak: { height: 5155874, timestamp, prev_transaction_block_height: 5155871 },
    },
  }
}

test('claim waits for an actual transaction block and disables after a failed refresh', async ({
  page,
}) => {
  const { stream } = await mockSage(page)
  let fail = false
  let synced = false
  let blockTime = stream.start + 9
  await page.route('https://*.coinset.org/**', (route) => {
    if (fail) return route.fulfill({ status: 503 })
    const path = new URL(route.request().url()).pathname
    if (path === '/get_blockchain_state') return route.fulfill({ json: state(blockTime, synced) })
    return route.fulfill({
      json:
        path === '/get_coin_records_by_names'
          ? { success: true, coin_records: [stream.record] }
          : { success: true, coin_solution: stream.spend },
    })
  })
  // The local estimate is already five mojos, while the chain has earned zero.
  await page.clock.install({ time: new Date((stream.start + 50) * 1000) })
  await page.goto('/')
  await page.getByLabel('Stream IDs or links').fill(stream.id)
  await page.getByRole('button', { name: 'Import streams', exact: true }).click()
  await page.locator('.money-cell').click()
  const dialog = page.getByRole('dialog')
  const claim = dialog.getByRole('button', { name: 'Claim payment', exact: true })
  await expect(dialog.getByRole('alert')).toContainText('not synced')
  await expect(page.locator('.hero .total')).toHaveCount(0)
  await expect(page.locator('.hero button').first()).toBeDisabled()
  await expect(claim).toBeDisabled()
  synced = true
  await page.clock.fastForward(31_000)
  await expect(dialog.locator('.box h2')).toHaveText('0 TXCH')
  await expect(page.locator('.hero .total')).toHaveCount(0)
  await expect(dialog).toContainText('Waiting for a transaction block')
  await expect(claim).toBeDisabled()
  blockTime = stream.start + 10
  await page.clock.fastForward(31_000)
  await expect(claim).toBeEnabled()
  await expect(claim).toHaveCSS('background-color', 'rgb(0, 110, 91)')
  await expect(dialog.locator('.box h2')).toHaveText('0.000000000001 TXCH')
  await expect(page.locator('.hero .total')).toHaveText('0.000000000001 TXCH')
  fail = true
  await dialog.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('503')
  await expect(claim).toBeDisabled()
})

test('a manual XCH fee larger than the confirmed payout shows a warning before signing', async ({
  page,
}) => {
  const { stream } = await mockSage(page)
  await page.route('https://*.coinset.org/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/get_blockchain_state') return route.fulfill({ json: state(stream.start + 10) })
    return route.fulfill({
      json:
        path === '/get_coin_records_by_names'
          ? { success: true, coin_records: [stream.record] }
          : { success: true, coin_solution: stream.spend },
    })
  })
  await page.clock.setFixedTime(new Date((stream.start + 90) * 1000))
  await page.goto('/')
  await page.getByLabel('Stream IDs or links').fill(stream.id)
  await page.getByRole('button', { name: 'Import streams', exact: true }).click()
  await page.locator('.money-cell').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Claim payment' }).click()
  const suggested = dialog.getByRole('checkbox', { name: 'Use suggested fee' })
  await expect(suggested).toBeChecked()
  await suggested.uncheck()
  await dialog.getByRole('textbox', { name: /Network fee/ }).fill('10')
  await dialog.getByText('Review in Testnet11').click()
  await expect(dialog).toContainText('0.000000000001 TXCH')
  await expect(dialog).toContainText('fee is at least as much')
  await expect(dialog.getByText('Sign and submit in Sage')).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.locator('.money-cell').click()
  await dialog.getByRole('button', { name: 'Stop stream' }).click()
  await expect(suggested).toBeChecked()
})

test('a missing estimate is disclosed, and editing allows a fixed fee without another lookup', async ({
  page,
}) => {
  const fixture = await mockSage(page)
  let quotes = 0
  await page.route('https://*.coinset.org/**', (route) => {
    if (route.request().url().endsWith('/get_fee_estimate')) quotes++
    return route.fulfill({ status: 503 })
  })
  await page.goto('/')
  await page.getByText('New stream').click()
  await page.getByRole('textbox', { name: 'Recipient', exact: true }).fill(fixture.recipient)
  await page.getByRole('textbox', { name: 'Total amount', exact: true }).fill('1')
  const suggested = page.getByRole('checkbox', { name: 'Use suggested fee' })
  await expect(suggested).toBeChecked()
  await suggested.uncheck()
  await page.getByRole('textbox', { name: /Network fee/ }).fill('123')
  await suggested.check()
  await page.getByText('Review in Testnet11').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('estimate was unavailable')
  await expect(dialog.getByRole('button', { name: 'Report a bug' })).toBeVisible()
  await expect(dialog).toContainText(/\([1-9][0-9]+ mojos\)/)
  await expect(dialog.getByText('Sign and submit in Sage')).toBeDisabled()
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  await suggested.uncheck()
  await page.getByText('Review in Testnet11').click()
  await expect(dialog).toContainText('(123 mojos)')
  await expect(dialog).not.toContainText('estimate was unavailable')
  expect(quotes).toBe(1)
})

test('Sage names require opt-in, use one filtered lookup and clear on revocation', async ({ page }) => {
  await mockSage(page, 'mainnet')
  const requests = () => page.evaluate(() => (window as Window & { queries?: object[] }).queries)
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  const wallet = page.getByRole('button', { name: 'Wallet and network' })
  const toggle = page.getByRole('checkbox', { name: 'Use Sage token names' })
  const title = page.locator('.token-name')
  const create = async () => {
    await page.getByText('New stream').click()
    await page.getByRole('combobox', { name: 'Asset', exact: true }).selectOption('cat')
    await page.getByPlaceholder('64-character hex ID').fill(sbx)
  }
  await page.goto('/')
  await create()
  await expect(title).toHaveText('Spacebucks (SBX)')
  expect(await requests()).toEqual([])
  expect(await calls()).toEqual([])
  await page.keyboard.press('Escape')
  await wallet.click()
  await expect(toggle).not.toBeChecked()
  await page.evaluate(() => {
    sessionStorage.decline = 'yes'
  })
  await toggle.click()
  await expect(page.getByRole('alert')).toContainText('declined')
  await expect(toggle).not.toBeChecked()
  expect(await requests()).toEqual([])
  await page.evaluate(() => sessionStorage.removeItem('decline'))
  await toggle.click()
  await expect(toggle).toBeChecked()
  expect(await calls()).toEqual(['wallet.get_transactions', 'wallet.get_transactions'])
  await page.keyboard.press('Escape')
  await create()
  await expect(title).toHaveText('My renamed token (MYT)')
  await page.getByPlaceholder('64-character hex ID').fill('0x' + sbx.toUpperCase())
  await expect(title).toHaveText('My renamed token (MYT)')
  expect(await requests()).toEqual([{ find_value: sbx, limit: 1, offset: 0, ascending: false }])
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('My renamed token')
  await page.reload()
  await create()
  await expect(title).toHaveText('My renamed token (MYT)')
  expect(await calls()).toEqual([])
  await page.evaluate(() => (window as Window & { revoke?: () => void }).revoke?.())
  await expect(title).toHaveText('Spacebucks (SBX)')
  await page.keyboard.press('Escape')
  await wallet.click()
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect(toggle).toBeChecked()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await page.reload()
  await create()
  await expect(title).toHaveText('Spacebucks (SBX)')
  expect(await requests()).toEqual([])
})

test('an imported CAT picks up Sage edits on refresh, with the full ID in details and review', async ({
  page,
}) => {
  const { cat } = await mockSage(page)
  let cutoff = cat.start + 50
  const estimates: object[] = []
  await page.route('https://*.coinset.org/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/get_blockchain_state') return route.fulfill({ json: state(null) })
    if (path === '/get_block_record_by_height')
      return route.fulfill({
        json: {
          success: true,
          block_record: { height: 5155871, timestamp: cutoff },
        },
      })
    if (path === '/get_fee_estimate') {
      estimates.push(route.request().postDataJSON())
      return route.fulfill({
        json: {
          success: true,
          full_node_synced: true,
          target_times: [60, 300, 3600],
          estimates: [500000000, 300000000, 250000000],
        },
      })
    }
    return route.fulfill({
      json:
        path === '/get_coin_records_by_names'
          ? { success: true, coin_records: [cat.record] }
          : { success: true, coin_solution: cat.spend },
    })
  })
  await page.clock.setFixedTime(new Date((cat.start + 90) * 1000))
  await page.goto('/')
  await page.getByLabel('Stream IDs or links').fill(cat.id)
  await page.getByRole('button', { name: 'Import streams', exact: true }).click()
  await expect(page.locator('.hero p')).toContainText('Unlisted CAT')
  await page.getByRole('button', { name: 'Wallet and network' }).click()
  const opt = page.getByRole('checkbox', { name: 'Use Sage token names' })
  await opt.click()
  await expect(opt).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(page.locator('.hero p')).toContainText('My renamed token (MYT)')
  await page.evaluate(() => {
    sessionStorage.catName = 'Updated in Sage'
  })
  await page.getByRole('button', { name: 'Refresh all' }).click()
  const row = page.locator('.stream-row')
  await expect(row).toContainText('Updated in Sage (MYT)')
  await expect(row.locator('.money-cell strong')).toHaveText('0.005 MYT')
  await expect(row.locator('.progress')).toContainText('50%')
  await page.getByPlaceholder('Find a stream').fill('updated')
  await row.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(cat.assetId)
  await expect(dialog.locator('.box h2')).toHaveText('0.005 MYT')
  await dialog.getByRole('button', { name: 'Claim payment' }).click()
  await expect(dialog).toContainText(cat.assetId)
  await expect(page.getByRole('checkbox', { name: 'Use suggested fee' })).toBeChecked()
  cutoff = cat.start + 9
  await page.getByText('Review in Testnet11').click()
  await expect(dialog.getByRole('alert')).toContainText('No payment has accrued')
  expect(estimates).toHaveLength(0)
  cutoff = cat.start + 60
  await page.getByText('Review in Testnet11').click()
  await expect(page.getByRole('heading', { name: 'Review transaction' })).toBeVisible()
  await expect(dialog).toContainText('Updated in Sage (MYT)')
  await expect(dialog).toContainText(cat.assetId)
  await expect(dialog).toContainText('0.006 MYT')
  await expect(dialog).toContainText('Suggested fee based on Coinset')
  await expect(dialog).toContainText(/\([1-9][0-9]+ mojos\)/)
  expect(estimates).toEqual([{ cost: 50000000, target_times: [60, 300, 3600] }])
  const sign = dialog.getByText('Sign and submit in Sage')
  await expect(sign).toBeDisabled()
  // An individual peer can lag behind Coinset. Never retry automatically.
  await page.evaluate(() => {
    sessionStorage.rejectTime = 'yes'
  })
  await dialog.getByRole('checkbox').check()
  await sign.click()
  await expect(dialog.getByRole('alert')).toContainText('Wait for the next transaction block')
  await dialog.getByRole('button', { name: 'Report a bug' }).click()
  await expect.poll(() => page.evaluate(() => sessionStorage.externalUrl)).toBeTruthy()
  const draft = new URL(await page.evaluate(() => sessionStorage.externalUrl))
  expect(draft.searchParams.get('title')).toBe('[Claim payment] ASSERT_SECONDS_ABSOLUTE_FAILED')
  expect(draft.href).not.toContain(cat.id)
  expect(draft.href).not.toContain(cat.assetId)
  expect(draft.searchParams.get('body')).not.toContain('Updated in Sage')
  await expect(sign).toBeDisabled()
  expect(await page.evaluate(() => (window as Window & { calls?: string[] }).calls)).toEqual([
    'wallet.get_transactions',
    'sign',
    'send',
    'environment.open_external_url',
  ])
})

test('browser links point to Streamkeeper and prefill only safe information', async ({ page }) => {
  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  await expect(footer).toContainText('Streamkeeper v' + version)
  await expect(footer.getByRole('link', { name: 'View code on GitHub' })).toHaveAttribute(
    'href',
    repository,
  )
  await expect(footer.getByRole('status')).toHaveCount(0)
  const action = page.getByRole('navigation').getByRole('link', { name: 'Report a bug' })
  await expect(action).toHaveAttribute('target', '_blank')
  await expect(action).toHaveAttribute('rel', 'noopener noreferrer')
  await page.getByRole('button', { name: 'Activity' }).click()
  expect(new URL((await action.getAttribute('href'))!).searchParams.get('title')).toContain('Activity')
  await page.getByRole('button', { name: 'Streams', exact: true }).click()
  await page.getByLabel('Stream IDs or links').fill('private-wallet-input')
  const link = page.locator('.error').getByRole('link', { name: 'Report a bug' })
  const url = new URL((await link.getAttribute('href'))!)
  expect(url.origin + url.pathname).toBe(repository + '/issues/new')
  expect(url.searchParams.get('title')).toEqual('[Import streams] Invalid stream ID')
  expect(url.href).not.toContain('private-wallet-input')
})

test('Sage asks to open links only on click, with a copyable fallback and no wallet actions', async ({
  page,
}) => {
  await mockSage(page)
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  await page.goto('/')
  const source = page.getByRole('button', { name: 'View code on GitHub' })
  await expect(source).toBeVisible()
  expect(await calls()).toEqual([])
  await page.evaluate(() => {
    sessionStorage.decline = 'yes'
  })
  const input = page.getByLabel('Stream IDs or links')
  await input.fill('invalid')
  const report = page.locator('.import-form').getByRole('button', { name: 'Report a bug' })
  await report.click()
  const manual = page.getByLabel('GitHub link')
  await expect(manual).toHaveValue(/^https:\/\/github\.com\/joshpainter\/streamkeeper\/issues\/new\?/)
  expect(await page.evaluate(() => sessionStorage.externalUrl)).toBeUndefined()
  expect(await calls()).toEqual(['environment.open_external_url'])
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(input).toHaveValue('invalid')
  await page.evaluate(() => {
    delete sessionStorage.decline
  })
  await source.click()
  await expect.poll(() => page.evaluate(() => sessionStorage.externalUrl)).toBe(repository)
  await report.click()
  await expect.poll(() => page.evaluate(() => sessionStorage.externalUrl)).toContain('/issues/new?')
  expect(await calls()).toEqual(['environment.open_external_url', 'environment.open_external_url'])
  await page.evaluate(() => {
    sessionStorage.cancelLink = 'yes'
  })
  await source.click()
  await expect(manual).toHaveValue(repository)
})

test('startup errors can be reported without wallet access or leaking raw details', async ({ page }) => {
  await mockSage(page)
  await page.addInitScript(() => {
    sessionStorage.startupFailure = 'Private wallet details &labels=sensitive'
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Private wallet details')
  await page.getByRole('button', { name: 'Report a bug' }).click()
  await expect.poll(() => page.evaluate(() => sessionStorage.externalUrl)).toContain('/issues/new?')
  const url = new URL(await page.evaluate(() => sessionStorage.externalUrl))
  expect(url.searchParams.get('title')).toEqual('[Startup] Unexpected error')
  expect(url.href).not.toContain('Private')
  expect(url.href).not.toContain('sensitive')
})

test('footer checks only the public manifest and announces newer releases while open', async ({
  page,
}) => {
  await mockSage(page)
  const checks: string[] = []
  await page.route(publishedManifest, (route) => {
    const req = route.request()
    checks.push(req.method())
    expect(req.headers().referer).toBeUndefined()
    expect(req.postData()).toBeNull()
    if (checks.length === 1) return route.abort()
    return route.fulfill({
      json: { name: 'Streamkeeper', version: checks.length === 2 ? '99.1.10' : version },
    })
  })
  await page.clock.install()
  await page.goto('/')
  const footer = page.getByRole('contentinfo')
  await expect(footer).toContainText('Streamkeeper v' + version)
  const notice = footer.getByRole('status')
  await expect.poll(() => checks.length).toBe(1)
  await expect(notice).toHaveCount(0)
  await page.clock.fastForward(3_601_000)
  await expect(notice).toContainText('Update is available')
  await expect(notice).toContainText('v99.1.10')
  await expect(notice).toContainText('Sage')
  await page.setViewportSize({ width: 375, height: 750 })
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375)
  await page.clock.fastForward(3_601_000)
  await expect(notice).toHaveCount(0)
  expect(checks).toEqual(['GET', 'GET', 'GET'])
})

test('wallet CATs need separate consent, keep the full ID, and prepare a CAT review with the selected name', async ({
  page,
}) => {
  const { cat, recipient } = await mockSage(page)
  await page.setViewportSize({ width: 375, height: 760 })
  await page.route('https://*.coinset.org/**', (route) => route.fulfill({ status: 503 }))
  const requests = () => page.evaluate(() => (window as Window & { queries?: object[] }).queries)
  await page.goto('/')
  await page.getByText('New stream').click()
  const toggle = page.getByRole('checkbox', { name: 'Show wallet CATs' })
  const picker = page.getByRole('combobox', { name: 'Asset', exact: true })
  await expect(toggle).not.toBeChecked()
  await expect(picker).toHaveValue('base')
  expect(await requests()).toEqual([])
  await page.evaluate(() => {
    sessionStorage.decline = 'yes'
  })
  await toggle.click()
  await expect(page.getByRole('alert')).toContainText('declined')
  await expect(toggle).not.toBeChecked()
  await picker.selectOption('cat')
  await expect(page.getByPlaceholder('64-character hex ID')).toBeVisible()
  expect(await requests()).toEqual([])
  await page.evaluate(() => {
    delete sessionStorage.decline
  })
  await toggle.check()
  await expect(picker.locator('optgroup option')).toHaveCount(1)
  await expect(picker.locator('optgroup option')).toContainText('Garden rewards (LEAF)')
  expect(await requests()).toEqual([
    { find_value: null, offset: 0, ascending: false, limit: 50 },
    { type: 'cat', assetId: cat.assetId },
    { type: 'cat', assetId: 'e'.repeat(64) },
  ])
  await picker.selectOption(cat.assetId)
  await expect(page.locator('.spendable')).toContainText('25 LEAF')
  await expect(page.getByRole('dialog')).toContainText(cat.assetId)
  await page.getByRole('textbox', { name: 'Recipient' }).fill(recipient)
  await page.getByRole('textbox', { name: 'Total amount' }).fill('1.234')
  await expect(page.locator('.rate')).toContainText('LEAF')
  await page.getByText('Review in Testnet11').click()
  const review = page.getByRole('dialog', { name: 'Review transaction' })
  await expect(review).toContainText('1.234 LEAF')
  await expect(review).toHaveJSProperty('scrollTop', 0)
  await expect(review.getByRole('heading', { name: 'Review transaction' })).toBeInViewport()
  await expect(review).toContainText('Garden rewards (LEAF)')
  await expect(review).toContainText(cat.assetId)
  await expect(review.getByText('Sign and submit in Sage')).toBeDisabled()
  const saved = await page.evaluate(() => JSON.stringify(localStorage))
  expect(saved).not.toContain(cat.assetId)
  expect(saved).not.toContain('Garden rewards')
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(picker).toHaveValue(cat.assetId)
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    sessionStorage.walletName = 'New name'
  })
  await page.getByText('New stream').click()
  await expect(toggle).toBeChecked()
  await expect(picker.locator('optgroup option')).toContainText('New name')
  await picker.selectOption(cat.assetId)
  await page.evaluate(() => (window as Window & { revoke?: () => void }).revoke?.())
  await expect(toggle).not.toBeChecked()
  await expect(picker).toHaveValue('cat')
  await expect(page.getByPlaceholder('64-character hex ID')).toHaveValue(cat.assetId)
  await expect(page.getByRole('dialog')).not.toContainText('New name')
})

test('wallet CATs allow a manual ID if every balance is locked and remember when disabled', async ({
  page,
}) => {
  await mockSage(page)
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.locked = 'yes'
  })
  await page.getByText('New stream').click()
  const toggle = page.getByRole('checkbox', { name: 'Show wallet CATs' })
  await toggle.check()
  await expect(page.getByText(/No spendable standard CATs/)).toBeVisible()
  await page.getByRole('combobox', { name: 'Asset', exact: true }).selectOption('cat')
  await page.getByPlaceholder('64-character hex ID').fill(sbx)
  await toggle.uncheck()
  await page.reload()
  await page.getByText('New stream').click()
  await expect(toggle).not.toBeChecked()
  expect(await page.evaluate(() => (window as Window & { queries?: object[] }).queries)).toEqual([])
})

test('two existing grants enable CATs automatically, a single grant never prompts or scans', async ({
  page,
}) => {
  await mockSage(page)
  const toggle = page.getByRole('checkbox', { name: 'Show wallet CATs' })
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  const queries = () => page.evaluate(() => (window as Window & { queries?: unknown[] }).queries)
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.granted = 'yes'
  })
  await page.getByText('New stream').click()
  await expect(toggle).not.toBeChecked()
  expect(await calls()).toEqual([])
  expect(await queries()).toEqual([])
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    sessionStorage.balances = 'yes'
  })
  await page.getByText('New stream').click()
  await expect(toggle).toBeChecked()
  await expect(page.locator('optgroup option')).toContainText('Garden rewards')
  expect(await calls()).toEqual([])
  await toggle.uncheck()
  await page.reload()
  await page.getByText('New stream').click()
  await expect(toggle).not.toBeChecked()
  expect(await queries()).toEqual([])
  expect(await calls()).toEqual([])
})

async function trackedStream(page: Page, initial: 0 | 1 = 0, final: 'stop' | 'payout' = 'stop') {
  const fixture = await mockSage(page)
  const changes = final === 'stop' ? fixture.changes : fixture.payout
  const chain = {
    confirmed: Number(initial),
    cutoff: changes.start + 100,
    offline: false,
    records: [] as string[][],
    spends: 0,
  }
  await page.clock.install({ time: new Date((changes.start + (initial ? 160 : 100)) * 1000) })
  await page.route('https://*.coinset.org/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const request = route.request().postDataJSON()
    if (path === '/get_blockchain_state') return route.fulfill({ json: state(chain.cutoff) })
    if (path === '/get_coin_records_by_names') {
      chain.records.push(request.names)
      if (chain.offline) return route.fulfill({ status: 503 })
      expect(request.include_spent_coins).toBe(true)
      const coin_records = request.names.flatMap((name: string) => {
        const index = changes.ids.indexOf(name)
        if (index < 0 || index > chain.confirmed) return []
        return [
          {
            coin: changes.coins[index],
            confirmed_block_index: 120 + index,
            spent_block_index: index < chain.confirmed ? 121 + index : 0,
            timestamp: changes.start + index * 100,
          },
        ]
      })
      return route.fulfill({ json: { success: true, coin_records } })
    }
    if (path === '/get_puzzle_and_solution') {
      chain.spends++
      return route.fulfill({
        json: { success: true, coin_solution: changes.solutions[request.height - 120] },
      })
    }
    return route.fulfill({ status: 503 })
  })
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.simulateSuccess = 'yes'
  })
  await page.getByLabel('Stream IDs or links').fill(changes.id)
  await page.getByRole('button', { name: 'Import streams', exact: true }).click()
  await expect(page.locator('.money-cell')).toBeVisible()
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  const dialog = page.getByRole('dialog')
  const sign = dialog.getByRole('button', { name: 'Sign and submit in Sage' })
  async function review(kind: string) {
    await page.locator('.stream-row').click()
    await dialog.getByRole('button', { name: kind, exact: true }).click()
    await dialog.getByRole('checkbox', { name: 'Use suggested fee' }).uncheck()
    await dialog.getByText('Review in Testnet11').click()
    await dialog.getByRole('checkbox', { name: /I checked/ }).check()
    await expect(sign).toBeEnabled()
  }
  async function submit() {
    await sign.click()
    await expect(dialog).toContainText('check for confirmation automatically')
    await dialog.getByRole('button', { name: 'Done' }).click()
  }
  return { chain, changes, calls, dialog, sign, review, submit }
}

test('Active keeps a partially paid stream through maturity until the final claim confirms', async ({
  page,
}) => {
  const { chain, changes, calls, dialog, review, submit } = await trackedStream(page, 1, 'payout')
  const row = page.locator('.stream-row')
  const badge = row.locator('.badge')
  const total = page.locator('.hero .total')
  // Wait for the first block check to finish and schedule its refresh.
  await expect(page.locator('.hero h1')).toHaveText('No payments to claim')
  // The device passes the end while the most recent transaction block is still behind.
  chain.cutoff = changes.end - 20
  await page.clock.fastForward(1_900_000)
  await expect(total).toHaveText('0.00000000188 TXCH')
  await expect(badge).toHaveText('Active')
  await expect(row.locator('.progress')).toContainText('99%')
  await expect(row.locator('.money-cell')).toContainText('Ends')
  await row.click()
  await expect(dialog.locator('.status')).toHaveText('Active')
  await expect(dialog.locator('.box h2')).toHaveText('0.00000000188 TXCH')
  await expect(dialog).toContainText('Waiting for a transaction block at or after the scheduled end')

  chain.cutoff = changes.end
  await page.clock.fastForward(31_000)
  await expect(dialog.locator('.status')).toHaveText('Matured')
  await expect(dialog.locator('.box h2')).toHaveText('0.0000000019 TXCH')
  await expect(dialog).not.toContainText('Waiting for a transaction block')
  await page.keyboard.press('Escape')
  await expect(total).toHaveText('0.0000000019 TXCH')
  await expect(badge).toHaveText('Matured')
  await expect(row.locator('.progress')).toContainText('100%')
  await expect(row.locator('.money-cell')).toContainText('Fully accrued')
  await review('Claim payment')
  await submit()
  await expect(row).toContainText('Claim pending')
  chain.confirmed = 2
  await page.clock.fastForward(16_000)
  await expect(row).toHaveCount(0)
  await expect(total).toHaveCount(0)
  await page.getByRole('button', { name: 'Closed', exact: true }).click()
  await expect(badge).toHaveText('Paid out')
  expect(await calls()).toEqual(['sign', 'send'])
})

test('a pending claim survives early checks, then its new coin tracks an external stop', async ({
  page,
}) => {
  const { chain, changes, calls, dialog, review, submit } = await trackedStream(page)
  await review('Claim payment')
  await submit()
  const row = page.locator('.stream-row')
  await expect(row).toContainText('Claim pending')
  await row.click()
  const claim = dialog.getByRole('button', { name: 'Claim payment' })
  await expect(claim).toBeDisabled()
  await dialog.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Refresh', exact: true })).toBeEnabled()
  await expect(claim).toBeDisabled()
  const count = chain.records.length
  const spends = chain.spends
  await page.clock.fastForward(16_000)
  await expect.poll(() => chain.records.length).toBe(count + 1)
  await expect(dialog).toContainText('Claim pending')
  expect(chain.spends).toBe(spends)
  chain.confirmed = 1
  await page.clock.fastForward(16_000)
  await expect(dialog).toContainText('Payment history · 1')
  await expect(dialog).not.toContainText('Claim pending')
  await expect(dialog.locator('.fact').filter({ hasText: 'Paid out' })).toContainText(
    '0.0000000001 TXCH',
  )
  await page.keyboard.press('Escape')
  const beforeStop = chain.records.length
  chain.confirmed = 2
  await page.clock.fastForward(61_000)
  await expect(page.getByText('No active streams.', { exact: false })).toBeVisible()
  expect(chain.records[beforeStop]).toEqual([changes.ids[1]])
  await page.getByRole('button', { name: 'Closed', exact: true }).click()
  await expect(row).toContainText('Stopped')
  await page.getByRole('button', { name: 'Activity', exact: true }).click()
  await expect(page.locator('.event').first()).toContainText('Stopped')
  const afterStop = chain.records.length
  await page.clock.fastForward(121_000)
  expect(chain.records).toHaveLength(afterStop)
  expect(await calls()).toEqual(['sign', 'send'])
})

test('a submitted stop is automatically reflected in the open details and Closed filter', async ({
  page,
}) => {
  const { chain, calls, dialog, review, submit } = await trackedStream(page, 1)
  await review('Stop stream')
  await submit()
  await expect(page.locator('.stream-row')).toContainText('Stop pending')
  await page.locator('.stream-row').click()
  await expect(dialog.getByRole('button', { name: 'Stop stream' })).toBeDisabled()
  chain.confirmed = 2
  await page.clock.fastForward(16_000)
  await expect(dialog).toContainText('Payment history · 2')
  await expect(dialog.locator('.status')).toHaveText('Stopped')
  await expect(dialog).toContainText('Returned')
  await expect(dialog.getByRole('button', { name: 'Stop stream' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show all streams' }).click()
  await expect(page.locator('.stream-row')).toContainText('Stopped')
  await expect(page.locator('.filters button').last()).toHaveAttribute('aria-pressed', 'true')
  expect(await calls()).toEqual(['sign', 'send'])
})

test('automatic checks retry outages, pause when hidden, and invalidate a stale review on return', async ({
  page,
}) => {
  const { chain, review, sign, calls, dialog } = await trackedStream(page)
  chain.offline = true
  await page.clock.fastForward(61_000)
  await expect(page.getByRole('alert')).toContainText('check for stream updates')
  await expect(page.locator('.stream-row')).toContainText('Active')
  chain.offline = false
  await page.clock.fastForward(61_000)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await review('Claim payment')
  const visibility = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await visibility(true)
  const count = chain.records.length
  chain.confirmed = 1
  await page.clock.fastForward(65_000)
  expect(chain.records).toHaveLength(count)
  await visibility(false)
  await expect(dialog.getByRole('alert')).toContainText('Stream changed')
  await expect(sign).toBeDisabled()
  expect(await calls()).toEqual([])
})

async function mixedPayments(page: Page) {
  const { stream, cat, delayed, input } = await mockSage(page)
  const coins = [stream, cat, delayed]
  const rpc = { cutoff: stream.start + 50, spent: '', estimates: 0, checked: [] as string[][] }
  const name = (id: string) => '0x' + hex(parseId(id).hash)
  await page.clock.install({ time: new Date((stream.start + 90) * 1000) })
  await page.route('https://*.coinset.org/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const request = route.request().postDataJSON()
    if (path === '/get_blockchain_state') return route.fulfill({ json: state(rpc.cutoff) })
    if (path === '/get_coin_records_by_names') {
      rpc.checked.push(request.names)
      const coin_records = coins
        .filter((c) => request.names.includes(name(c.id)))
        .reverse()
        .map((c) => ({
          ...c.record,
          spent_block_index: rpc.spent === c.id ? 121 : 0,
        }))
      return route.fulfill({ json: { success: true, coin_records } })
    }
    if (path === '/get_puzzle_and_solution') {
      const parent = coins.find((c) => request.coin_id === '0x' + c.record.coin.parent_coin_info)
      if (parent) return route.fulfill({ json: { success: true, coin_solution: parent.spend } })
    }
    if (path === '/get_fee_estimate') {
      rpc.estimates++
      return route.fulfill({
        json: {
          success: true,
          full_node_synced: true,
          target_times: [60, 300, 3600],
          estimates: [500000000, 300000000, 250000000],
        },
      })
    }
    return route.fulfill({ status: 503 })
  })
  await page.goto('/')
  await page.evaluate(() => {
    sessionStorage.simulateSuccess = 'yes'
  })
  await page.getByLabel('Stream IDs or links').fill(coins.map((c) => c.id).join('\n'))
  await page.getByRole('button', { name: 'Import streams', exact: true }).click()
  const claim = page.getByRole('button', { name: 'Claim all', exact: true })
  await expect(claim).toBeEnabled()
  const calls = () => page.evaluate(() => (window as Window & { calls?: string[] }).calls)
  const dialog = page.getByRole('dialog')
  const sign = dialog.getByRole('button', { name: 'Sign and submit in Sage' })
  return { stream, cat, delayed, input, rpc, name, claim, calls, dialog, sign }
}

test('Claim all combines available XCH and CAT payments with one fee and one Sage signing request', async ({
  page,
}) => {
  const { stream, cat, delayed, input, rpc, name, claim, calls, dialog, sign } =
    await mixedPayments(page)
  const assets = page.getByLabel('Summary asset')
  await expect(assets.locator('option')).toHaveCount(2)
  expect(
    await assets
      .locator('option')
      .evaluateAll((nodes) => nodes.map((n) => (n as HTMLOptionElement).value)),
  ).toEqual(['base', cat.assetId])
  await assets.selectOption(cat.assetId)
  await expect(page.locator('.hero .total')).toHaveText('0.005 CAT')
  await page.getByRole('button', { name: 'Closed', exact: true }).click()
  await expect(page.locator('.stream-row')).toHaveCount(0)
  await claim.click()
  await expect(dialog).toContainText('2 payments')
  await expect(dialog).toContainText('0.000000000005 TXCH')
  await expect(dialog).toContainText('0.005 CAT')
  await expect(dialog.getByLabel('Use suggested fee')).toBeChecked()
  rpc.cutoff = stream.start + 59
  await dialog.getByText('Review in Testnet11').click()
  await expect(dialog.locator('.claim-items details')).toHaveCount(2)
  await expect(dialog.getByText('Network fee', { exact: true })).toHaveCount(1)
  await expect(dialog).toContainText('Suggested fee based on Coinset')
  await expect(dialog).toContainText('fee is at least as much')
  await expect(sign).toBeDisabled()
  await dialog.locator('.claim-items summary').last().click()
  await expect(dialog.locator('details[open]')).toContainText(cat.assetId)
  await expect(dialog.locator('details[open]')).toContainText(cat.id)
  await expect(dialog.locator('details[open]')).toContainText('Paid through')
  await expect(dialog).not.toContainText(delayed.assetId)
  expect(await calls()).toEqual([])
  await dialog.getByLabel(/I checked/).check()
  await sign.click()
  await expect(dialog).toContainText('2 payments submitted in one transaction')
  expect(await calls()).toEqual(['sign', 'send'])
  expect(rpc.estimates).toBe(1)
  expect(rpc.checked.at(-1)).toEqual([name(stream.id), name(cat.id)])
  const { signed, sent } = await page.evaluate(() => {
    const w = window as unknown as {
      signedRequest: { partialSign: boolean; coinSpends: { coin: { amount: string } }[] }
      sentRequest: unknown
    }
    return { signed: w.signedRequest, sent: w.sentRequest }
  })
  expect(signed.partialSign).toBe(false)
  expect(signed.coinSpends).toHaveLength(4)
  expect(signed.coinSpends.map((s) => s.coin)).toEqual(
    expect.arrayContaining([input.coin, stream.record.coin, cat.record.coin]),
  )
  expect(signed.coinSpends.filter((s) => s.coin.amount === '0')).toHaveLength(1)
  expect(sent).toEqual({
    spendBundle: { coin_spends: signed.coinSpends, aggregated_signature: 'simulated' },
  })
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await expect(page.locator('.stream-row').filter({ hasText: 'Claim pending' })).toHaveCount(2)
  await expect(claim).toBeDisabled()
  await expect(assets).toHaveCount(0)
  rpc.cutoff = stream.start + 60
  await page.clock.fastForward(31_000)
  await expect(claim).toBeEnabled()
  await expect(page.locator('.hero .total')).toHaveText('0.001 CAT')
  await expect(page.locator('.hero p')).toContainText(delayed.assetId.slice(0, 7))
  await expect(assets).toHaveCount(0)
  expect(await calls()).toEqual(['sign', 'send'])
})

test('Claim all rechecks every payment before signing and refuses a stale bundle', async ({ page }) => {
  const { cat, rpc, claim, calls, dialog, sign } = await mixedPayments(page)
  await page.setViewportSize({ width: 375, height: 800 })
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 375)
  await claim.click()
  await dialog.getByLabel('Use suggested fee').uncheck()
  await dialog.getByRole('textbox', { name: /Network fee/ }).fill('1')
  await dialog.getByText('Review in Testnet11').click()
  await expect(dialog).toContainText('(1 mojo)')
  expect(rpc.estimates).toBe(0)
  await dialog.locator('summary').last().click()
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  await dialog.getByLabel(/I checked/).check()
  rpc.spent = cat.id
  await sign.click()
  await expect(dialog.getByRole('alert')).toContainText('Stream changed')
  await expect(sign).toBeDisabled()
  expect(await calls()).toEqual([])
})

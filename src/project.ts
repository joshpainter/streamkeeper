import manifest from '../sage-manifest.json' with { type: 'json' }

export const version = manifest.version
export const repository = 'https://github.com/joshpainter/streamkeeper'
export const publishedManifest = 'https://joshpainter.github.io/streamkeeper/sage-manifest.json'

export type ReportArea =
  | 'Startup'
  | 'App display'
  | 'Streams'
  | 'Activity'
  | 'Watchlist'
  | 'Import streams'
  | 'Stream details'
  | 'New stream'
  | 'Claim payment'
  | 'Claim all'
  | 'Stop stream'
  | 'Network fee'
  | 'Sage token names'
  | 'Wallet CATs'

// Wallet and RPC errors can contain private input. Only send known diagnostics.
function diagnostic(error: string) {
  const http = /^Coinset returned HTTP ([45]\d{2})\./.exec(error)
  if (http) return 'Coinset HTTP ' + http[1]
  if (
    /^The receiving node has not reached the claim time|assert_?seconds_?absolute_?failed/i.test(error)
  )
    return 'ASSERT_SECONDS_ABSOLUTE_FAILED'
  if (/^(Item \d+\. )?Invalid stream ID/.test(error)) return 'Invalid stream ID'
  if (/^(Item \d+\. )?Switch to (Mainnet|Testnet11)/.test(error)) return 'Network mismatch'
  if (error.startsWith('Coinset’s estimate was unavailable')) return 'Fee estimate unavailable'
  if (error.startsWith('Coinset is not synced')) return 'Coinset not synced'
  if (error.startsWith('Could not verify the latest transaction block')) return 'Block time unavailable'
  if (error.startsWith('Could not reach Coinset')) return 'Coinset unreachable'
  if (error.startsWith('Complete the required fields')) return 'Required fields'
  if (error.startsWith('Enter the network fee')) return 'Invalid fee'
  if (error.startsWith('Choose a future date')) return 'Scheduled start'
  if (/^(Choose an end time|Enter a valid end date)/.test(error)) return 'End time'
  if (error.startsWith('No payment has accrued')) return 'No accrued payment'
  if (error.startsWith('No confirmed coin')) return 'Unconfirmed coin'
  if (error.startsWith('Stream changed')) return 'Stream changed'
  if (error.includes('declined')) return 'Permission declined'
  if (error.startsWith('Rejected in Sage')) return 'Rejected in Sage'
  return 'Unexpected error'
}

export function issueUrl(area: ReportArea, inSage: boolean, error?: string) {
  const category = error && diagnostic(error)
  const url = new URL(repository + '/issues/new')
  url.searchParams.set('title', '[' + area + '] ' + (category || 'Bug report'))
  url.searchParams.set(
    'body',
    [
      '<!-- This issue will be public. Edit the title and describe the problem without including keys, recovery words, addresses, stream IDs or wallet details. -->',
      '### What happened?',
      '',
      '### Steps to reproduce',
      '1. ',
      '',
      '### What did you expect?',
      '',
      '### Details',
      '- Streamkeeper v' + version,
      '- ' + (inSage ? 'Sage' : 'Browser preview'),
      '- ' + area,
      ...(category ? ['- ' + category] : []),
    ].join('\n'),
  )
  return url.href
}

// Compare stable releases numerically so 0.1.10 follows 0.1.9. Never use remote links or code.
export function newerRelease(data: unknown, current = version): string | undefined {
  if (
    !data ||
    typeof data !== 'object' ||
    !('name' in data) ||
    data.name !== manifest.name ||
    !('version' in data)
  )
    return
  const next = data.version
  const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/
  if (typeof next !== 'string' || !stable.test(next) || !stable.test(current)) return
  const installed = current.split('.').map(Number)
  const published = next.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if (published[i] !== installed[i]) return published[i] > installed[i] ? next : undefined
  }
}

export async function checkForUpdate(signal: AbortSignal) {
  const result = await fetch(publishedManifest, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal,
  })
  if (!result.ok) throw Error('Could not check the published version.')
  return newerRelease(await result.json())
}

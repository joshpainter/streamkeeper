import { bech32m } from 'bech32'

export type Network = 'mainnet' | 'testnet11'
export const networkName = (n: Network) => (n === 'mainnet' ? 'Mainnet' : 'Testnet11')
export const currency = (n: Network) => (n === 'mainnet' ? 'XCH' : 'TXCH')
export const addressPrefix = (n: Network) => currency(n).toLowerCase()
export const now = () => Math.floor(Date.now() / 1000)

// Resolve Start now with one clock reading when preparing the review, after the SDK loads.
export function launchTimes(scheduledStart: string | undefined, end: string, at = now()) {
  const start = scheduledStart === undefined ? at : Date.parse(scheduledStart) / 1000
  const finish = Date.parse(end) / 1000
  if (!Number.isSafeInteger(start) || (scheduledStart !== undefined && start <= at))
    throw Error('Choose a future date and time for the scheduled start.')
  if (!Number.isSafeInteger(finish)) throw Error('Enter a valid end date and time.')
  if (finish < at + 60) throw Error('Choose an end time at least one minute from now.')
  if (finish <= start) throw Error('Choose an end time after the scheduled start.')
  return { start, end: finish }
}

export const maxAmount = (1n << 64n) - 1n
export const short = (s: string, n = 10) => (s.length > n + 7 ? s.slice(0, n) + '…' + s.slice(-6) : s)
export const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
export function bytes(input: string, size?: number) {
  const v = input.replace(/^0x/i, '')
  if (!/^(?:[a-f0-9]{2})+$/i.test(v) || (size !== undefined && v.length !== size * 2))
    throw Error('Invalid hexadecimal data.')
  return Uint8Array.from(v.match(/../g)!, (x) => parseInt(x, 16))
}
export const encode = (prefix: string, value: Uint8Array) =>
  bech32m.encode(prefix, bech32m.toWords(value))
export function decode(s: string) {
  const { prefix, words } = bech32m.decode(s)
  const hash = Uint8Array.from(bech32m.fromWords(words))
  if (hash.length !== 32) throw Error('Expected a 32-byte ID.')
  return { prefix, hash }
}
export function addressHash(s: string, network: Network) {
  try {
    const { prefix, hash } = decode(s.trim())
    if (prefix === addressPrefix(network)) return hash
  } catch {
    /* Give an actionable address error below. */
  }
  throw Error('Enter a valid ' + addressPrefix(network) + '1 address for ' + networkName(network) + '.')
}
export function streamId(network: Network, hash: Uint8Array) {
  return encode(network === 'mainnet' ? 'stream' : 'tstream', hash)
}
export function parseId(input: string) {
  let s = input.trim()
  if (/^https?:/i.test(s)) {
    const url = new URL(s)
    const match = url.pathname.match(/^\/stream\/([^/]+)\/?$/)
    if (!['streaming.kuhi.to', 'streaming.fireacademy.io'].includes(url.hostname) || !match)
      throw Error('Use a FireAcademy or kuhi.to stream link, or paste the ID.')
    s = match[1]
  }
  try {
    const { prefix, hash } = decode(s)
    const network: Network = ['tstream', 'ts'].includes(prefix) ? 'testnet11' : 'mainnet'
    if (['stream', 'tstream', 's', 'ts'].includes(prefix))
      return { network, hash, id: streamId(network, hash) }
  } catch {
    /* Do not echo arbitrary pasted text to the screen. */
  }
  throw Error('Invalid stream ID. Check its length and checksum.')
}
export interface Entry {
  id: string
  label: string
}
export type Role = 'incoming' | 'outgoing' | 'both' | 'watching'
export interface Payment {
  time: number
  amount: bigint
  kind: 'claim' | 'clawback'
  coin: string
}
export interface Stream {
  liveCoinId?: string
  recipient: string
  clawback?: string
  assetId?: string
  total: bigint
  remaining: bigint
  start: number
  last: number
  end: number
  history: Payment[]
  returned: bigint
  role: Role
  checked: number
}
export interface Row extends Entry {
  data?: Stream
  pending?: { kind: 'create' | 'claim' | 'stop'; until: number }
  loading?: boolean
  error?: string
}
export function pendingLabel(pending: NonNullable<Row['pending']>) {
  return pending.kind === 'claim'
    ? 'Claim pending'
    : pending.kind === 'stop'
      ? 'Stop pending'
      : 'Creation pending'
}
export const hasRecipient = (role: Role) => role === 'incoming' || role === 'both'
export const canStop = (role: Role) => role === 'outgoing' || role === 'both'
export const scale = (s: Stream) => (s.assetId ? 3 : 12)
export const paid = (s: Stream) => s.total - s.remaining - s.returned
// Never ask a peer to accept a time beyond the confirmed chain or stream end.
export function claimTime(s: Stream, blockTime: number, clock: number) {
  return Math.min(s.end, blockTime, clock)
}
export function accrued(s: Stream, time: number) {
  if (s.remaining === 0n || time <= s.last) return 0n
  if (time >= s.end) return s.remaining
  return (s.remaining * BigInt(time - s.last)) / BigInt(s.end - s.last)
}
export function status(s: Stream, time: number) {
  if (!s.remaining) return s.history.at(-1)?.kind === 'clawback' ? 'Stopped' : 'Paid out'
  if (time < s.start) return 'Scheduled'
  return time >= s.end ? 'Matured' : 'Active'
}
export function units(value: bigint, precision: number, digits = precision) {
  const p = 10n ** BigInt(precision)
  const frac = (value % p).toString().padStart(precision, '0').slice(0, digits).replace(/0+$/, '')
  if (value > 0n && !frac && value < p) return '<0.' + '0'.repeat(digits - 1) + '1'
  return (value / p).toLocaleString('en-US') + (frac ? '.' + frac : '')
}
export function amount(text: string, precision: number, zero = false) {
  const [whole, frac = ''] = text.trim().split('.')
  if (!/^\d{1,20}(\.\d+)?$/.test(text.trim()) || frac.length > precision)
    throw Error('Enter a decimal amount with up to ' + precision + ' places.')
  const result = BigInt(whole + frac.padEnd(precision, '0'))
  if (result > maxAmount || (!zero && result === 0n))
    throw Error('Amount is outside the supported range.')
  return result
}

export const limit = 500
export const cleanLabel = (s: string) =>
  s
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
    .slice(0, 64)
export function readEntries(raw: string, network: Network): Entry[] {
  if (raw.length > 256000) throw Error('Import must be under 256 KB.')
  const text = raw.trim()
  let items: unknown
  if (text.startsWith('[') || text.startsWith('{')) {
    let obj
    try {
      obj = JSON.parse(text)
    } catch {
      throw Error('The JSON is incomplete or invalid.')
    }
    if (Array.isArray(obj)) items = obj
    else if (obj.format === 'streamkeeper' && obj.version === 1 && obj.network === network)
      items = obj.streams
    else if (obj.savedStreams) items = obj.savedStreams
    else
      throw Error(
        'Choose a Streamkeeper backup for ' + networkName(network) + ' or a savedStreams list.',
      )
  } else items = text.split(/[\s,;]+/).filter(Boolean)
  if (!Array.isArray(items) || items.length > limit)
    throw Error('Import up to ' + limit + ' stream IDs at a time.')
  const unique = new Map<string, Entry>()
  items.forEach((item, i) => {
    try {
      const id = typeof item === 'string' ? item : item?.id
      const label = typeof item === 'string' ? '' : (item?.label ?? '')
      if (typeof id !== 'string' || typeof label !== 'string') throw Error('Expected a stream ID.')
      const parsed = parseId(id)
      if (parsed.network !== network)
        throw Error('Switch to ' + networkName(parsed.network) + ' to import this ID.')
      if (!unique.has(parsed.id)) unique.set(parsed.id, { id: parsed.id, label: cleanLabel(label) })
    } catch (e) {
      throw Error('Item ' + (i + 1) + '. ' + (e instanceof Error ? e.message : 'Invalid ID.'))
    }
  })
  return [...unique.values()]
}
export function backup(entries: Entry[], network: Network) {
  return JSON.stringify(
    {
      format: 'streamkeeper',
      version: 1,
      network,
      streams: entries.map(({ id, label }) => ({ id, label })),
    },
    null,
    2,
  )
}
export function mergeEntries(before: Entry[], added: Entry[]) {
  const known = new Set(before.map((x) => x.id))
  const all = [...added.filter((x) => !known.has(x.id)), ...before]
  if (all.length > limit) throw Error('A watchlist supports up to ' + limit + ' streams.')
  return all
}

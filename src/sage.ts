import {
  getSageClient,
  hasSageBridge,
  isSageRuntimeAvailable,
  type SageClient,
  type UserBridgeCapability,
  type WalletInfo,
} from 'sage-app-sdk'
import { addressPrefix, encode, hasRecipient, canStop, type Network, type Stream } from './model'

export interface Session {
  network: Network
  client?: SageClient
  wallet?: WalletInfo
}
export function scope(s: Session) {
  return 'streamkeeper:v1:' + s.network + ':' + (s.wallet?.fingerprint ?? 'browser')
}

export const inSage = () => hasSageBridge() || isSageRuntimeAvailable()

// A user can open project links even when no signing wallet is available.
export async function openInBrowser(url: string) {
  const client = await getSageClient()
  const capability = 'environment.open_external_url'
  if (!(await client.app.getCapabilities()).includes(capability)) {
    const result = await client.app.requestPermissionGrants({ capabilities: [capability] })
    if (!result.granted) return false
  }
  return (await client.environment.openExternalUrl({ url })).opened
}

export async function connect(): Promise<Session> {
  if (!inSage()) return { network: 'mainnet' }
  const client = await getSageClient()
  const [{ networkId }, { wallet }] = await Promise.all([
    client.environment.getNetwork(),
    client.wallet.getWallet(),
  ])
  if (networkId !== 'mainnet' && networkId !== 'testnet11')
    throw Error('Select Mainnet or Testnet11 in Sage.')
  if (!wallet || wallet.network_id !== networkId)
    throw Error('Open a wallet on the selected Sage network.')
  return { network: networkId, client, wallet }
}
export async function currentClient(s: Session) {
  if (!s.client || !s.wallet) throw Error('Open Streamkeeper in a Sage wallet to continue.')
  const [{ networkId }, { wallet }] = await Promise.all([
    s.client.environment.getNetwork(),
    s.client.wallet.getWallet(),
  ])
  if (
    wallet?.fingerprint !== s.wallet.fingerprint ||
    wallet.network_id !== s.network ||
    networkId !== s.network ||
    wallet.kind !== s.wallet.kind
  )
    throw Error('Sage changed wallets or networks. Please reopen Streamkeeper.')
  return s.client
}
export async function requireSession(s: Session) {
  if (s.wallet?.kind !== 'bls') throw Error('Open Streamkeeper in a signing wallet in Sage to continue.')
  return currentClient(s)
}
export async function request(s: Session, capabilities: UserBridgeCapability[]) {
  const client = await requireSession(s)
  const available = await client.app.getCapabilities()
  const missing = capabilities.filter((c) => !available.includes(c))
  if (missing.length) {
    const result = await client.app.requestPermissionGrants({ capabilities: missing })
    if (!result.granted) throw Error('The requested Sage permissions were declined.')
  }
  return requireSession(s)
}

export async function loadStream(s: Session, id: string, signal: AbortSignal) {
  const { follow, coinset } = await import('./chain')
  const { stream } = await follow(id, coinset(s.network, signal))
  if (s.client) {
    const owns = async (address?: string) =>
      !!address && (await s.client!.wallet.checkAddress({ address })).valid
    const [recipient, clawback] = await Promise.all([owns(stream.recipient), owns(stream.clawback)])
    stream.role = recipient ? (clawback ? 'both' : 'incoming') : clawback ? 'outgoing' : 'watching'
  }
  return stream
}
export function mayAct(s: Session, stream: Stream, stop: boolean) {
  return (
    !!s.client &&
    s.wallet?.kind === 'bls' &&
    !!stream.remaining &&
    (stop ? canStop(stream.role) : hasRecipient(stream.role))
  )
}
export function addressFor(s: Session, hash: Uint8Array) {
  return encode(addressPrefix(s.network), hash)
}

import { useEffect, useState } from 'react'
import type { UserBridgeCapability } from 'sage-app-sdk'
import { currentClient, request, scope, type Session } from './sage'
import { walletCats, type WalletCat } from './walletCats'

const permissions: UserBridgeCapability[] = ['wallet.get_transactions', 'wallet.get_asset_balance']
const allowed = (full: string[]) => permissions.every((permission) => full.includes(permission))

// Keep this choice separate from the one-record-per-token name lookup.
export function useWalletCats(session?: Session) {
  const key = session && scope(session) + ':walletCats'
  const [choice, setChoice] = useState<'off' | 'auto' | 'ask'>(() => {
    try {
      // An explicit opt-out wins even if Sage still grants both permissions.
      if (key && localStorage.getItem(key) !== 'off') return 'auto'
    } catch {
      // If the preference is unavailable, wait for an explicit choice.
    }
    return 'off'
  })
  const [enabled, setEnabled] = useState(false)
  const [items, setItems] = useState<WalletCat[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function toggle(on: boolean) {
    setEnabled(on)
    setError('')
    setItems([])
    setLoading(on)
    setChoice(on ? 'ask' : 'off')
    if (!on && key) {
      try {
        localStorage.setItem(key, 'off')
      } catch {
        setError('Could not save the wallet CAT preference on this device.')
      }
    }
  }

  useEffect(() => {
    if (!key || !session?.client || choice === 'off') return
    const controller = new AbortController()
    const { signal } = controller
    function disable() {
      controller.abort()
      setEnabled(false)
      setChoice('off')
      setItems([])
      setLoading(false)
      setError('')
    }
    const off = session.client.app.onGrantedCapabilitiesChange(({ full }) => {
      if (!allowed(full)) disable()
    })
    async function load(s: Session, storageKey: string) {
      try {
        // Opening New stream may check grants, never request them.
        const client = choice === 'ask' ? await request(s, permissions) : await currentClient(s)
        if (signal.aborted) return
        const granted = await client.app.getCapabilities()
        if (signal.aborted) return
        if (!allowed(granted)) return disable()
        if (choice === 'ask') localStorage.setItem(storageKey, 'on')
        setEnabled(true)
        setLoading(true)
        const result = await walletCats(client, s.network, signal)
        await currentClient(s)
        if (signal.aborted) return
        setItems(result.items)
        if (result.partial)
          setError('Sage could not check some CAT balances. You can still enter an asset ID.')
        setLoading(false)
      } catch (e) {
        if (signal.aborted) return
        disable()
        setError(
          e instanceof Error && e.message.includes('declined')
            ? 'Wallet CAT permissions were declined. You can still enter an asset ID.'
            : 'Could not load wallet CATs. Try again or enter a CAT asset ID.',
        )
      }
    }
    void load(session, key)
    return () => {
      controller.abort()
      off()
    }
  }, [session, key, choice])
  return { enabled, loading, items, error, toggle }
}

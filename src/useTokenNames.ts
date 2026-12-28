import { useEffect, useMemo, useState } from 'react'
import type { Row } from './model'
import { currentClient, scope, type Session } from './sage'
import { sageToken, tokenDisplay, type TokenInfo } from './tokens'

const permission = 'wallet.get_transactions'

export function useTokenNames(session: Session, rows: Row[], demo: boolean) {
  const key = scope(session) + ':sageTokenNames'
  const [enabled, setEnabled] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const [revision, setRevision] = useState(0)
  const [names, setNames] = useState(new Map<string, TokenInfo>())

  useEffect(() => {
    const app = session.client?.app
    if (!app) return
    let active = true
    function clear() {
      setEnabled(false)
      try {
        localStorage.removeItem(key)
      } catch {
        setError('Could not save the preference on this device.')
      }
    }
    const unsubscribe = app.onGrantedCapabilitiesChange(({ full }) => {
      if (!full.includes(permission)) {
        active = false
        clear()
      }
    })
    // Restore only a previously approved preference. Never prompt on launch.
    const restore = async () => {
      try {
        if (localStorage.getItem(key) !== 'on') return
        setPending(true)
        const caps = await app.getCapabilities()
        if (!active) return
        if (caps.includes(permission)) setEnabled(true)
        else clear()
      } catch {
        setError('Could not check Sage permissions. Using directory names.')
      } finally {
        setPending(false)
      }
    }
    void restore()
    return () => {
      active = false
      unsubscribe()
    }
  }, [session, key])

  async function toggle(on: boolean) {
    setError('')
    if (!on) setEnabled(false)
    setPending(true)
    try {
      if (!on) {
        localStorage.removeItem(key)
        return
      }
      const { app } = await currentClient(session)
      if (!(await app.getCapabilities()).includes(permission)) {
        const response = await app.requestPermissionGrants({ capabilities: [permission] })
        if (!response.granted) {
          setError('Read transactions was declined. Using directory names.')
          return
        }
        await currentClient(session)
      }
      localStorage.setItem(key, 'on')
      setEnabled(true)
    } catch {
      setError(
        on
          ? 'Could not enable Sage token names. Using directory names.'
          : 'Could not save the preference on this device.',
      )
    } finally {
      setPending(false)
    }
  }

  // Only cache label results, including misses, for this wallet and refresh.
  const cache = useMemo(
    () => (enabled && !demo ? new Map<string, Promise<TokenInfo | undefined>>() : null),
    [enabled, demo, revision],
  )
  const ids = useMemo(() => {
    const keys = new Set(rows.map((r) => r.data?.assetId).filter((id): id is string => !!id))
    if (draft) keys.add(draft)
    return Array.from(keys)
  }, [rows, draft])

  useEffect(() => {
    let active = true
    async function load() {
      const next = new Map<string, TokenInfo>()
      if (cache && session.client) {
        for (const id of ids) {
          let result = cache.get(id)
          if (!result) {
            const client = await currentClient(session).catch(() => undefined)
            if (!active) return
            if (!client) break
            result = sageToken(client, session.network, id).catch(() => undefined)
            cache.set(id, result)
          }
          const label = await result
          if (!active) return
          if (label) next.set(id, label)
        }
      }
      setNames(next)
    }
    void load()
    return () => {
      active = false
    }
  }, [cache, ids, session])

  return {
    enabled,
    pending,
    error,
    toggle,
    setDraft,
    refresh: () => setRevision((r) => r + 1),
    display: tokenDisplay(session.network, cache ? names : undefined),
  }
}

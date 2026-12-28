import { useEffect, useEffectEvent, useState } from 'react'
import { now, type Network, type Row } from './model'

// Check open coins together, including streams outside the current filter.
// Spend history is fetched through the regular refresh queue only on change.
export function useStreamUpdates(network: Network, rows: Row[], refresh: (ids: string[]) => void) {
  const [error, setError] = useState('')
  const watching = rows.some((r) => !r.data || r.data.liveCoinId)
  const targets = useEffectEvent((all: boolean) =>
    rows.filter(
      (r) =>
        !r.loading && (!r.data || r.data.liveCoinId) && (all || (r.pending && r.pending.until > now())),
    ),
  )
  useEffect(() => {
    if (!watching) {
      setError('')
      return
    }
    let active: AbortController | undefined
    async function check(all: boolean) {
      if (document.hidden || active) return
      const candidates = targets(all)
      if (!candidates.length) return
      const controller = new AbortController()
      const { signal } = controller
      active = controller
      try {
        const { changedStreams } = await import('./chain')
        for (let i = 0; i < candidates.length; i += 50) {
          if (signal.aborted) return
          const changed = await changedStreams(network, candidates.slice(i, i + 50), signal)
          if (signal.aborted) return
          if (changed.length) refresh(changed)
        }
        if (all) setError('')
      } catch {
        if (!signal.aborted)
          setError(
            'Could not check for stream updates. Showing the last known data. Streamkeeper will retry automatically.',
          )
      } finally {
        if (active === controller) active = undefined
      }
    }
    function visibility() {
      if (document.hidden) {
        active?.abort()
        active = undefined
      } else void check(true)
    }
    const regular = setInterval(() => void check(true), 60_000)
    const pending = setInterval(() => void check(false), 15_000)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      clearInterval(regular)
      clearInterval(pending)
      document.removeEventListener('visibilitychange', visibility)
      active?.abort()
    }
  }, [network, watching, refresh])
  return error
}

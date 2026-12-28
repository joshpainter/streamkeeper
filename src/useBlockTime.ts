import { useEffect, useState } from 'react'
import { transactionBlock } from './coinset'
import { message } from './components'
import type { Network } from './model'

export interface BlockTime {
  timestamp?: number
  error?: string
}

// One network clock serves the summary and any open stream details.
export function useBlockTime(network: Network, enabled: boolean) {
  const [state, setState] = useState<BlockTime>({})
  useEffect(() => {
    setState({})
    if (!enabled) return
    let controller: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    async function update() {
      clearTimeout(timer)
      controller?.abort()
      if (document.hidden) {
        setState({})
        return
      }
      controller = new AbortController()
      const { signal } = controller
      try {
        const { timestamp } = await transactionBlock(network, signal)
        if (!signal.aborted) setState({ timestamp })
      } catch (e) {
        if (!signal.aborted) setState({ error: message(e) })
      }
      if (!signal.aborted) timer = setTimeout(update, 30000)
    }
    void update()
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      controller?.abort()
      clearTimeout(timer)
    }
  }, [network, enabled])
  return enabled ? state : {}
}

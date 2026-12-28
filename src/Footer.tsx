import { useEffect, useState } from 'react'
import { ArrowUpCircle } from 'lucide-react'
import { GitHubLink } from './components'
import { checkForUpdate, version } from './project'
import { inSage } from './sage'

const interval = 60 * 60 * 1000

function useUpdate() {
  const [latest, setLatest] = useState<string>()
  useEffect(() => {
    let lastCheck = -Infinity
    let current: AbortController | undefined
    async function check() {
      if (document.hidden || Date.now() - lastCheck < interval) return
      lastCheck = Date.now()
      const request = new AbortController()
      current = request
      const timeout = setTimeout(() => request.abort(), 10000)
      try {
        const update = await checkForUpdate(request.signal)
        if (!request.signal.aborted) setLatest(update)
      } catch {
        // Offline or unavailable. Keep the last known result and try again later.
      } finally {
        clearTimeout(timeout)
      }
    }
    void check()
    const timer = setInterval(check, interval)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      current?.abort()
    }
  }, [])
  return latest
}

export function Footer() {
  const latest = useUpdate()
  return (
    <footer className="shell">
      <small>Streamkeeper v{version}</small>
      {latest && (
        <div className="update" role="status">
          <ArrowUpCircle />
          <span>
            <strong>Update is available</strong> · v{latest}
            <small>
              {inSage()
                ? 'In Sage, right-click Streamkeeper under Apps.'
                : 'Reload this page to update.'}
            </small>
          </span>
        </div>
      )}
      <GitHubLink />
    </footer>
  )
}

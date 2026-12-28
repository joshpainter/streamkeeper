import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { connect, scope, type Session } from './sage'
import { Dashboard } from './Dashboard'
import { message } from './components'
import './style.css'

function App() {
  const [session, setSession] = useState<Session>()
  const [error, setError] = useState('')
  useEffect(() => {
    void connect()
      .then(setSession)
      .catch((e) => setError(message(e)))
  }, [])
  useEffect(() => {
    const c = session?.client
    if (!c) {
      const preference = window.matchMedia('(prefers-color-scheme: dark)')
      const apply = () => {
        document.documentElement.dataset.theme = preference.matches ? 'dark' : 'light'
      }
      apply()
      preference.addEventListener('change', apply)
      return () => preference.removeEventListener('change', apply)
    }
    const theme = (v: { name: string; mostLike?: string | null; inherits?: string | null }) => {
      document.documentElement.dataset.theme = (v.mostLike || v.inherits || v.name)
        .toLowerCase()
        .includes('dark')
        ? 'dark'
        : 'light'
    }
    const off = c.wallet.onSelectedWalletChanged(() => window.location.reload())
    const untheme = c.environment.theme.onChanged((e) => theme(e.theme))
    void c.environment.theme
      .getCurrent()
      .then((e) => theme(e.theme))
      .catch(() => {})
    return () => {
      off()
      untheme()
    }
  }, [session])
  if (!session)
    return (
      <main className="shell">
        <h2>Streamkeeper</h2>
        {error ? (
          <>
            <p>{error}</p>
            <button className="primary" onClick={() => location.reload()}>
              Retry
            </button>
          </>
        ) : (
          'Opening…'
        )}
      </main>
    )
  return (
    <Dashboard
      key={scope(session)}
      session={session}
      switchNetwork={(network) => setSession({ network })}
    />
  )
}
createRoot(document.getElementById('root')!).render(<App />)

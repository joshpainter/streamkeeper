import { useState, useEffect } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowUpFromLine,
  ArrowLeftRight,
  ChevronRight,
  Eye,
  LoaderCircle,
  RefreshCw,
  Search,
  TriangleAlert,
  History,
  Plus,
  ArrowDownToLine,
  Play,
  ChevronDown,
  Wallet,
  HardDriveDownload,
  Waves,
  Activity,
  ArrowLeft,
} from 'lucide-react'
import {
  accrued,
  canStop,
  claimTime,
  hasRecipient,
  networkName,
  paid,
  pendingLabel,
  short,
  scale,
  status,
  units,
  type Entry,
  type Network,
  type Row,
  type Stream,
  now,
} from './model'
import { ErrorLine, GitHubLink, Modal, date } from './components'
import { version } from './project'
import { Backups, Details, ImportBox } from './Library'
import { Actions, type ActionMode } from './Actions'
import type { TokenDisplay } from './tokens'
import { useTokenNames } from './useTokenNames'
import { Landscape } from './Landscape'
import { examples } from './samples'
import { useLibrary } from './useLibrary'
import { useBlockTime } from './useBlockTime'
import { availablePayments, paymentTotals, type Claim } from './claims'
import { mayAct, type Session } from './sage'

const roles = {
  incoming: ['Incoming', ArrowDownLeft],
  outgoing: ['Outgoing', ArrowUpRight],
  both: ['Self', ArrowLeftRight],
  watching: ['Watching', Eye],
} as const

function Direction({ stream }: { stream?: Stream }) {
  const [label, Icon] = roles[stream?.role ?? 'watching']
  return (
    <div title={label} className={'direction ' + (stream?.role ?? 'watching')}>
      <Icon aria-label={label} />
    </div>
  )
}

function Hero({
  rows,
  display,
  network,
  payments,
  incoming,
  checking,
  unavailable,
  claimAll,
  start,
  openImport,
  tryDemo,
}: {
  rows: Row[]
  display: TokenDisplay
  network: Network
  payments: Claim[]
  incoming: boolean
  checking: boolean
  unavailable: boolean
  claimAll?: () => void
  start: () => void
  openImport: () => void
  tryDemo: () => void
}) {
  const [chosen, choose] = useState('')
  const assets = paymentTotals(payments)
  const selected = assets.find((a) => a.id === chosen) ?? assets[0]
  return (
    <section className="hero">
      <Landscape />
      <div className="hero-content">
        {selected ? (
          <>
            <div className="hero-top">
              {incoming ? 'Available to claim' : 'Accrued for recipients'}
              {assets.length > 1 && (
                <div className="select-wrap">
                  <select
                    aria-label="Summary asset"
                    value={selected.id}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {assets.map(({ id: a }) => (
                      <option key={a} value={a}>
                        {a === 'base'
                          ? network === 'mainnet'
                            ? 'XCH'
                            : 'TXCH'
                          : display.catTitle(a) + ' · ' + short(a, 5)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </div>
              )}
            </div>
            <h1 className="total">
              {units(selected.amount, scale(selected.data))} <span>{display.token(selected.data)}</span>
            </h1>
            <p>
              {selected.count} {incoming ? 'incoming' : 'tracked'} stream
              {selected.count === 1 ? '' : 's'}
              {selected.data.assetId &&
                ' · ' +
                  display.catTitle(selected.data.assetId) +
                  ' · ' +
                  short(selected.data.assetId, 7)}
              {claimAll ? ' · Latest transaction block' : ' · Live estimate'}
            </p>
          </>
        ) : incoming && rows.length ? (
          <>
            <h1>
              {checking
                ? 'Checking payments…'
                : unavailable
                  ? 'Payments unavailable'
                  : 'No payments to claim'}
            </h1>
            <p>
              {rows.some((r) => r.pending?.kind === 'claim')
                ? 'Waiting for claim confirmation.'
                : unavailable
                  ? 'Waiting for a verified transaction block.'
                  : 'Incoming payments appear here as they become available.'}
            </p>
          </>
        ) : (
          <>
            <h1>Payment streams</h1>
            <p>Send and track XCH and CAT payments over time.</p>
          </>
        )}
        <div className={claimAll ? 'buttons with-claim' : 'buttons'}>
          {claimAll && (
            <button
              className="bright"
              title="Claim all available payments across all assets"
              onClick={claimAll}
              disabled={!payments.length || checking}
            >
              <ArrowUpFromLine />
              Claim all
            </button>
          )}
          <button className={claimAll && payments.length ? 'glass' : 'bright'} onClick={start}>
            <Plus />
            New stream
          </button>
          {rows.length ? (
            <button className="glass" onClick={openImport}>
              <ArrowDownToLine />
              Import
            </button>
          ) : (
            <button className="glass" onClick={tryDemo}>
              <Play />
              Try demo
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
function StreamRow({
  r,
  display,
  time,
  open,
}: {
  r: Row
  display: TokenDisplay
  time: number
  open: () => void
}) {
  const s = r.data
  const progress = s ? Number(((paid(s) + accrued(s, time)) * 10000n) / s.total) / 100 : 0
  const state = s && status(s, time)
  const row = (
    <button className="stream-row" onClick={open}>
      <span className="identity">
        <Direction stream={s} />
        <span>
          <strong>{display.name(r)}</strong>
          <small className={s?.assetId ? 'cat-meta' : undefined}>
            {s ? roles[s.role][0] : r.error ? 'Not synced' : r.pending ? 'Pending' : 'Loading'}
            {s?.assetId ? (
              <>
                {r.label && ' · ' + (display.catInfo(s.assetId)?.name ?? 'Unlisted CAT')}
                {' · '}
                <span>{short(s.assetId, 5)}</span>
              </>
            ) : r.label ? (
              ' · ' + short(r.id, 8)
            ) : (
              ''
            )}
          </small>
        </span>
      </span>
      {s ? (
        <>
          <span className="state">
            <span className={'badge ' + state?.split(' ')[0]}>
              {r.error ? 'Stale' : r.pending ? 'Pending' : state}
            </span>
          </span>
          <span className="progress">
            <span>
              <small>{display.balance(s, s.total, true)}</small>
              <small>{Math.floor(progress)}%</small>
            </span>
            <span className="bar">
              <i style={{ width: progress + '%' }} />
            </span>
          </span>
          <span className="money-cell">
            <strong>{display.balance(s, accrued(s, time), true)}</strong>
            <small>
              {r.pending
                ? pendingLabel(r.pending)
                : state === 'Scheduled'
                  ? 'Starts ' + date(s.start)
                  : state === 'Matured'
                    ? 'Fully accrued'
                    : state === 'Active'
                      ? 'Ends ' + date(s.end)
                      : state}
            </small>
          </span>
        </>
      ) : (
        <span className="row-message">
          {r.loading ? (
            <>
              <LoaderCircle className="spin" />
              Checking history…
            </>
          ) : r.pending ? (
            pendingLabel(r.pending)
          ) : (
            <>
              <TriangleAlert />
              {r.error ? 'Open to refresh' : 'Waiting for submission'}
            </>
          )}
        </span>
      )}
      <ChevronRight className="chevron" />
    </button>
  )
  if (!r.error || r.loading) return row
  return (
    <>
      {row}
      <ErrorLine area="Streams" error={r.error} />
    </>
  )
}

function Ledger({
  rows,
  open,
  display,
  timeFor,
}: {
  rows: Row[]
  open: (id: string) => void
  display: TokenDisplay
  timeFor: (row: Row) => number
}) {
  const entries = rows
    .flatMap((row) => {
      const s = row.data
      if (!s) return []
      return [
        ...(s.start <= timeFor(row)
          ? [{ row, time: s.start, label: 'Stream start', value: s.total, coin: row.id }]
          : []),
        ...s.history.map((h) => ({
          row,
          time: h.time,
          label: h.kind === 'claim' ? 'Claim' : 'Stopped',
          value: h.amount,
          coin: h.coin,
        })),
      ]
    })
    .sort((a, b) => b.time - a.time)
  return (
    <section className="content">
      <h2>Activity</h2>
      <div className="panel list">
        {entries.length ? (
          entries.map(({ row, time, label, value, coin }) => (
            <button className="event" key={coin} onClick={() => open(row.id)}>
              <span className="identity">
                <Direction stream={row.data} />
                <span>
                  <strong>{display.name(row)}</strong>
                  <small>
                    {label} · {label === 'Stopped' && time > now() ? 'Paid through ' : ''}
                    {date(time, true)}
                  </small>
                </span>
              </span>
              <strong>{display.balance(row.data!, value)}</strong>
              <ChevronRight className="chevron" />
            </button>
          ))
        ) : (
          <p className="blank">Activity will appear here when your streams have synced.</p>
        )}
      </div>
    </section>
  )
}

export function Dashboard({
  session: s,
  switchNetwork,
}: {
  session: Session
  switchNetwork: (n: Network) => void
}) {
  const { network: n } = s
  const library = useLibrary(s)
  const [time, setTime] = useState(now)
  const [sample, demo] = useState<Row[]>([])
  const isDemo = sample.length > 0
  const rows = isDemo ? sample : library.rows
  const names = useTokenNames(s, rows, isDemo)
  const { display } = names
  const [tab, change] = useState<'Streams' | 'Activity'>('Streams')
  const [filter, select] = useState('Active')
  const [query, search] = useState('')
  const [modal, show] = useState<'import' | 'backup' | 'about' | null>(null)
  const [selected, open] = useState('')
  const [action, act] = useState<ActionMode>()
  const [toast, say] = useState('')
  const selectedRow = rows.find((r) => r.id === selected)
  const busy = rows.some((r) => r.loading)
  const wallet = s.wallet
  const signing = !isDemo && !!s.client && wallet?.kind === 'bls'
  const needsClock = (r: Row) =>
    !isDemo &&
    !!r.data &&
    mayAct(s, r.data, false) &&
    !r.loading &&
    !r.error &&
    (!r.pending || r.pending.until <= time)
  const needsBlock = rows.some(needsClock)
  const block = useBlockTime(n, needsBlock)
  // Keep the filter, row, and details on the same cutoff as the payment summary.
  function claimClock(row: Row) {
    if (!row.data || !needsClock(row)) return
    return {
      cutoff: block.timestamp === undefined ? undefined : claimTime(row.data, block.timestamp, time),
      error: block.error,
    }
  }
  const timeFor = (row: Row) => claimClock(row)?.cutoff ?? time
  const payments = availablePayments(rows, signing ? block.timestamp : time, time, !isDemo && !wallet)
  const selectedStreams =
    action?.kind === 'claimAll' ? action.claims : action && action.kind !== 'create' ? [action.row] : []
  const changed = selectedStreams.some((snapshot) => {
    const current = rows.find((r) => r.id === snapshot.id)
    return !current?.data || !!current.error || current.data.liveCoinId !== snapshot.data?.liveCoinId
  })
  useEffect(() => {
    const t = setInterval(() => setTime(now()), 1000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => say(''), 4200)
      return () => clearTimeout(t)
    }
  }, [toast])
  function refresh(ids?: string[]) {
    library.refresh(ids)
    names.refresh()
  }
  function reset() {
    show(null)
    open('')
    select('Active')
    search('')
    change('Streams')
  }
  function add(entries: Entry[]) {
    const count = library.add(entries)
    reset()
    say(
      count
        ? 'Saved ' + count + ' stream' + (count === 1 ? '' : 's') + '.'
        : 'Already saved. Refreshing history.',
    )
  }
  function importList() {
    if (isDemo) {
      demo([])
      reset()
    }
    show('import')
  }
  const filters = ['Active', ...(wallet || isDemo ? ['Incoming', 'Outgoing'] : []), 'Closed', 'All']
  const filtered = rows.filter((r) => {
    const d = r.data
    if (
      query &&
      ![
        r.label,
        r.id,
        d?.recipient,
        d?.clawback,
        d?.assetId,
        d?.assetId && display.catTitle(d.assetId),
        d && display.token(d),
      ].some((v) => v?.toLowerCase().includes(query.toLowerCase()))
    )
      return false
    if (filter === 'All') return true
    // Keep unresolved imports visible until their first successful lookup.
    if (!d) return filter === 'Active'
    if (filter === 'Active') {
      const state = status(d, timeFor(r))
      return state === 'Active' || state === 'Matured'
    }
    if (filter === 'Closed') return !d.remaining
    return filter === 'Incoming' ? hasRecipient(d.role) : canStop(d.role)
  })
  return (
    <>
      <header>
        <div className="shell top">
          <button className="brand" onClick={reset}>
            <img alt="" src="./icon.svg" />
            Streamkeeper
          </button>
          <nav>
            {(['Streams', 'Activity'] as const).map((k) => (
              <button
                key={k}
                className={tab === k ? 'current' : ''}
                aria-pressed={tab === k}
                onClick={() => change(k)}
              >
                {k === 'Streams' ? <Waves /> : <Activity />}
                {k}
              </button>
            ))}
            <GitHubLink area={tab} />
          </nav>
          <div className="tools">
            {!isDemo && (
              <button
                className="tool"
                onClick={() => show('backup')}
                title="Backup and restore"
                aria-label="Backup and restore"
              >
                <HardDriveDownload />
                <span>Backups</span>
              </button>
            )}
            <div className="network">
              <i />
              {wallet || isDemo ? (
                <span>{isDemo ? 'Demo' : networkName(n)}</span>
              ) : (
                <div className="select-wrap">
                  <select
                    aria-label="Network"
                    value={n}
                    onChange={(e) => switchNetwork(e.target.value as Network)}
                  >
                    <option value="mainnet">Mainnet</option>
                    <option value="testnet11">Testnet11</option>
                  </select>
                  <ChevronDown />
                </div>
              )}
            </div>
            <button
              className="icon wallet"
              onClick={() => show('about')}
              title="Wallet and network"
              aria-label="Wallet and network"
            >
              <Wallet />
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        {isDemo && (
          <div className="demo-bar">
            <span>Demo · Sample data only</span>
            <button
              onClick={() => {
                demo([])
                reset()
              }}
              className="link"
            >
              <ArrowLeft />
              Exit demo
            </button>
          </div>
        )}
        <ErrorLine area="Watchlist" error={library.error || library.updateError} />
        {tab === 'Activity' ? (
          <Ledger rows={rows} open={open} display={display} timeFor={timeFor} />
        ) : (
          <>
            {!selectedRow && !action && <ErrorLine area="Claim all" error={block.error || ''} />}
            <Hero
              display={display}
              rows={rows}
              network={n}
              payments={payments}
              incoming={signing || isDemo}
              unavailable={!!block.error}
              checking={busy || (needsBlock && !block.timestamp && !block.error)}
              claimAll={
                signing && rows.length ? () => act({ kind: 'claimAll', claims: payments }) : undefined
              }
              start={() => act({ kind: 'create' })}
              openImport={importList}
              tryDemo={() => demo(examples(n))}
            />
            {rows.length === 0 ? (
              <section className="empty-grid">
                <div className="panel pad">
                  <h2>Import existing streams</h2>
                  <ImportBox network={n} add={add} />
                </div>
                <aside className="panel pad">
                  <div className="aside-mark">
                    <History />
                  </div>
                  <h3>Moving from FireAcademy?</h3>
                  <p>
                    Copy your stream IDs or links from the old dashboard or streaming.kuhi.to. Paste them
                    here, one per line, to bring your history into Sage.
                  </p>
                  <p>Already have a saved list? Import the JSON file to restore it.</p>
                  <button className="link" onClick={() => show('backup')}>
                    <HardDriveDownload />
                    Backup and restore
                    <ChevronRight />
                  </button>
                </aside>
              </section>
            ) : (
              <section className="content">
                <div className="toolbar">
                  <h2>
                    Your streams{' '}
                    <span>
                      {filtered.length === rows.length
                        ? rows.length
                        : filtered.length + ' of ' + rows.length}
                    </span>
                  </h2>
                  <div className="buttons">
                    <label className="search">
                      <Search />
                      <input
                        aria-label="Find a stream"
                        type="search"
                        placeholder="Find a stream"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                      />
                    </label>
                    {!isDemo && (
                      <button
                        className="icon outline"
                        title="Refresh all"
                        aria-label="Refresh all"
                        onClick={() => refresh()}
                        disabled={busy}
                      >
                        <RefreshCw className={busy ? 'spin' : ''} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="filters">
                  {filters.map((f) => (
                    <button
                      aria-pressed={filter === f}
                      onClick={() => select(f)}
                      className={filter === f ? 'active' : ''}
                      key={f}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="panel list">
                  <div className="table-head">
                    <span>Stream</span>
                    <span>Status</span>
                    <span>Accrued / total</span>
                    <span>Estimated accrual</span>
                    <span />
                  </div>
                  {filtered.map((r) => (
                    <StreamRow
                      key={r.id}
                      r={r}
                      display={display}
                      time={timeFor(r)}
                      open={() => open(r.id)}
                    />
                  ))}
                  {!filtered.length && (
                    <div className="blank">
                      {filter === 'Active' && !query ? 'No active streams.' : 'No matching streams.'}{' '}
                      <button
                        className="link"
                        onClick={() => {
                          search('')
                          select('All')
                        }}
                      >
                        Show all streams
                      </button>
                    </div>
                  )}
                </div>
                {!isDemo && (
                  <small className="foot">
                    {busy
                      ? 'Checking Coinset…'
                      : 'Streams update automatically. Open a stream to check the claimable amount.'}
                  </small>
                )}
              </section>
            )}
          </>
        )}
      </main>
      {modal === 'import' && (
        <Modal title="Import streams" close={() => show(null)}>
          <ImportBox network={n} add={add} />
        </Modal>
      )}
      {modal === 'backup' && (
        <Backups network={n} entries={rows} openImport={importList} close={() => show(null)} />
      )}
      {modal === 'about' && (
        <Modal title="Wallet and network" close={() => show(null)}>
          <div className="stack">
            <h3>
              {wallet?.name || 'Browser preview'} · {networkName(n)}
            </h3>
            <p>
              {wallet
                ? 'Sage checks which receiving and clawback addresses you control. A stream sent without clawback may appear as Watching.'
                : 'You can import, track and back up streams here. Open the ZIP in Sage to create, claim or stop a stream. Export a backup to transfer your list between the browser and Sage.'}
            </p>
            <p>
              Coinset provides public chain records. Streamkeeper checks the stream puzzle and amounts
              locally. Data may lag the chain.
            </p>
            {wallet && !isDemo && (
              <div className="box">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={names.enabled}
                    disabled={names.pending}
                    aria-describedby="sage-names-help"
                    onChange={(e) => void names.toggle(e.target.checked)}
                  />
                  Use Sage token names
                </label>
                <small id="sage-names-help">
                  Sage’s <strong>Read transactions</strong> permission covers your full wallet history.
                  Streamkeeper looks up one transaction per token to get its name and ticker. If there’s
                  no match, it uses the bundled directory.
                </small>
                {names.pending && <small role="status">Checking permission in Sage…</small>}
                {names.enabled && (
                  <small>
                    Turning this off stops lookups. Revoke the permission in Sage to remove access.
                  </small>
                )}
                <ErrorLine area="Sage token names" error={names.error} />
              </div>
            )}
            <small>Streamkeeper v{version} · CHIP-0041</small>
          </div>
        </Modal>
      )}
      {selectedRow && (
        <Details
          claimClock={claimClock(selectedRow)}
          display={display}
          key={selected}
          row={selectedRow}
          time={time}
          session={s}
          demo={isDemo}
          close={() => open('')}
          rename={(label) => library.rename(selected, label)}
          remove={() => {
            library.remove(selected)
            open('')
          }}
          retry={() => refresh([selected])}
          act={(m) => {
            open('')
            act(m)
          }}
        />
      )}
      {action && (
        <Actions
          display={display}
          setDraft={names.setDraft}
          mode={action}
          session={isDemo ? { network: n } : s}
          close={() => act(undefined)}
          save={(e) => {
            library.add([e], false)
            reset()
          }}
          changed={changed}
          submitted={(built) => {
            if (built.kind === 'create') library.submitted('create', [{ id: built.id }])
            else
              library.submitted(
                built.kind === 'stop' ? 'stop' : 'claim',
                selectedStreams.map(({ id, data }) => ({ id, previous: data?.liveCoinId })),
              )
          }}
        />
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </>
  )
}

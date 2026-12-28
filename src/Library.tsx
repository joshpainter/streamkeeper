import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  ArrowUpFromLine,
  Check,
  Download,
  FileUp,
  FolderInput,
  PenLine,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import {
  accrued,
  backup,
  claimTime,
  cleanLabel,
  networkName,
  paid,
  pendingLabel,
  readEntries,
  scale,
  status,
  units,
  type Entry,
  type Network,
  type Row,
} from './model'
import { AssetDetails, CopyButton, date, Detail, ErrorLine, Fact, message, Modal } from './components'
import { transactionBlock } from './coinset'
import { mayAct, type Session } from './sage'
import type { TokenDisplay } from './tokens'
import type { ActionMode } from './Actions'

export function ImportBox({ network, add }: { network: Network; add: (entries: Entry[]) => void }) {
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const feedbackId = useId()
  const { entries, invalid } = useMemo(() => {
    if (!input.trim()) return { entries: [], invalid: '' }
    try {
      const entries = readEntries(input, network)
      return {
        entries,
        invalid: entries.length ? '' : 'No stream IDs found. Paste an ID or choose a backup.',
      }
    } catch (e) {
      return { entries: [], invalid: message(e) }
    }
  }, [input, network])
  const ready = entries.length > 0

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    try {
      add(entries)
      setInput('')
      setError('')
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <form className="import-form stack" onSubmit={submit}>
      <label>
        Stream IDs or links
        <textarea
          value={input}
          aria-invalid={!!invalid}
          aria-describedby={feedbackId}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setError('')
            setInput(e.target.value)
          }}
          rows={3}
          placeholder={
            (network === 'mainnet' ? 'stream1' : 'tstream1') +
            '…  Paste one or more IDs, links, or backup JSON'
          }
        />
      </label>
      <input
        hidden
        type="file"
        ref={picker}
        accept=".json,.txt"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setInput('')
          setError('')
          try {
            if (file.size > 256000) throw Error('Choose a file smaller than 256 KB.')
            const text = await file.text()
            if (!text.trim()) throw Error('This file contains no stream IDs.')
            setInput(text)
          } catch (e) {
            setError(message(e))
          }
        }}
      />
      <div id={feedbackId} className="import-feedback">
        {error || invalid ? (
          <ErrorLine area="Import streams" error={error || invalid} />
        ) : ready ? (
          <small role="status">
            <Check aria-hidden="true" />
            {entries.length === 1 ? '1 valid stream ID' : entries.length + ' valid stream IDs'}
          </small>
        ) : null}
      </div>
      <div className="buttons spaced">
        <button type="button" className="link" onClick={() => picker.current?.click()}>
          <FileUp />
          Choose file
        </button>
        <button type="submit" className="primary ready" disabled={!ready}>
          Import streams
          <ArrowRight />
        </button>
      </div>
      <small>
        IDs stay in this watchlist. Coinset receives coin IDs to load {networkName(network)} history.
        Labels stay on this device.
      </small>
    </form>
  )
}

export function Backups({
  network,
  entries,
  close,
  openImport,
}: {
  network: Network
  entries: Entry[]
  close: () => void
  openImport: () => void
}) {
  const text = backup(entries, network)
  return (
    <Modal title="Back up your streams" close={close}>
      <div className="stack">
        <p>
          Keep a copy of your {networkName(network)} IDs and labels outside this app. Clearing app data
          can erase this watchlist.
        </p>
        {!!entries.length && (
          <>
            <textarea
              rows={5}
              aria-label="Backup JSON"
              className="mono"
              value={text}
              onFocus={(e) => e.target.select()}
              readOnly
            />
            <div className="buttons">
              <CopyButton text value={text} label="Copy JSON" />
              <a
                className="primary grow"
                href={'data:application/json;charset=utf-8,' + encodeURIComponent(text)}
                download={
                  'streamkeeper-' + network + '-' + new Date().toISOString().slice(0, 10) + '.json'
                }
              >
                <Download />
                Download JSON
              </a>
            </div>
          </>
        )}
        <small>
          Backups are plain text and reveal the streams you follow. Copy the JSON if your wallet blocks
          downloads.
        </small>
        <button className="outline" onClick={openImport}>
          <FolderInput />
          Restore or merge a backup
        </button>
      </div>
    </Modal>
  )
}

// Only an open, claimable stream needs the network clock. A fresh check
// during transaction preparation remains authoritative.
function useBlockTime(network: Network, enabled: boolean) {
  const [state, setState] = useState<{ timestamp?: number; error?: string }>({})
  useEffect(() => {
    setState({})
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>
    async function update() {
      try {
        const { timestamp } = await transactionBlock(network, signal)
        if (!signal.aborted) setState({ timestamp })
      } catch (e) {
        if (!signal.aborted) setState({ error: message(e) })
      }
      if (!signal.aborted) timer = setTimeout(update, 30000)
    }
    void update()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [network, enabled])
  return enabled ? state : {}
}

interface DetailsProps {
  display: TokenDisplay
  row: Row
  session: Session
  time: number
  demo: boolean
  close: () => void
  rename: (label: string) => void
  remove: () => void
  retry: () => void
  act: (m: ActionMode) => void
}
export function Details({
  display,
  row,
  session: s,
  time,
  demo,
  close,
  rename,
  remove,
  retry,
  act,
}: DetailsProps) {
  const [editing, edit] = useState(false)
  const [label, setLabel] = useState(row.label)
  const [confirm, ask] = useState(false)
  const [error, setError] = useState('')
  const data = row.data
  const canClaim = !!data && !demo && mayAct(s, data, false)
  const confirming = !!row.pending && row.pending.until > time
  const checkTime = canClaim && !row.loading && !row.error && !confirming
  const block = useBlockTime(s.network, checkTime)
  const cutoff = data && block.timestamp ? claimTime(data, block.timestamp, time) : undefined
  const claimable = data ? accrued(data, cutoff ?? time) : 0n
  const { name, token, balance } = display
  const guarded = (fn: () => void) => {
    try {
      fn()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal title="Stream details" close={close}>
      <div className="stack">
        {editing ? (
          <form
            className="buttons"
            onSubmit={(e) => {
              e.preventDefault()
              guarded(() => {
                rename(cleanLabel(label))
                edit(false)
              })
            }}
          >
            <input
              autoFocus
              maxLength={64}
              aria-label="Stream name"
              placeholder="Stream name"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button className="primary">
              <Check />
              Save
            </button>
          </form>
        ) : (
          <div className="buttons">
            <h3 className="wrap">{name(row)}</h3>
            {!demo && (
              <button className="icon" aria-label="Edit stream name" onClick={() => edit(true)}>
                <PenLine />
              </button>
            )}
          </div>
        )}
        <ErrorLine area="Stream details" error={error || row.error || block.error || ''} />
        {row.pending && (
          <p className="note" role="status">
            {confirming
              ? pendingLabel(row.pending) + '. Checking for confirmation automatically.'
              : 'Confirmation is taking longer than expected. Check Sage before trying again.'}
          </p>
        )}
        {data && (
          <>
            <div className="box">
              <div className="fact">
                <span>{cutoff === undefined ? 'Estimated accrual' : 'Claimable now'}</span>
                <span className="status">{status(data, cutoff ?? time)}</span>
              </div>
              <h2>
                {units(claimable, scale(data))} {token(data)}
              </h2>
              {cutoff !== undefined && (
                <small>Through {date(cutoff, true)} · Based on the latest transaction block</small>
              )}
              {cutoff !== undefined && claimable === 0n && accrued(data, time) > 0n && (
                <small>
                  Waiting for a transaction block with a payable amount. Checking every 30 seconds.
                </small>
              )}
              {checkTime && !block.error && cutoff === undefined && (
                <small role="status">Checking block time…</small>
              )}
              <Fact label="Total">{balance(data, data.total)}</Fact>
              <Fact label="Paid out">{balance(data, paid(data))}</Fact>
              <Fact label="Still locked">{balance(data, data.remaining - claimable)}</Fact>
              {!!data.returned && <Fact label="Returned">{balance(data, data.returned)}</Fact>}
              <Fact label="Starts">{date(data.start, true)}</Fact>
              <Fact label="Scheduled end">{date(data.end, true)}</Fact>
            </div>
            {!demo && (
              <div className="buttons actions">
                {canClaim && (
                  <button
                    className="primary ready grow"
                    disabled={cutoff === undefined || claimable <= 0n}
                    onClick={() => act({ kind: 'claim', row })}
                  >
                    <ArrowUpFromLine />
                    Claim payment
                  </button>
                )}
                {mayAct(s, data, true) && time < data.end && (
                  <button
                    className="outline danger grow"
                    disabled={row.loading || !!row.error || confirming}
                    onClick={() => act({ kind: 'stop', row })}
                  >
                    Stop stream
                  </button>
                )}
              </div>
            )}
            {data.assetId && <AssetDetails id={data.assetId} display={display} />}
            <Detail title="Recipient" value={data.recipient} />
            {data.clawback ? (
              <Detail title="Clawback address" value={data.clawback} />
            ) : (
              <Fact label="Clawback">Disabled</Fact>
            )}
          </>
        )}
        <Detail title="Stream ID" value={row.id} />
        {data && (
          <>
            <h3>Payment history · {data.history.length}</h3>
            {data.history.length === 0 ? (
              <small>No payments yet.</small>
            ) : (
              <div className="history">
                {data.history
                  .slice()
                  .reverse()
                  .map((h) => (
                    <Fact key={h.coin} label={date(h.time, true)}>
                      {h.kind === 'clawback' ? 'Stop · ' : ''}
                      {balance(data, h.amount)}
                    </Fact>
                  ))}
              </div>
            )}
            {!demo && (
              <small>
                Stream history checked {date(data.checked, true)}.{' '}
                {canClaim
                  ? 'The amount is checked again before review.'
                  : 'Estimates use your device clock.'}
              </small>
            )}
          </>
        )}
        {!demo &&
          (confirm ? (
            <div className="stack">
              <p>
                Remove this stream from your device? Keep a copy of its ID. This leaves the on-chain
                stream unchanged.
              </p>
              <div className="buttons">
                <button className="outline" onClick={() => ask(false)}>
                  Cancel
                </button>
                <button className="outline danger" onClick={() => guarded(remove)}>
                  Remove from watchlist
                </button>
              </div>
            </div>
          ) : (
            <div className="buttons spaced">
              <button className="link danger" onClick={() => ask(true)}>
                <Trash2 />
                Remove
              </button>
              <button className="outline" disabled={row.loading} onClick={retry}>
                <RefreshCw className={row.loading ? 'spin' : ''} />
                Refresh
              </button>
            </div>
          ))}
      </div>
    </Modal>
  )
}

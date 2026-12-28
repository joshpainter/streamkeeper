import { formatSageError } from 'sage-app-sdk'
import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ShieldCheck,
  WalletMinimal,
} from 'lucide-react'
import {
  addressHash,
  addressPrefix,
  amount,
  bytes,
  cleanLabel,
  currency,
  hex,
  launchTimes,
  networkName,
  now,
  scale,
  units,
  type Entry,
  type Row,
} from './model'
import { assetKey, type TokenDisplay } from './tokens'
import { AssetPicker } from './AssetPicker'
import { useWalletCats } from './useWalletCats'
import { AssetDetails, date, Detail, ErrorLine, Fact, message, Modal } from './components'
import type { Session } from './sage'
import type { Prepared } from './transactions'
import { ClaimBreakdown } from './ClaimBreakdown'
import { StreamChanged, type Claim } from './claims'

export type ActionMode =
  { kind: 'create' } | { kind: 'claim' | 'stop'; row: Row } | { kind: 'claimAll'; claims: Claim[] }
function local(seconds: number) {
  const dt = new Date(seconds * 1000)
  return new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
function FormRate({
  qty,
  precision,
  duration,
  ticker,
}: {
  qty: string
  precision: number
  duration: number
  ticker: string
}) {
  if (!qty || !(duration > 0)) return null
  try {
    const total = amount(qty, precision)
    const interval = duration >= 86400 ? 86400 : duration >= 3600 ? 3600 : 60
    const rate = (total * BigInt(interval)) / BigInt(duration)
    const time = interval === 86400 ? 'day' : interval === 3600 ? 'hour' : 'minute'
    return (
      <div className="rate">
        <CalendarClock />
        <span>Average rate</span>
        <strong>
          {rate === 0n ? '<1 mojo' : units(rate, precision, 8) + ' ' + ticker} / {time}
        </strong>
      </div>
    )
  } catch {
    return null
  }
}

interface Props {
  mode: ActionMode
  display: TokenDisplay
  setDraft: (id: string) => void
  session: Session
  close: () => void
  save: (e: Entry) => void
  changed: boolean
  submitted: (built: Prepared) => void
}
export function Actions({
  mode,
  display,
  setDraft,
  session: s,
  close,
  save,
  changed: updated,
  submitted,
}: Props) {
  const { network } = s
  const symbol = currency(network)
  const row = 'row' in mode ? mode.row : undefined
  const data = row?.data
  const stop = mode.kind === 'stop'
  const enabled = !!s.client && s.wallet?.kind === 'bls'
  const [label, setLabel] = useState('')
  const [recipient, setRecipient] = useState('')
  const [choice, setChoice] = useState('base')
  const [manualId, setManualId] = useState('')
  const walletCats = useWalletCats(enabled && mode.kind === 'create' ? s : undefined)
  const picked = walletCats.items.find((item) => item.id === choice)
  const cat = choice !== 'base'
  // Retain the exact selected ID as a manual entry if wallet access is revoked.
  const asset = choice === 'cat' ? manualId : choice
  const [qty, setQty] = useState('')
  const [scheduled, setScheduled] = useState(false)
  const [start, setStart] = useState(() => local(now() + 3600))
  const [end, setEnd] = useState(() => local(now() + 30 * 86400))
  const [cancelable, setCancelable] = useState(true)
  const [fee, setFee] = useState('0')
  const [suggested, setSuggested] = useState(enabled)
  const [built, setBuilt] = useState<Prepared>()
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState(false)
  const [failure, setError] = useState('')
  const [stale, setStale] = useState(false)
  const changed = updated || stale
  const [attempted, setAttempted] = useState(false)
  const error =
    changed && !attempted
      ? 'Stream changed. Close this window and refresh your streams before continuing.'
      : failure
  const [confirm, setConfirm] = useState(false)
  const precision = data ? scale(data) : cat ? 3 : 12
  const title =
    mode.kind === 'create'
      ? 'New stream'
      : mode.kind === 'claimAll'
        ? 'Claim all'
        : stop
          ? 'Stop stream'
          : 'Claim payment'
  const basePayout =
    built?.kind === 'claimAll'
      ? built.claims.reduce((total, c) => (c.data.assetId ? total : total + c.payout), 0n)
      : built?.kind === 'claim' && !data?.assetId
        ? built.payout
        : 0n
  const previewStart = scheduled ? Date.parse(start) / 1000 : now()
  const to = Date.parse(end) / 1000
  const selectedAsset = data?.assetId ?? (cat ? asset.trim() : undefined)
  const draft = cat ? assetKey(asset) : ''
  const lookup = picked ? '' : draft
  useEffect(() => {
    setDraft(lookup)
    return () => setDraft('')
  }, [lookup, setDraft])
  const ticker =
    selectedAsset !== undefined
      ? (picked?.label?.ticker ?? display.catInfo(selectedAsset)?.ticker ?? 'CAT')
      : symbol

  async function prepare(event: FormEvent) {
    event.preventDefault()
    if (!enabled || busy || changed) return
    setError('')
    setBusy('Preparing review…')
    try {
      const networkFee = suggested ? ('suggested' as const) : amount(fee, 0, true)
      const tx = await import('./transactions')
      if (mode.kind === 'create') {
        const times = launchTimes(scheduled ? start : undefined, end)
        if (cat && !draft) throw Error('A CAT asset ID has 64 hexadecimal characters.')
        const plan = {
          network,
          recipient: addressHash(recipient, network),
          assetId: cat ? bytes(asset.trim(), 32) : undefined,
          ...times,
          amount: amount(qty, precision),
          fee: networkFee,
        }
        setBuilt(await tx.prepareLaunch(s, plan, cancelable))
      } else if (mode.kind === 'claimAll') {
        setBuilt(await tx.prepareClaims(s, mode.claims, networkFee))
      } else {
        setBuilt(await tx.preparePayment(s, mode.row.id, mode.row.data!, stop, networkFee))
      }
    } catch (e) {
      if (e instanceof StreamChanged) setStale(true)
      setError(message(e))
    } finally {
      setBusy('')
    }
  }

  async function send() {
    if (!built || busy || attempted || !confirm || changed) return
    setError('')
    setBusy('Waiting for Sage…')
    try {
      const tx = await import('./transactions')
      await tx.submit(s, built, () => {
        if (built.kind === 'create') save({ id: built.id, label: cleanLabel(label) })
        setAttempted(true)
      })
      setResult(true)
      submitted(built)
    } catch (e) {
      if (e instanceof StreamChanged) setStale(true)
      const early =
        (built.kind === 'claim' || built.kind === 'claimAll') &&
        /assert_?seconds_?absolute_?failed/i.test(formatSageError(e))
      setError(
        early
          ? 'The receiving node has not reached the claim time yet. Wait for the next transaction block, then refresh the stream and review a new claim.'
          : message(e),
      )
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal
      key={result ? 'sent' : built ? 'review' : 'form'}
      title={result ? 'Submitted to Sage' : built ? 'Review transaction' : title}
      close={close}
      locked={!!busy}
    >
      {built && result ? (
        <div className="stack">
          <div className="note">
            <CheckCircle2 />
            Streamkeeper will check for confirmation automatically while the app is open. You can close
            this dialog.
          </div>
          {built.kind === 'claimAll' ? (
            <p>
              {built.claims.length} payment{built.claims.length === 1 ? '' : 's'} submitted in one
              transaction.
            </p>
          ) : (
            <Detail title="Stream ID" value={built.id} />
          )}
          <button className="primary" onClick={close}>
            Done
          </button>
        </div>
      ) : built ? (
        <div className="stack">
          <div className="box">
            <Fact label="Action">{title}</Fact>
            <Fact label="Network">{networkName(network)}</Fact>
            {built.kind !== 'claimAll' && (
              <>
                <Fact label={row ? 'To recipient' : 'Total locked'}>
                  {units(built.payout, precision)} {ticker}
                </Fact>
                {stop && (
                  <Fact label="Returned to sender">
                    {units(built.returned, precision)} {ticker}
                  </Fact>
                )}
                <Fact label={row ? 'Paid through' : 'Starts'}>{date(built.time, true)}</Fact>
                {!row && <Fact label="Ends">{date(to, true)}</Fact>}
              </>
            )}
            <Fact label="Network fee">
              {units(built.fee, 12)} {symbol} ({String(built.fee)} {built.fee === 1n ? 'mojo' : 'mojos'})
            </Fact>
          </div>
          {built.kind === 'claimAll' && (
            <ClaimBreakdown claims={built.claims} display={display} review />
          )}
          {basePayout > 0n && built.fee >= basePayout && (
            <p className="note warning">
              The network fee is at least as much as the {symbol} payout. You can edit the fee or wait
              for more to accrue.
            </p>
          )}
          {built.feeSource === 'standard' && (
            <small>
              Suggested fee based on Coinset’s 5-minute estimate and this transaction’s cost.
              Confirmation time can vary.
            </small>
          )}
          {built.feeSource === 'minimum' && (
            <ErrorLine
              area="Network fee"
              role="status"
              error="Coinset’s estimate was unavailable. This fee uses the Chia SDK minimum rate. Confirmation may take longer."
            />
          )}
          {built.kind !== 'claimAll' && (
            <>
              {selectedAsset && (
                <AssetDetails
                  id={hex(bytes(selectedAsset, 32))}
                  display={display}
                  title={picked?.label?.title}
                />
              )}
              <Detail title="Recipient" value={data?.recipient ?? recipient.trim()} />
              {built.clawback || data?.clawback ? (
                <Detail title="Clawback address" value={built.clawback ?? data!.clawback!} />
              ) : (
                !row && (
                  <p className="note warning">
                    Clawback is off. You cannot recover the locked funds early.
                  </p>
                )
              )}
              <Detail title="Stream ID" value={built.id} />
            </>
          )}
          <label className="check">
            <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />I
            checked these terms and want to submit this {networkName(network)} transaction.
          </label>
          <ErrorLine area={title} error={error} />
          {attempted && !busy && (
            <p className="note warning">
              Check Sage for a pending transaction before trying again.{' '}
              {built.kind === 'create' && 'The stream ID is saved.'}
            </p>
          )}
          <div className="buttons">
            <button
              className="outline"
              disabled={!!busy || attempted}
              onClick={() => {
                setBuilt(undefined)
                setError('')
                setConfirm(false)
              }}
            >
              <ChevronLeft />
              Edit
            </button>
            <button
              className="primary grow"
              onClick={send}
              disabled={!confirm || !!busy || attempted || changed}
            >
              <ShieldCheck />
              {busy || 'Sign and submit in Sage'}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="stack"
          inert={!!busy}
          onSubmit={prepare}
          onChange={() => setError('')}
          onInvalid={(event) => {
            event.preventDefault()
            const field = event.target
            if (
              field instanceof HTMLInputElement &&
              field === event.currentTarget.querySelector(':invalid')
            ) {
              field.focus()
              setError(
                field.validity.patternMismatch
                  ? 'Enter the network fee in whole mojos.'
                  : 'Complete the required fields before reviewing the transaction.',
              )
            }
          }}
        >
          {mode.kind === 'claimAll' ? (
            <ClaimBreakdown claims={mode.claims} display={display} />
          ) : row && data ? (
            <>
              <h3 className="wrap">{display.name(row)}</h3>
              {data.assetId && <AssetDetails id={data.assetId} display={display} />}
              <Detail title="Recipient" value={data.recipient} />
              {stop && data.clawback && <Detail title="Clawback address" value={data.clawback} />}
              <Fact label="Remaining">{display.balance(data, data.remaining)}</Fact>
              <p className="note">
                {stop
                  ? 'The recipient gets the amount earned through the cutoff. The rest returns to the clawback address. We allow ten minutes for confirmation, or use the start time if later.'
                  : 'Streamkeeper checks the latest transaction block again before review. Once the stream matures, you can claim the full remaining balance.'}
              </p>
            </>
          ) : (
            <>
              <label>
                Stream name <span className="muted">Optional · saved locally</span>
                <input
                  maxLength={64}
                  placeholder="e.g. Development grant"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
              <label>
                Recipient
                <input
                  placeholder={addressPrefix(network) + '1…'}
                  autoComplete="off"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  required
                />
              </label>
              <AssetPicker
                symbol={symbol}
                value={picked?.id ?? (cat ? 'cat' : 'base')}
                onChange={setChoice}
                wallet={enabled ? walletCats : undefined}
              />
              {picked ? (
                <Detail title="CAT asset ID" value={picked.id} />
              ) : (
                cat && (
                  <label>
                    CAT asset ID
                    <input
                      required
                      autoComplete="off"
                      value={asset}
                      onChange={(e) => {
                        setChoice('cat')
                        setManualId(e.target.value)
                      }}
                      placeholder="64-character hex ID"
                    />
                    {draft && <small className="token-name">{display.catTitle(asset)}</small>}
                    <small>Standard CATs use three decimal places.</small>
                  </label>
                )
              )}
              <label>
                Total amount
                <input
                  aria-label="Total amount"
                  required
                  inputMode="decimal"
                  placeholder="0.00"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
                {picked && (
                  <small className="spendable">
                    Spendable · {units(picked.spendable, 3)} {ticker}
                  </small>
                )}
              </label>
              <div className="fields">
                <label>
                  Start
                  <select
                    value={scheduled ? 'later' : 'now'}
                    onChange={(e) => setScheduled(e.target.value === 'later')}
                  >
                    <option value="now">Start now</option>
                    <option value="later">Schedule</option>
                  </select>
                </label>
                <label>
                  End <span className="muted">Local time</span>
                  <input
                    required
                    type="datetime-local"
                    value={end}
                    onChange={(e) => setEnd(e.target.value)}
                  />
                </label>
              </div>
              {scheduled && (
                <label>
                  Start date and time
                  <input
                    required
                    type="datetime-local"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
              )}
              <FormRate qty={qty} precision={precision} duration={to - previewStart} ticker={ticker} />
              <label className="check">
                <input
                  type="checkbox"
                  checked={cancelable}
                  onChange={(e) => setCancelable(e.target.checked)}
                />
                <span>
                  Allow clawback
                  <small>
                    {cancelable
                      ? 'You can stop future payments. The recipient keeps the accrued amount.'
                      : 'You cannot cancel this stream once it is funded.'}
                  </small>
                </span>
              </label>
            </>
          )}
          <div className="fee-choice">
            {enabled && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={suggested}
                  disabled={!!busy}
                  onChange={(e) => setSuggested(e.target.checked)}
                />
                Use suggested fee
              </label>
            )}
            {suggested ? (
              <small>
                Uses Coinset’s 5-minute estimate or the Chia SDK minimum rate. You’ll see the exact{' '}
                {symbol} fee before signing.
              </small>
            ) : (
              <label>
                Network fee <span className="muted">in {symbol} mojos</span>
                <input
                  required
                  inputMode="numeric"
                  pattern="[0-9]+"
                  value={fee}
                  disabled={!!busy}
                  onChange={(e) => setFee(e.target.value)}
                />
              </label>
            )}
          </div>
          <ErrorLine area={title} error={error} />
          {enabled ? (
            <button className="primary" disabled={!!busy || changed}>
              {busy || 'Review in ' + networkName(network)}
              <ArrowRight />
            </button>
          ) : (
            <div className="note">
              <WalletMinimal />
              Preview only. Open Streamkeeper in a signing wallet in Sage to fund a stream.
            </div>
          )}
        </form>
      )}
    </Modal>
  )
}

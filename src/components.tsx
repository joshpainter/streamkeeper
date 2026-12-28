import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, Check, Copy, X } from 'lucide-react'
import { currency, short, scale, units, type Network, type Row, type Stream } from './model'

export const message = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'Request failed. Please try again.'
export const date = (seconds: number, long = false) =>
  new Date(seconds * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(long ? { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' } : {}),
  })
export const name = (s: Row) => s.label || short(s.id, 13)
export const token = (s: Stream, n: Network) => (s.assetId ? 'CAT' : currency(n))
export const balance = (s: Stream, value: bigint, n: Network, compact = false) =>
  units(value, scale(s), compact ? 6 : scale(s)) + ' ' + token(s, n)
export function ErrorLine({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      <AlertCircle size={16} />
      {error}
    </p>
  ) : null
}
export function Modal({
  title,
  close,
  children,
  locked = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
      onClick={(e) => {
        if (!locked && e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="modal">
        <div className="modal-head">
          <h2>{title}</h2>
          <button aria-label="Close" className="icon" disabled={locked} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function CopyButton({
  value,
  label = 'Copy',
  text = false,
}: {
  value: string
  label?: string
  text?: boolean
}) {
  const [copied, set] = useState(false)
  const [fallback, show] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      set(true)
      setTimeout(() => set(false), 1600)
    } catch {
      show(true)
    }
  }
  return (
    <>
      <button
        type="button"
        title={label}
        aria-label={label}
        className={text ? 'outline' : 'icon small'}
        onClick={() => void copy()}
      >
        {copied ? <Check /> : <Copy />}
        {text && (copied ? 'Copied' : label)}
      </button>
      {fallback && (
        <Modal title="Copy manually" close={() => show(false)}>
          <textarea
            aria-label="Copy manually"
            autoFocus
            readOnly
            onFocus={(e) => e.target.select()}
            value={value}
          />
        </Modal>
      )}
    </>
  )
}
export function Detail({ title, value }: { title: string; value: string }) {
  return (
    <div className="detail">
      <span>{title}</span>
      <div className="mono">
        {value}
        <CopyButton label={'Copy ' + title.toLowerCase()} value={value} />
      </div>
    </div>
  )
}
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  )
}

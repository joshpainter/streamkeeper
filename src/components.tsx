import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Bug, Check, Code2, Copy, ExternalLink, X } from 'lucide-react'
import { inSage, openInBrowser } from './sage'
import { issueUrl, repository, type ReportArea } from './project'
import type { TokenDisplay } from './tokens'

export const message = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'Request failed. Please try again.'
export const date = (seconds: number, long = false) =>
  new Date(seconds * 1000).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    ...(long ? { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short' } : {}),
  })
export function GitHubLink({ area, error }: { area?: ReportArea; error?: string }) {
  const [pending, setPending] = useState(false)
  const [manual, setManual] = useState('')
  const sage = inSage()
  const label = area ? 'Report a bug' : 'View code on GitHub'
  const props = {
    className: area ? 'report' : 'link source',
    'aria-label': label,
    title: area ? 'Review and submit a public issue on GitHub' : 'Open the Streamkeeper repository',
  }
  const content = (
    <>
      {area ? <Bug /> : <Code2 />}
      <span>{label}</span>
      {!area && <ExternalLink />}
    </>
  )
  const target = () => (area ? issueUrl(area, sage, error) : repository)
  if (!sage)
    return (
      <a {...props} href={target()} target="_blank" rel="noopener noreferrer">
        {content}
      </a>
    )

  async function open() {
    const url = target()
    setPending(true)
    try {
      if (!(await openInBrowser(url))) setManual(url)
    } catch {
      setManual(url)
    } finally {
      setPending(false)
    }
  }
  return (
    <>
      <button {...props} type="button" disabled={pending} onClick={() => void open()}>
        {content}
      </button>
      {manual &&
        createPortal(
          <Modal title={label} close={() => setManual('')}>
            <div className="stack">
              <p>
                {area
                  ? 'Copy this link into your browser to review and submit the public issue on GitHub. Keep wallet details private.'
                  : 'Copy this link into your browser to view the Streamkeeper repository.'}
              </p>
              <textarea
                aria-label="GitHub link"
                readOnly
                rows={3}
                onFocus={(e) => e.target.select()}
                value={manual}
              />
              <CopyButton label="Copy link" text value={manual} />
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}

export function ErrorLine({
  error,
  area,
  role = 'alert',
}: {
  error: string
  area: ReportArea
  role?: 'alert' | 'status'
}) {
  return error ? (
    <div className="error">
      <p role={role}>
        <AlertCircle size={16} />
        <span>{error}</span>
      </p>
      <GitHubLink area={area} error={error} />
    </div>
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
          <button type="button" aria-label="Close" className="icon" disabled={locked} onClick={close}>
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

export function AssetDetails({
  id,
  display,
  title,
}: {
  id: string
  display: TokenDisplay
  title?: string
}) {
  return (
    <>
      <Fact label="Token">{title ?? display.catTitle(id)}</Fact>
      <Detail title="CAT asset ID" value={id} />
    </>
  )
}

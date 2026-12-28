import { useCallback, useEffect, useRef, useState } from 'react'
import { backup, mergeEntries, now, readEntries, type Entry, type Row } from './model'
import { useStreamUpdates } from './useStreamUpdates'
import { loadStream, scope, type Session } from './sage'
import { message } from './components'

function initial(s: Session) {
  try {
    const text = localStorage.getItem(scope(s))
    return { entries: text ? readEntries(text, s.network) : [], error: '' }
  } catch {
    return {
      entries: [],
      error: 'Cannot read this watchlist. Existing data is preserved. Check storage before importing.',
    }
  }
}

export function useLibrary(session: Session) {
  const [saved] = useState(() => initial(session))
  const entries = useRef<Entry[]>(saved.entries)
  const [rows, setRows] = useState<Row[]>(saved.entries)
  const queue = useRef(new Set<string>())
  const running = useRef(new Map<string, AbortController>())
  const refresh = useCallback(
    (ids?: string[]) => {
      const active = running.current
      const waiting = queue.current
      const savedIds = new Set(entries.current.map((e) => e.id))
      for (const id of ids ?? savedIds) if (savedIds.has(id) && !active.has(id)) waiting.add(id)
      const pending = new Set(waiting)
      setRows((rows) => rows.map((r) => (pending.has(r.id) ? { ...r, loading: true } : r)))
      function drain() {
        while (active.size < 3 && waiting.size) {
          const id = waiting.values().next().value!
          waiting.delete(id)
          const controller = new AbortController()
          active.set(id, controller)
          const update = (patch: Partial<Row>) => {
            if (controller.signal.aborted) return
            setRows((rows) =>
              rows.map((r) => {
                if (r.id !== id) return r
                // A manual refresh before confirmation must not clear a pending claim.
                const advanced = patch.data && (!r.data || patch.data.liveCoinId !== r.data.liveCoinId)
                return { ...r, ...patch, loading: false, pending: advanced ? undefined : r.pending }
              }),
            )
          }
          void loadStream(session, id, controller.signal)
            .then((data) => update({ data, error: undefined }))
            .catch((e) => update({ error: message(e) }))
            .finally(() => {
              if (active.get(id) === controller) active.delete(id)
              drain()
            })
        }
      }
      drain()
    },
    [session],
  )

  useEffect(() => {
    const active = running.current
    const waiting = queue.current
    refresh()
    return () => {
      waiting.clear()
      for (const c of active.values()) c.abort()
      active.clear()
    }
  }, [refresh])

  const updateError = useStreamUpdates(session.network, rows, refresh)
  function submitted(kind: 'create' | 'claim' | 'stop', streams: { id: string; previous?: string }[]) {
    const pending = { kind, until: now() + 600 }
    const expected = new Map(streams.map(({ id, previous }) => [id, previous]))
    setRows((rows) =>
      rows.map((row) =>
        expected.has(row.id) && row.data?.liveCoinId === expected.get(row.id)
          ? { ...row, pending }
          : row,
      ),
    )
  }

  function store(next: Entry[]) {
    if (saved.error) throw Error(saved.error)
    try {
      localStorage.setItem(scope(session), backup(next, session.network))
    } catch {
      throw Error('Could not save this watchlist. Check available storage.')
    }
    entries.current = next
    setRows((before) => next.map((e) => ({ ...before.find((r) => r.id === e.id), ...e })))
  }
  function add(items: Entry[], load = true) {
    const combined = mergeEntries(entries.current, items)
    const count = combined.length - entries.current.length
    store(combined)
    if (load) refresh(items.map((e) => e.id))
    return count
  }
  function remove(id: string) {
    store(entries.current.filter((r) => r.id !== id))
    queue.current.delete(id)
    running.current.get(id)?.abort()
    running.current.delete(id)
  }
  function rename(id: string, label: string) {
    store(entries.current.map((r) => (r.id === id ? { ...r, label } : r)))
  }
  return { rows, error: saved.error, updateError, add, rename, remove, refresh, submitted }
}

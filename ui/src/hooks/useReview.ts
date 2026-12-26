import { useCallback, useEffect, useRef, useState } from 'react'
import { castKey, type Edit, type Log } from '@lib/recording/review.ts'

export interface Recording {
  name: string
  hits: number
  party: (string | null)[]
  doubts: number
  edits: number
}
/** The parts of log.json only the page needs. */
export type ReviewLog = Log & {
  meta?: { width: number; height: number; panel: [x: number, y: number, w: number, pitch: number]; rows: number }
}
export type SaveState = { state: 'idle' | 'saving' | 'saved' } | { state: 'error'; error: string }

async function json(url: string, init?: RequestInit) {
  const res = await fetch(url, init)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? String(res.status))
  return body
}

export function useRecordings() {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; list: Recording[] }>({
    status: 'loading',
    list: [],
  })
  const load = useCallback(() => {
    json('/recordings.json').then(
      (list) => setState({ status: 'ready', list }),
      () => setState({ status: 'error', list: [] }),
    )
  }, [])
  useEffect(load, [load])
  const reload = () => {
    setState({ status: 'loading', list: [] })
    load()
  }
  return { ...state, reload }
}

/** Two edits about the same reading: the later one replaces the earlier one. */
const about = (e: Edit) =>
  e.kind === 'hit'
    ? JSON.stringify(['hit', e.key.time, e.key.name, e.key.damage, e.key.nth])
    : e.kind === 'cast'
      ? JSON.stringify(['cast', castKey(e.key)])
      : e.kind === 'skip'
        ? JSON.stringify(['skip', e.key.name, e.key.from])
        : null

/** One recording and its corrections. Every change is saved at once. */
export function useReview(name: string | null) {
  const [data, setData] = useState<{ name: string; log: ReviewLog; path: string } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [edits, setEdits] = useState<Edit[]>([])
  const [save, setSave] = useState<SaveState>({ state: 'idle' })
  // Saves run one after another, and only the newest state is worth sending.
  const queue = useRef<{ url: string; body: string } | null>(null)
  const busy = useRef(false)

  const send = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    while (queue.current) {
      const next = queue.current
      queue.current = null
      setSave({ state: 'saving' })
      try {
        await json(next.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: next.body })
        setSave({ state: 'saved' })
      } catch (e) {
        queue.current ??= next
        setSave({ state: 'error', error: e.message })
        break
      }
    }
    busy.current = false
  }, [])

  useEffect(() => {
    if (!name) return
    let current = true
    json('/recordings/log.json?name=' + encodeURIComponent(name)).then(
      ({ log, path, edits }) => {
        if (!current) return
        setData({ name, log, path })
        setFailed(null)
        setEdits(edits)
        setSave({ state: 'idle' })
      },
      () => current && setFailed(name),
    )
    return () => {
      current = false
    }
  }, [name])

  const change = (next: Edit[]): Edit[] => {
    setEdits(next)
    queue.current = {
      url: '/recordings/review?name=' + encodeURIComponent(data.name),
      body: JSON.stringify({ version: 1, run: data.log.run, edits: next }),
    }
    void send()
    return next
  }
  return {
    data: data?.name === name ? data : null,
    failed: name !== null && failed === name,
    edits,
    save,
    retry: send,
    /** Add an edit and return the new list. `old` is the hand-made hit or cast it replaces. */
    put(edit: Edit, old?: Edit) {
      const same = about(edit)
      const at = edits.findIndex((e) => e === old || (same !== null && about(e) === same))
      return change(at < 0 ? [...edits, edit] : edits.with(at, edit))
    },
    drop(edit: Edit) {
      change(edits.filter((e) => e !== edit))
    },
  }
}

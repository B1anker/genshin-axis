import { useCallback, useEffect, useRef, useState } from 'react'
import { describeClip, type Clip, type ClipInfo, type Labels, type ExportCounts } from '@lib/recording/annotation.ts'

type Session = { clip: Clip; labels: Labels }
const storageKey = 'axis.obs.clip'

function lastClip() {
  try {
    return localStorage.getItem(storageKey)
  } catch {
    return null
  }
}

async function request<T>(route: string, body?: unknown): Promise<T> {
  const response = await fetch(
    '/annotations' + route,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  )
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

async function loadSession(id?: string) {
  const catalog = await request<ClipInfo[]>('')
  const selected = catalog.find((c) => c.id === id)?.id ?? catalog[0]?.id
  const next = selected ? await request<Session>('/clip/' + selected) : undefined
  return { catalog, next }
}

export function useAnnotations(initialClip?: string) {
  const [generation, setGeneration] = useState(0)
  const [list, setList] = useState<ClipInfo[]>([])
  const [session, setSession] = useState<Session>()
  const [busy, setBusy] = useState('loading')
  const [error, setError] = useState('')
  const [result, setResult] = useState<ExportCounts>()
  const lock = useRef(false)
  const run = async (task: string, work: () => Promise<void>) => {
    if (lock.current) return false
    lock.current = true
    setBusy(task)
    setError('')
    try {
      await work()
      return true
    } catch (e) {
      setError(e.message === '409' ? 'stale' : e.message === '400' ? 'invalid' : task + 'Error')
      return false
    } finally {
      lock.current = false
      setBusy('')
    }
  }
  const activate = useCallback(({ catalog, next }: Awaited<ReturnType<typeof loadSession>>) => {
    setList(catalog)
    setSession(next)
    setResult(undefined)
    setGeneration((n) => n + 1)
    try {
      if (next) localStorage.setItem(storageKey, next.clip.id)
    } catch {
      /* Storage may be disabled. */
    }
  }, [])
  const open = (id?: string) => run('loading', () => loadSession(id).then(activate))
  useEffect(() => {
    let cancelled = false
    loadSession(initialClip ?? lastClip())
      .then((data) => {
        if (!cancelled) activate(data)
      })
      .catch(() => {
        if (!cancelled) setError('loadingError')
      })
      .finally(() => {
        if (!cancelled) setBusy('')
      })
    return () => {
      cancelled = true
    }
  }, [activate, initialClip])
  const save = (labels: Labels) =>
    run('saving', async () => {
      const clip = session.clip
      const saved = await request<Labels>('/clip/' + clip.id, labels)
      setSession({ clip, labels: saved })
      setList((prev) => prev.map((row) => (row.id === clip.id ? describeClip(clip, saved) : row)))
      setResult(undefined)
    })
  const pack = () =>
    run('packing', async () => {
      setResult(undefined)
      setResult(await request<ExportCounts>('/export', {}))
    })
  return { list, session, generation, busy, error, result, open, save, pack }
}

import { useEffect, useRef, useState } from 'react'
import type { EngineClient } from '@/engine/client'

/**
 * In-combat stat panels for the current team. WASM remains cold until the
 * first request; from then on the panels follow every gear change.
 */
export function usePanels(client: EngineClient, state: any, onError: () => void) {
  const [requested, setRequested] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [panels, setPanels] = useState({ status: 'idle', panels: null, error: '' })
  const teamKey = JSON.stringify(state.team)
  const latest = useRef({ state, onError })
  latest.current = { state, onError }

  useEffect(() => {
    if (!requested) return
    const ctrl = new AbortController()
    setPanels((prev) => ({ ...prev, status: 'loading', error: '' }))
    client.panel(latest.current.state, ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) setPanels({ status: 'ready', panels: data.characters, error: '' })
      },
      (e) => {
        if (ctrl.signal.aborted) return
        latest.current.onError()
        setPanels((prev) => ({ ...prev, status: 'error', error: e.message }))
      },
    )
    return () => ctrl.abort()
  }, [client, requested, teamKey, refresh])

  return {
    ...panels,
    request: () => setRequested(true),
    retry() {
      setRequested(true)
      setRefresh((n) => n + 1)
    },
  }
}

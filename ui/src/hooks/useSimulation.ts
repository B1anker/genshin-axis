import { useEffect, useRef, useState } from 'react'
import type { EngineClient } from '@/engine/client'
import { isLastSimCompatible, simulationVersion } from '@/lib/results'
import { readSession, writeSession } from '@/lib/storage'

type Status = 'idle' | 'running' | 'dirty' | 'error'

interface Options {
  client: EngineClient
  state: any
  /** Characters behind a team, kept with its result so a stale report stays readable. */
  membersOf: (state: any) => any[]
  buildId: string
  /** Shown until the engine reports its first stage. */
  startLabel: string
  /** What to do on load without a result from this tab. */
  onLoad: 'run' | 'wait' | 'outdated'
}

export function useSimulation({ client, state, membersOf, buildId, startLabel, onLoad }: Options) {
  const [pack, setPack] = useState<{ result: any; members: any[]; stateKey: string } | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<any>(null)
  const current = useRef<AbortController | null>(null)
  const stateKey = JSON.stringify(state)

  function abort() {
    current.current?.abort()
    current.current = null
    setProgress(null)
  }

  async function run(target: any) {
    current.current?.abort()
    const ctrl = (current.current = new AbortController())
    setStatus('running')
    setError('')
    setProgress({ stage: 'start', label: startLabel, done: 0, total: 1, bestDps: null, elapsedMs: 0 })
    const key = JSON.stringify(target)
    try {
      const result = await client.simulate(target, ctrl.signal, (ev) => {
        if (!ctrl.signal.aborted) setProgress(ev)
      })
      if (ctrl.signal.aborted) return
      setPack({ result, members: membersOf(target), stateKey: key })
      setStatus('idle')
      setProgress(null)
      // Only spares a rerun after a reload, so running out of quota is fine.
      writeSession('lastSim', {
        version: simulationVersion,
        buildId: result.buildId ?? buildId,
        engineId: result.engineId ?? 'axis',
        stateKey: key,
        result,
      })
    } catch (e) {
      if (ctrl.signal.aborted) return
      setStatus('error')
      setError(e.message)
      setProgress(null)
    } finally {
      if (current.current === ctrl) current.current = null
    }
  }

  // Restore this tab's result if it matches. A heavy search never starts by itself.
  useEffect(() => {
    const cached = readSession('lastSim', null)
    if (isLastSimCompatible(cached, stateKey, buildId)) {
      setPack({ result: cached.result, members: membersOf(state), stateKey })
    } else if (onLoad === 'outdated') setStatus('dirty')
    else if (onLoad === 'run') run(state)
    return () => current.current?.abort()
  }, [])

  return {
    result: pack?.result ?? null,
    members: pack?.members ?? membersOf(state),
    status,
    error,
    progress,
    isStale: !!pack && (status === 'dirty' || pack.stateKey !== stateKey),
    run,
    /** The team changed: stop, and mark what is on screen as out of date. */
    invalidate() {
      abort()
      setStatus('dirty')
      setError('')
    },
    /** Returns false if nothing was running. */
    cancel() {
      if (!current.current) return false
      abort()
      setStatus(pack && pack.stateKey !== stateKey ? 'dirty' : 'idle')
      return true
    },
  }
}

export type Simulation = ReturnType<typeof useSimulation>

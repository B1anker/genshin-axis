import { useEffect, useRef, useState } from 'react'
import type { CompareSnapshot } from '@lib/compare.ts'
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
  /** A search has just finished. */
  onSearched: () => void
}

const retestIterations = 160

/** Whether a result was computed for exactly this team and these settings. */
export const isResultOf = (pack: { stateKey: string } | null, state: any) =>
  !!pack && pack.stateKey === JSON.stringify(state)

export function useSimulation(options: Options) {
  const { client, state, membersOf, buildId, startLabel, onLoad, onSearched } = options
  const [pack, setPack] = useState<{ result: any; members: any[]; stateKey: string } | null>(null)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<any>(null)
  const [retesting, setRetesting] = useState(false)
  const current = useRef<AbortController | null>(null)
  const stateKey = JSON.stringify(state)

  function abort() {
    current.current?.abort()
    current.current = null
    setProgress(null)
  }

  /** Runs one task at a time: a new one cancels the last. Returns undefined if it was cancelled or failed. */
  async function only<T>(task: (signal: AbortSignal) => Promise<T>) {
    current.current?.abort()
    const ctrl = (current.current = new AbortController())
    setError('')
    try {
      const value = await task(ctrl.signal)
      if (!ctrl.signal.aborted) return value
    } catch (e) {
      if (ctrl.signal.aborted) return
      setStatus('error')
      setError(e.message)
      setProgress(null)
    } finally {
      if (current.current === ctrl) current.current = null
    }
  }

  /** Puts a result on screen as that of `target`. */
  function show(result: any, target: any) {
    setPack({ result, members: membersOf(target), stateKey: JSON.stringify(target) })
    setStatus('idle')
    setError('')
    setProgress(null)
  }

  function begin(stage: string, label: string) {
    setStatus('running')
    setProgress({ stage, label, done: 0, total: 1, bestDps: null, elapsedMs: 0 })
  }

  async function run(target: any) {
    begin('start', startLabel)
    const result = await only((signal) =>
      client.simulate(target, signal, (ev) => {
        if (!signal.aborted) setProgress(ev)
      }),
    )
    if (!result) return
    show(result, target)
    onSearched()
    // Only spares a rerun after a reload, so running out of quota is fine.
    writeSession('lastSim', {
      version: simulationVersion,
      buildId: result.buildId ?? buildId,
      engineId: result.engineId ?? 'axis',
      stateKey: JSON.stringify(target),
      result,
    })
  }

  /** Runs `target` with the baseline's own script and seed, so only the builds differ. Returns whether it finished. */
  async function runScriptOf(baseline: CompareSnapshot, target: any, label: string) {
    begin('evaluate', label)
    const { script, driver, rotationTitle: title, firstSeed } = baseline
    const iterations = Math.min(160, Math.max(target.iterations ?? 48, baseline.iterations ?? 0))
    const input = { ...target, iterations, ...(firstSeed != null ? { firstSeed } : {}) }
    const result = await only((signal) => client.evaluate({ input, script, driver, title, verified: true }, signal))
    if (result) show(result, target)
    return !!result
  }

  /**
   * Repeats both final scripts with fresh seeds. A search reports the best of
   * many candidates, which flatters it. Returns the baseline's new result.
   */
  async function retest(baseline: CompareSnapshot) {
    const { script, driver, title, order } = pack.result.best
    const input = (team: any) => {
      const { firstSeed: _firstSeed, ...rest } = team
      return { ...rest, iterations: retestIterations }
    }
    setRetesting(true)
    const results = await only((signal) =>
      Promise.all([
        client.evaluate(
          {
            input: input(baseline.state),
            script: baseline.script,
            driver: baseline.driver,
            title: baseline.rotationTitle,
            verified: true,
          },
          signal,
        ),
        client.evaluate({ input: input(state), script, driver, title, order, verified: true }, signal),
      ]),
    )
    setRetesting(false)
    if (!results) return
    const [before, after] = results
    show({ ...after, fixedScript: pack.result.fixedScript }, state)
    return before
  }

  // Restore this tab's result if it matches. A heavy search never starts by itself.
  useEffect(() => {
    const cached = readSession('lastSim', null)
    if (isLastSimCompatible(cached, stateKey, buildId)) show(cached.result, state)
    else if (onLoad === 'outdated') setStatus('dirty')
    else if (onLoad === 'run') run(state)
    return () => current.current?.abort()
  }, [])

  return {
    result: pack?.result ?? null,
    members: pack?.members ?? membersOf(state),
    status,
    error,
    progress,
    retesting,
    isStale: !!pack && pack.stateKey !== stateKey,
    run,
    runScriptOf,
    retest,
    show(result: any, target: any) {
      abort()
      show(result, target)
    },
    /**
     * The team changed to `next`: stop, and mark what is on screen as out of
     * date unless it is the result of that very team. Returns whether a
     * running task was cancelled.
     */
    invalidate(next: any) {
      const cancelled = !!current.current
      abort()
      setStatus(isResultOf(pack, next) ? 'idle' : 'dirty')
      setError('')
      return cancelled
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

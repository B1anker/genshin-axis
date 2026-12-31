import { useEffect, useRef, useState } from 'react'
import { buildBaselineRotationRequest, type CompareSnapshot } from '@lib/compare.ts'
import { freshSeedAvoiding } from '@lib/simulation/seed.ts'
import type { EngineClient } from '@/engine/client'
import { isLastSimCompatible, simulationVersion } from '@/lib/results'
import { readSession, writeSession } from '@/lib/storage'
import type { TeamState } from '@shared/team/settings.ts'

type Status = 'idle' | 'running' | 'dirty' | 'error'

interface Options {
  client: EngineClient
  state: any
  baseline?: CompareSnapshot | null
  /** Characters behind a team, kept with its result so a stale report stays readable. */
  membersOf: (state: any) => any[]
  buildId: string
  /** Shown until the engine reports its first stage. */
  startLabel: string
  /** What to do on load without a result from this tab. */
  onLoad: 'run' | 'wait' | 'outdated'
}

const retestIterations = 160

interface RunResult {
  result: any
  members: any[]
  stateKey: string
  state: TeamState
}

/** Only successful runs enter this pair. Repeating B shouldn't displace A. */
export function rememberRun(current: RunResult | null, previous: RunResult | null, next: RunResult, buildId: string) {
  const candidate = current?.stateKey === next.stateKey ? previous : current
  const compatible =
    candidate &&
    buildId &&
    candidate.result.buildId === buildId &&
    next.result.buildId === buildId &&
    candidate.result.engineId === 'axis' &&
    next.result.engineId === 'axis'
  return { pack: next, previous: compatible ? candidate : null }
}

/** Whether a result was computed for exactly this team and these settings. */
export const isResultOf = (pack: { stateKey: string } | null, state: any) =>
  !!pack && pack.stateKey === JSON.stringify(state)

/** Reserved seed intervals to avoid when drawing a fresh paired 160-trial verification seed. */
function reservedSeedRanges(baseline: CompareSnapshot, currentResult: any) {
  const ranges: { start: number | string; count: number }[] = []
  const add = (start: number | string | undefined, count: number | undefined) => {
    if (start != null && Number.isFinite(count) && (count ?? 0) > 0) ranges.push({ start, count: count! })
  }
  add(baseline.firstSeed, (baseline.iterations ?? 48) + 5)
  add(baseline.evalSeed, baseline.retestIterations ?? baseline.iterations ?? 160)
  const opt = currentResult?.optimization
  add(opt?.firstSeed, (opt?.searchIterations ?? currentResult?.best?.iterations ?? 48) + 5)
  add(opt?.evalSeed, opt?.retestIterations ?? currentResult?.best?.iterations ?? 160)
  return ranges
}

/** Builds paired 160-trial retest requests sharing one fresh seed outside all prior search/retest ranges. */
export function buildPairedRetestRequests(baseline: CompareSnapshot, currentState: any, currentResult: any) {
  const { script, driver, title, order } = currentResult.best
  const verifySeed = freshSeedAvoiding(retestIterations, reservedSeedRanges(baseline, currentResult))
  const input = (team: any) => {
    const { firstSeed: _firstSeed, baselineRotation: _baselineRotation, ...rest } = team
    return { ...rest, iterations: retestIterations, firstSeed: verifySeed }
  }
  const existingFixed =
    currentResult.fixed && baseline.script && currentResult.fixed.baselineScript === baseline.script.trim()
      ? currentResult.fixed
      : null
  const needsSeparateFixed = Boolean(existingFixed && !existingFixed.sameAsBest && existingFixed.script)
  return {
    verifySeed,
    existingFixed,
    needsSeparateFixed,
    beforeRequest: {
      input: input(baseline.state),
      script: baseline.script,
      driver: baseline.driver,
      order: baseline.order,
      title: baseline.rotationTitle,
      verified: true,
    },
    afterRequest: {
      input: input(currentState),
      script,
      driver,
      title,
      order,
      verified: true,
    },
    fixedRequest: needsSeparateFixed
      ? {
          input: input(currentState),
          script: existingFixed.script,
          driver: existingFixed.driver,
          order: existingFixed.order,
          title: existingFixed.title,
          verified: true,
        }
      : null,
  }
}

export function useSimulation(options: Options) {
  const { client, state, baseline = null, membersOf, buildId, startLabel, onLoad } = options
  const [{ pack, previous }, setRuns] = useState<{ pack: RunResult | null; previous: RunResult | null }>({
    pack: null,
    previous: null,
  })
  const [comparisonDismissed, setComparisonDismissed] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [autoRun, setAutoRun] = useState(false)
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

  /** Keep B in sync with the saved baseline after a fixed run or paired retest, including on reload. */
  function show(result: any, target: any, restored = false) {
    const targetKey = JSON.stringify(target)
    const next = { result, state: target, members: membersOf(target), stateKey: targetKey }
    if (targetKey !== pack?.stateKey) setComparisonDismissed(false)
    setRuns((runs) => rememberRun(runs.pack, runs.previous, next, buildId))
    setStatus('idle')
    setError('')
    setProgress(null)
    if (restored) return
    const saved = writeSession('lastSim', {
      version: simulationVersion,
      buildId: result.buildId ?? buildId,
      engineId: result.engineId ?? 'axis',
      stateKey: targetKey,
      result,
    })
    // A previous run for the same team could otherwise return alongside the new A.
    if (!saved) writeSession('lastSim', null)
  }

  function begin(stage: string, label: string) {
    setStatus('running')
    setProgress({ stage, label, done: 0, total: 1, bestDps: null, elapsedMs: 0 })
  }

  async function run(target: any, baselineOverride?: CompareSnapshot | null, opts?: { auto?: boolean }) {
    setAutoRun(Boolean(opts?.auto))
    begin('start', startLabel)
    const activeBaseline = baselineOverride !== undefined ? baselineOverride : baseline
    const baselineRotation = buildBaselineRotationRequest(activeBaseline, target, buildId)
    const payload = baselineRotation ? { ...target, baselineRotation } : target
    const result = await only((signal) =>
      client.simulate(payload, signal, (ev) => {
        if (signal.aborted) return
        // Events can share a render, so every measured rotation is collected here.
        setProgress((prev) => ({ ...ev, trials: ev.trial ? [...(prev?.trials ?? []), ev.trial] : prev?.trials }))
      }),
    )
    if (!result) return
    show(result, target)
  }

  /** Runs `target` with the baseline's own script and seed, so only the builds differ. Returns whether it finished. */
  async function runScriptOf(baseline: CompareSnapshot, target: any, label: string) {
    setAutoRun(false)
    begin('evaluate', label)
    const { script, driver, order, rotationTitle: title } = baseline
    const sharedSeed = baseline.evalSeed ?? baseline.firstSeed
    const iterations = Math.min(160, Math.max(target.iterations ?? 48, baseline.iterations ?? 0))
    const input = { ...target, iterations, ...(sharedSeed != null ? { firstSeed: sharedSeed } : {}) }
    const result = await only((signal) =>
      client.evaluate({ input, script, driver, order, title, verified: true }, signal),
    )
    if (result) show(result, target)
    return !!result
  }

  /**
   * Repeats both final scripts with one shared fresh seed (CRN paired 160-trial
   * verification). If a dual-metric `fixed` rotation is also present and differs
   * from `best`, re-evaluates it on the same seed so both metrics stay aligned.
   */
  async function retest(baseline: CompareSnapshot) {
    const { verifySeed, existingFixed, needsSeparateFixed, beforeRequest, afterRequest, fixedRequest } =
      buildPairedRetestRequests(baseline, state, pack.result)
    setRetesting(true)
    const results = await only((signal) => {
      const tasks: Promise<any>[] = [client.evaluate(beforeRequest, signal), client.evaluate(afterRequest, signal)]
      if (fixedRequest) tasks.push(client.evaluate(fixedRequest, signal))
      return Promise.all(tasks)
    })
    setRetesting(false)
    if (!results) return
    const [before, after, fixedAfter] = results
    let updatedFixed: any
    if (existingFixed) {
      if (needsSeparateFixed && fixedAfter) {
        updatedFixed = {
          ...fixedAfter.best,
          config: fixedAfter.config,
          sample: fixedAfter.sample,
          baselineScript: existingFixed.baselineScript,
          sameAsBest: false,
          ...(existingFixed.sanitized ? { sanitized: existingFixed.sanitized } : {}),
          evalSeed: String(verifySeed),
          reusedEvalSeed: true,
        }
      } else {
        updatedFixed = {
          ...after.best,
          config: after.config,
          sample: after.sample,
          baselineScript: existingFixed.baselineScript,
          sameAsBest: true,
          ...(existingFixed.sanitized ? { sanitized: existingFixed.sanitized } : {}),
          evalSeed: String(verifySeed),
          reusedEvalSeed: true,
        }
      }
    }
    show(
      {
        ...after,
        fixedScript: pack.result.fixedScript,
        ...(updatedFixed ? { fixed: updatedFixed } : {}),
      },
      state,
    )
    return before
  }

  // Restore this tab's result if it matches. A heavy search never starts by itself.
  useEffect(() => {
    const cached = readSession('lastSim', null)
    if (isLastSimCompatible(cached, stateKey, buildId)) show(cached.result, state, true)
    else if (onLoad === 'outdated') setStatus('dirty')
    else if (onLoad === 'run') run(state, undefined, { auto: true })
    return () => current.current?.abort()
  }, [])

  return {
    previous: comparisonDismissed ? null : previous,
    dismissComparison: () => setComparisonDismissed(true),
    result: pack?.result ?? null,
    resultState: pack?.state ?? null,
    members: pack?.members ?? membersOf(state),
    status,
    autoRun,
    error,
    progress,
    retesting,
    isStale: !!pack && pack.stateKey !== stateKey,
    run,
    runScriptOf,
    retest,
    /**
     * The team changed to `next`: stop, and mark what is on screen as out of
     * date unless it is the result of that very team. Returns whether a
     * running task was cancelled.
     */
    invalidate(next: any, restorePrevious = false) {
      const cancelled = !!current.current
      abort()
      if (restorePrevious && isResultOf(previous, next)) show(previous.result, next)
      else setStatus(isResultOf(pack, next) ? 'idle' : 'dirty')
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

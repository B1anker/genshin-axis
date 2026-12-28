import { simulateWith, type SimulationRunner, type SimulationRuntime } from './runtime.ts'
import { summary } from './summary.ts'

export type SearchProgress = {
  stage: string
  label: string
  done: number
  total: number
  bestDps: number | null
  elapsedMs: number
  /** The rotation that was just measured, if this event reports one. */
  trial?: { driver: string; dps: number }
}

type EvaluatorOptions = {
  runtime: SimulationRuntime
  /** Each runner takes one candidate at a time, which bounds process and core usage. */
  runners: SimulationRunner[]
  team: any[]
  base: string
  firstSeed: number | string
  duration: number
  iterations: number
  signal?: AbortSignal
  onProgress?: (ev: SearchProgress) => void
}

/**
 * Measures candidate scripts over the entire horizon with equal trial counts
 * and keeps the ranking. Equal scripts never get a second shot at the top by
 * chance: every script is queued at most once.
 */
export function createEvaluator(options: EvaluatorOptions) {
  const { runtime, runners, team, base, firstSeed, duration, iterations, signal, onProgress } = options
  const started = Date.now()
  const seen = new Set<string>()
  const queue: any[] = []
  const ranked: any[] = []
  const failed: { driver: string; title: string; error: string }[] = []
  let bestDps: number | null = null

  function emit(stage: string, label: string, done: number, total: number, trial?: SearchProgress['trial']) {
    onProgress?.({ stage, label, done, total, bestDps, elapsedMs: Date.now() - started, ...(trial ? { trial } : {}) })
  }

  /** Queue the scripts that were never proposed before and return them. */
  function add(candidates: any[]) {
    const fresh = candidates.filter((p) => {
      if (seen.has(p.script)) return false
      seen.add(p.script)
      return true
    })
    queue.push(...fresh)
    return fresh
  }

  async function measure(run: SimulationRunner, candidate: any) {
    const data = summary(await simulateWith(runtime, run, 'batch', base + candidate.script + '\n', firstSeed))
    if (data.duration !== duration || data.iterations !== iterations || !Number.isFinite(data.dps))
      throw Error('未执行完整时长或次数')
    if (data.characters.some((c, i) => c.id !== team[i].id)) throw Error('角色顺序不一致')
    return { ...candidate, ...data }
  }

  /** Measure everything queued so far, then restore the ranking. */
  async function evaluate(stage: string, label: string) {
    const total = queue.length
    if (!total) return
    let done = 0
    emit(stage, label, 0, total)
    async function worker(run: SimulationRunner) {
      while (queue.length) {
        signal?.throwIfAborted()
        const candidate = queue.shift()
        let trial: SearchProgress['trial']
        try {
          const result = await measure(run, candidate)
          ranked.push(result)
          trial = { driver: result.driver, dps: result.dps }
          if (bestDps === null || result.dps > bestDps) bestDps = result.dps
        } catch (e) {
          if (signal?.aborted) throw signal.reason
          failed.push({ driver: candidate.driver, title: candidate.title, error: e.message })
        } finally {
          done++
          emit(stage, label, done, total, trial)
        }
      }
    }
    await Promise.all(runners.map(worker))
    // Prefer the simpler original script if a conditional edit never fires.
    const priority = (p) => (p.kind === 'policy' ? 2 : p.kind === 'adaptive' ? 1 : 0)
    ranked.sort((a, b) => b.dps - a.dps || priority(a) - priority(b) || a.script.localeCompare(b.script))
  }

  return { seen, ranked, failed, emit, add, evaluate }
}

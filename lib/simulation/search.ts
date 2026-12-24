import { startFlags } from '../../shared/team/settings.ts'
import { prepare } from '../config.ts'
import { adaptiveVariants, shortlist, shortlistAdaptive, timingVariants } from '../optimizer.ts'
import { plans, refinements } from '../planner.ts'
import { policyFeedback } from '../policy-feedback.ts'
import { rotationFeedback } from '../rotation-feedback.ts'
import { policyRound } from '../rotation-policy.ts'
import { partyShield } from '../shields.ts'
import { createEvaluator, type SearchProgress } from './evaluator.ts'
import { simulateWith, type SimulationRunner, type SimulationRuntime } from './runtime.ts'
import { readTimeline, readWinningTimeline } from './timeline.ts'

type Diagnostic = { driver: string; seed: string; traced: boolean; failed: boolean }

function randomSeed() {
  const words = new Uint32Array(1)
  let seed = 0
  while (!seed) seed = crypto.getRandomValues(words)[0] & 0x7fffffff
  return seed
}

// Purge consumes the same resource as Protect and cancels the C2 shield.
// Keep the sole shield provider in support unless the user chose a driver.
function reservesGuard(input: any, team: any[], empty: boolean[]) {
  return (
    !input.driver &&
    team.some((c) => c.id === 'danica') &&
    !team.some((c, i) => {
      const shield = partyShield(c)
      return c.id !== 'danica' && shield && (shield.burst !== 'create' || !empty[i])
    })
  )
}

/** Trial budgets per driver: the leader gets more, a deep search is even. */
function timingBudgets(parent: any, team: any[], delay: number, deep: boolean, rank: number) {
  if (!deep) return { timing: rank === 0 ? 14 : 5, adaptive: () => (rank === 0 ? 10 : 5) }
  const reserved = Math.min(10, adaptiveVariants(parent, team, delay).length)
  return { timing: 22 - reserved, adaptive: (used: number) => 22 - used }
}

const leadersByDriver = (ranked: any[]) =>
  [...Map.groupBy(ranked, (p) => p.driver).values()].map((group: any[]) => group[0])

export async function searchWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  input: any,
  signal?: AbortSignal,
  onProgress?: (ev: SearchProgress) => void,
  batchRunners: SimulationRunner[] = runtime.mode === 'wasm' ? [run] : [run, run, run],
) {
  const { team, base } = prepare(input)
  signal?.throwIfAborted()
  const firstSeed = input.firstSeed ?? randomSeed()
  // Axis increments a uint64 per trial. Reserve the next four seeds for
  // diagnostics in driver rank order and a fifth for the winner's timeline.
  const extraSeed = (offset: number) =>
    BigInt.asUintN(64, BigInt(firstSeed) + BigInt(input.iterations + offset)).toString()
  const deep = input.deep === true
  const empty = startFlags(input)
  const reserveGuard = reservesGuard(input, team, empty)
  const { seen, ranked, failed, emit, add, evaluate } = createEvaluator({
    runtime,
    runners: batchRunners,
    team,
    base,
    firstSeed,
    duration: input.duration,
    iterations: input.iterations,
    signal,
    onProgress,
  })

  add(
    plans(team, deep).filter((p) =>
      input.driver ? p.driver === input.driver : !reserveGuard || p.driver !== 'danica',
    ),
  )
  await evaluate('initial', deep ? '首轮评估（全部队友顺序）' : '首轮评估')
  if (!ranked.length) throw Error('所有候选均未完成。' + (failed[0]?.error ?? ''))
  const initial = ranked[0]
  const initialCount = ranked.length
  if (deep) {
    add(refinements(ranked))
    await evaluate('refine', '连段与技能深化')
  }

  // Optimize one measured leader per driver, including the off-field
  // damage dealers in that script. Use replays only to propose changes.
  // The parent and every child compete on the same unmodified base.
  const beforeTiming = ranked.length
  const leaders = leadersByDriver(ranked)
  const diagnostics: Diagnostic[] = []
  const budgets = new Map<string, number>()
  const observations = new Map()

  async function observe(parent: any, diagnostic: Diagnostic) {
    try {
      const raw = await simulateWith(runtime, run, 'replay', base + parent.script + '\n', diagnostic.seed)
      const sample = readTimeline(raw, team, false)
      const feedback = {
        ...rotationFeedback(sample, team, raw.replay),
        policy: policyFeedback(sample, team, raw.replay, parent.driver),
      }
      observations.set(parent.driver, feedback)
      diagnostic.traced = !!sample.energy && sample.hits.some((h) => h.aura)
      return feedback
    } catch {
      if (signal?.aborted) throw signal.reason
      // A failed diagnostic must not disqualify an already measured plan.
      diagnostic.failed = true
      return { energy: [], aura: [], reactions: [], generators: [] }
    }
  }

  emit('observe', '逐帧诊断元素底与能量缺口', 0, leaders.length)
  for (const [rank, parent] of leaders.entries()) {
    signal?.throwIfAborted()
    const diagnostic = { driver: parent.driver, seed: extraSeed(rank), traced: false, failed: false }
    diagnostics.push(diagnostic)
    const feedback = await observe(parent, diagnostic)
    emit('observe', '逐帧诊断元素底与能量缺口', rank + 1, leaders.length)
    const budget = timingBudgets(parent, team, input.delay, deep, rank)
    const edits = timingVariants(parent, team, feedback).filter((p) => !seen.has(p.script))
    const selected = add(shortlist(edits, budget.timing))
    budgets.set(parent.driver, budget.adaptive(selected.length))
  }
  await evaluate('timing', '反应与循环时机优化')

  // Rank complete conditional policies. Never choose by burst count, by a
  // lucky replay or by the best action sequence for each individual seed.
  const beforeAdaptive = ranked.length
  for (const parent of leadersByDriver(ranked)) {
    const variants = adaptiveVariants(parent, team, input.delay).filter((p) => !seen.has(p.script))
    add(shortlistAdaptive(variants, budgets.get(parent.driver)))
  }
  await evaluate('adaptive', '动态补能与切人接球优化')

  const beforePolicy = ranked.length
  const emptyIds = new Set<string>(team.filter((_, i) => empty[i]).map((c) => c.id))
  for (let round = 0; round < 2; round++) {
    const candidates = policyRound(ranked, team, observations, emptyIds, input.duration * 60, deep, round, seen)
    if (!candidates.length) break
    add(candidates)
    await evaluate(round ? 'combine' : 'policy', round ? '组合入选策略' : '优化起手、增益与站场时间')
  }

  const [{ adjust: _adjust, edits: _edits, group: _group, ...best }, second] = ranked
  // This is a separate realization, not an average action timeline.
  emit('sample', '生成入选手法逐帧时间轴', 0, 1)
  const config = base + best.script + '\n'
  const replay = await simulateWith(runtime, run, 'replay', config, extraSeed(4))
  const sample = readWinningTimeline(replay, team, input.duration)
  emit('sample', '生成入选手法逐帧时间轴', 1, 1)

  return {
    version: runtime.version,
    engine: runtime.engine,
    engineId: runtime.engineId,
    engineMode: runtime.mode,
    buildId: runtime.buildId,
    sourceVersion: runtime.sourceVersion,
    best,
    ranking: ranked.map(({ driver, title, order, dps, sd, kind }) => ({ driver, title, order, dps, sd, kind })),
    failed,
    config,
    sample,
    close: !!second && best.dps - second.dps < (2 * Math.hypot(best.sd, second.sd)) / Math.sqrt(input.iterations),
    firstPass: initial.dps,
    refined: ranked.length - initialCount,
    optimization: {
      initialCount,
      firstSeed,
      diagnostics,
      reserveGuard,
      adaptive: beforePolicy - beforeAdaptive,
      policy: ranked.length - beforePolicy,
      timed: ranked.length - beforeTiming,
      traced: diagnostics.filter((d) => d.traced).length,
      leaders: leaders.length,
      initial: {
        driver: initial.driver,
        title: initial.title,
        sd: initial.sd,
        characters: initial.characters.map(({ id, actions, reactions }) => ({ id, actions, reactions })),
      },
    },
  }
}

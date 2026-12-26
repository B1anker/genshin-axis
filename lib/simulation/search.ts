import { startFlags } from '../../shared/team/settings.ts'
import { stripInactiveFavonius } from '../adaptive.ts'
import { prepare, validateActionScript } from '../config.ts'
import { adaptiveVariants, shortlist, shortlistAdaptive, timingVariants } from '../optimizer.ts'
import { plans, refinements } from '../planner.ts'
import { policyFeedback } from '../policy-feedback.ts'
import { rotationFeedback } from '../rotation-feedback.ts'
import { policyRound } from '../rotation-policy.ts'
import { partyShield } from '../shields.ts'
import { createEvaluator, type SearchProgress } from './evaluator.ts'
import { simulateWith, type SimulationRunner, type SimulationRuntime } from './runtime.ts'
import { deriveSearchSeed, RETEST_TOP_K, retestIterationsFor, seedAfter, seedRangesOverlap } from './seed.ts'
import { summary } from './summary.ts'
import { readWinningTimeline, readTimeline } from './timeline.ts'

export interface BaselineRotationInput {
  script: string
  driver?: string
  title?: string
  order?: string[]
  evalSeed?: number | string
  retestIterations?: number
}

type Diagnostic = { driver: string; seed: string; traced: boolean; failed: boolean }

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

const stripCandidateInternals = (candidate: any) => {
  const { adjust: _adjust, edits: _edits, group: _group, policy: _policy, ...clean } = candidate
  return clean
}

const kindPriority = (p: any) => (p.kind === 'policy' ? 2 : p.kind === 'adaptive' ? 1 : 0)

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
  const firstSeed = input.firstSeed ?? deriveSearchSeed(input)
  // Axis increments a uint64 per trial. Reserve the next four seeds for
  // diagnostics in driver rank order, a fifth for the winner's timeline, and
  // everything from offset +5 onward for independent Top-K retesting.
  const extraSeed = (offset: number) => seedAfter(firstSeed, input.iterations + offset)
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

  // Prepare optional baseline rotation for paired same-rotation vs best comparison.
  const br: BaselineRotationInput | undefined = input.baselineRotation ?? undefined
  let validatedBaselineScript: string | undefined
  let baselineScript: string | undefined
  let baselineSanitized: { removedFavonius: string[] } | undefined
  let baselineCandidate: any
  if (br) {
    validatedBaselineScript = validateActionScript(
      br.script,
      team.map((c) => c.id),
    )
    const cleaned = stripInactiveFavonius(validatedBaselineScript, team)
    baselineScript = cleaned.script
    if (cleaned.removedFavonius.length) baselineSanitized = { removedFavonius: cleaned.removedFavonius }
    const existing = ranked.find((p) => p.script === baselineScript)
    if (existing) {
      baselineCandidate = existing
    } else {
      const driver = br.driver && team.some((c) => c.id === br.driver) ? br.driver : team[0].id
      const order =
        Array.isArray(br.order) && br.order.length ? br.order : team.filter((c) => c.id !== driver).map((c) => c.id)
      baselineCandidate = {
        driver,
        title: br.title || '对照组手法',
        order,
        reason: '沿用对照组手法，与新排轴在同一组复测种子下并列对比。',
        script: baselineScript,
        kind: 'baseline',
      }
    }
  }

  // Independent Top-K retest on fresh seeds to remove Winner's Curse selection bias.
  const defaultRetestIterations = retestIterationsFor(input.iterations)
  const retestIterations =
    br?.retestIterations != null
      ? Math.min(160, Math.max(defaultRetestIterations, br.retestIterations))
      : defaultRetestIterations
  const defaultEvalSeed = extraSeed(5)
  const canReuseBaselineEvalSeed =
    br?.evalSeed != null && !seedRangesOverlap(firstSeed, input.iterations + 5, br.evalSeed, retestIterations)
  const evalSeed = canReuseBaselineEvalSeed ? String(br.evalSeed) : defaultEvalSeed
  const retestBase = base.replace(/^options iteration=\d+/, 'options iteration=' + retestIterations)

  const retestPool: any[] = []
  const retestSeen = new Set<string>()
  const queueRetest = (candidate: any) => {
    if (!candidate || retestSeen.has(candidate.script)) return
    retestSeen.add(candidate.script)
    retestPool.push(candidate)
  }
  for (const candidate of ranked.slice(0, RETEST_TOP_K)) queueRetest(candidate)
  queueRetest(initial)
  if (baselineCandidate) queueRetest(baselineCandidate)

  const retestQueue = [...retestPool]
  const retestedByScript = new Map<string, any>()
  let retestDone = 0
  emit('retest', '独立新种子复测候选手法', 0, retestPool.length)
  async function retestWorker(runner: SimulationRunner) {
    while (retestQueue.length) {
      signal?.throwIfAborted()
      const candidate = retestQueue.shift()
      try {
        const data = summary(
          await simulateWith(runtime, runner, 'batch', retestBase + candidate.script + '\n', evalSeed),
        )
        if (data.duration !== input.duration || data.iterations !== retestIterations || !Number.isFinite(data.dps))
          throw Error('未执行完整时长或次数')
        if (data.characters.some((c, i) => c.id !== team[i].id)) throw Error('角色顺序不一致')
        const driver =
          candidate.kind === 'baseline' && (!br?.driver || !team.some((c) => c.id === br.driver))
            ? (data.characters.slice().sort((a, b) => b.field - a.field)[0]?.id ?? candidate.driver)
            : candidate.driver
        retestedByScript.set(candidate.script, { ...candidate, driver, ...data })
      } catch (e) {
        if (signal?.aborted) throw signal.reason
        failed.push({ driver: candidate.driver, title: candidate.title, error: e.message })
      } finally {
        retestDone++
        emit('retest', '独立新种子复测候选手法', retestDone, retestPool.length)
      }
    }
  }
  await Promise.all(batchRunners.map(retestWorker))

  const finalRanked: any[] = ranked.map((c) => {
    const retested = retestedByScript.get(c.script)
    if (retested) {
      return {
        ...retested,
        retested: true,
        searchDps: c.dps,
        searchSd: c.sd,
        retestDps: retested.dps,
        retestSd: retested.sd,
      }
    }
    return {
      ...c,
      retested: false,
      searchDps: c.dps,
      searchSd: c.sd,
    }
  })
  if (baselineCandidate && baselineCandidate.kind === 'baseline' && retestedByScript.has(baselineCandidate.script)) {
    const retested = retestedByScript.get(baselineCandidate.script)
    finalRanked.push({
      ...retested,
      retested: true,
      retestDps: retested.dps,
      retestSd: retested.sd,
    })
  }
  finalRanked.sort(
    (a, b) =>
      Number(b.retested) - Number(a.retested) ||
      b.dps - a.dps ||
      kindPriority(a) - kindPriority(b) ||
      a.script.localeCompare(b.script),
  )

  const [bestRaw, second] = finalRanked
  const best = stripCandidateInternals(bestRaw)
  const initialFinal = retestedByScript.get(initial.script) ?? initial
  const fixedMeasured = baselineScript ? retestedByScript.get(baselineScript) : undefined
  const needsFixedReplay = Boolean(fixedMeasured && fixedMeasured.script !== best.script)
  const sampleTotal = needsFixedReplay ? 2 : 1

  // This is a separate realization, not an average action timeline.
  const winningBase = best.retested ? retestBase : base
  emit('sample', '生成入选手法逐帧时间轴', 0, sampleTotal)
  const config = winningBase + best.script + '\n'
  const replay = await simulateWith(runtime, run, 'replay', config, extraSeed(4))
  const sample = readWinningTimeline(replay, team, input.duration)
  emit('sample', '生成入选手法逐帧时间轴', 1, sampleTotal)

  let fixed: any
  if (fixedMeasured && validatedBaselineScript) {
    const fixedClean = stripCandidateInternals({
      ...fixedMeasured,
      retested: true,
      retestDps: fixedMeasured.dps,
      retestSd: fixedMeasured.sd,
    })
    const fixedConfig = retestBase + fixedClean.script + '\n'
    let fixedSample = sample
    if (needsFixedReplay) {
      const fixedReplay = await simulateWith(runtime, run, 'replay', fixedConfig, extraSeed(4))
      fixedSample = readWinningTimeline(fixedReplay, team, input.duration)
      emit('sample', '生成入选手法逐帧时间轴', 2, sampleTotal)
    }
    fixed = {
      ...fixedClean,
      config: fixedConfig,
      sample: fixedSample,
      baselineScript: validatedBaselineScript,
      sameAsBest: fixedClean.script === best.script,
      ...(baselineSanitized ? { sanitized: baselineSanitized } : {}),
      evalSeed,
      reusedEvalSeed: canReuseBaselineEvalSeed,
    }
  }

  return {
    version: runtime.version,
    engine: runtime.engine,
    engineId: runtime.engineId,
    engineMode: runtime.mode,
    buildId: runtime.buildId,
    sourceVersion: runtime.sourceVersion,
    best,
    ...(fixed ? { fixed } : {}),
    ranking: finalRanked.map(
      ({ driver, title, order, dps, sd, kind, retested, searchDps, searchSd, retestDps, retestSd }) => ({
        driver,
        title,
        order,
        dps,
        sd,
        kind,
        retested: Boolean(retested),
        ...(searchDps !== undefined ? { searchDps, searchSd } : {}),
        ...(retested ? { retestDps, retestSd } : {}),
      }),
    ),
    failed,
    config,
    sample,
    close:
      !!second &&
      second.retested === best.retested &&
      best.dps - second.dps < (2 * Math.hypot(best.sd, second.sd)) / Math.sqrt(best.iterations),
    firstPass: initialFinal.dps,
    refined: ranked.length - initialCount,
    verified: retestedByScript.size > 0,
    optimization: {
      initialCount,
      firstSeed,
      evalSeed,
      retested: retestedByScript.size > 0,
      retestIterations,
      retestCount: retestedByScript.size,
      searchIterations: input.iterations,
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
        sd: initialFinal.sd,
        characters: initialFinal.characters.map(({ id, actions, reactions }) => ({ id, actions, reactions })),
      },
    },
  }
}

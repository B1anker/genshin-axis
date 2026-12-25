import { prepare, validateActionScript } from './config.ts'
import { plans, refinements } from './planner.ts'
import { partyShield } from './shields.ts'
import { startFlags } from '../public/settings.ts'
import { parseSample } from './sample.ts'
import { effectWindows, sealMeter } from './effects.ts'
import { energyReport } from './energy.ts'
import { annotateHits } from './aura.ts'
import { appliedEffects } from './hit-effects.ts'
import { policyFeedback } from './policy-feedback.ts'
import { policyRound } from './rotation-policy.ts'
import { rotationFeedback } from './rotation-feedback.ts'
import { timingVariants, shortlist, adaptiveVariants, shortlistAdaptive } from './optimizer.ts'
import { recoveryLog } from './adaptive.ts'
import { modifierName } from './modifier-names.ts'
import { talentLevels } from './talents.ts'

export interface SimulationRuntime {
  engineId: 'axis'
  mode: 'native' | 'wasm'
  engine: string
  version: string
  buildId: string
  sourceVersion: string
}

export type SimulationMode = 'batch' | 'panel' | 'sample' | 'replay'
export type SimulationRunner = (mode: SimulationMode, config: string, seed?: number | string) => Promise<any>

// Both transports return the raw Axis JSON. Keep validation and replay
// framing identical for the CLI, the HTTP API and the browser worker.
export async function simulateWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  mode: SimulationMode,
  config: string,
  seed?: number | string,
) {
  if (typeof seed === 'number' && !Number.isSafeInteger(seed)) throw Error('请使用十进制种子字符串')
  const result = await run(mode, config, seed)
  if ((result.version ?? result.sim_version) !== runtime.version) throw Error('模拟引擎版本已变化，请重启服务')
  if (mode === 'replay') {
    const { config, character_details, initial_character, target_details, seed, version, total_damage, dps, ...trace } =
      result
    return {
      config,
      character_details,
      initial_character,
      target_details,
      seed,
      version,
      total_damage,
      dps,
      logs: trace.logs,
      replay: trace,
    }
  }
  return result
}

function randomSeed() {
  const words = new Uint32Array(1)
  let seed = 0
  while (!seed) seed = crypto.getRandomValues(words)[0] & 0x7fffffff
  return seed
}

const sources = (stat: any) =>
  Object.fromEntries(Object.entries(stat?.sources ?? {}).map(([key, x]: [string, any]) => [key, x.mean]))
export function summary(result) {
  const s = result.statistics
  const characters = result.character_details.map(({ name, snapshot }, i) => ({
    id: name,
    dps: s.character_dps[i].mean,
    field: s.field_time[i].mean,
    sources: sources(s.source_dps[i]),
    reactions: sources(s.source_reactions[i]),
    actions: sources(s.character_actions[i]),
    energy: s.end_stats[i]?.ending_energy?.mean,
    snapshot,
  }))
  return {
    characters,
    dps: s.dps.mean,
    sd: s.dps.sd,
    total: s.total_damage.mean,
    q1: s.dps.q1,
    q3: s.dps.q3,
    warnings: s.warnings || {},
    incomplete: result.incomplete_characters || [],
    damage: s.damage_buckets.buckets.map((b) => b.mean),
    bucketFrames: s.damage_buckets.bucket_size,
    duration: s.duration.mean,
    iterations: s.iterations,
  }
}

function readTimeline(raw, team, details) {
  const logs = raw.logs
  const sample: any = parseSample(
    {
      seed: raw.seed,
      logs,
      enemies: raw.replay?.enemies,
      target_details: raw.target_details,
      character_details: raw.character_details,
    },
    details ? team : undefined,
  )
  // Reuse the matched damage rows without building the UI's per-hit formula trees.
  annotateHits(
    sample.hits,
    raw.replay,
    details
      ? undefined
      : (hit, logs) => {
          hit.applied = appliedEffects(logs, hit, team)
        },
  )
  sample.version = raw.version
  sample.dps = raw.dps
  sample.totalDamage = raw.total_damage
  sample.energy = energyReport(raw.replay, team, sample.actions)
  sample.recovery = recoveryLog(raw.logs, team)
  return sample
}

async function observe(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  config: string,
  team: any[],
  seed: string,
  driver: string,
) {
  const raw = await simulateWith(runtime, run, 'replay', config, seed)
  const sample = readTimeline(raw, team, false)
  return {
    ...rotationFeedback(sample, team, raw.replay),
    policy: policyFeedback(sample, team, raw.replay, driver),
    traced: !!sample.energy && sample.hits.some((h) => h.aura),
  }
}

export async function searchWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  input: any,
  signal?: AbortSignal,
  onProgress?: (ev: any) => void,
  batchRunners: SimulationRunner[] = runtime.mode === 'wasm' ? [run] : [run, run, run],
) {
  const { team, base } = prepare(input)
  signal?.throwIfAborted()
  const started = Date.now()
  const firstSeed = input.firstSeed ?? randomSeed()
  // Axis increments a uint64 per trial. Reserve the next four seeds for
  // diagnostics in driver rank order and a fifth for the winner's timeline.
  const extraSeed = (offset: number) =>
    BigInt.asUintN(64, BigInt(firstSeed) + BigInt(input.iterations + offset)).toString()
  const diagnostics: { driver: string; seed: string; traced: boolean; failed: boolean }[] = []
  const deep = input.deep === true
  // Purge consumes the same resource as Protect and cancels the C2 shield.
  // Keep the sole shield provider in support unless the user chose a driver.
  const empty = startFlags(input)
  const reserveGuard =
    !input.driver &&
    team.some((c) => c.id === 'danica') &&
    !team.some((c, i) => {
      const shield = partyShield(c)
      return c.id !== 'danica' && shield && (shield.burst !== 'create' || !empty[i])
    })
  const raw = plans(team, deep).filter((p) =>
    input.driver ? p.driver === input.driver : !reserveGuard || p.driver !== 'danica',
  )
  // Equal scripts should never get a second shot at the top by chance.
  const seen = new Set<string>()
  function unique(p) {
    if (seen.has(p.script)) return false
    seen.add(p.script)
    return true
  }
  const pool = raw.filter(unique)
  const successful = [],
    failed = []
  let bestSoFar = null
  const emit = (stage, label, done, total) => {
    onProgress?.({ stage, label, done, total, bestDps: bestSoFar, elapsedMs: Date.now() - started })
  }
  // Bound process and core usage. Compare the entire horizon with equal trial counts.
  async function evaluate(stage, label) {
    const total = pool.length
    if (!total) return
    let done = 0
    emit(stage, label, 0, total)
    async function worker(batch: SimulationRunner) {
      while (pool.length) {
        signal?.throwIfAborted()
        const p = pool.shift()
        try {
          const data = summary(await simulateWith(runtime, batch, 'batch', base + p.script + '\n', firstSeed))
          if (data.duration !== input.duration || data.iterations !== input.iterations || !Number.isFinite(data.dps))
            throw Error('未执行完整时长或次数')
          if (data.characters.some((c, i) => c.id !== team[i].id)) throw Error('角色顺序不一致')
          successful.push({ ...p, ...data })
          if (bestSoFar === null || data.dps > bestSoFar) bestSoFar = data.dps
        } catch (e) {
          if (signal?.aborted) throw signal.reason
          failed.push({ driver: p.driver, title: p.title, error: e.message })
        } finally {
          done++
          emit(stage, label, done, total)
        }
      }
    }
    await Promise.all(batchRunners.map(worker))
    // Prefer the simpler original script if a conditional edit never fires.
    const priority = (p) => (p.kind === 'policy' ? 2 : p.kind === 'adaptive' ? 1 : 0)
    successful.sort((a, b) => b.dps - a.dps || priority(a) - priority(b) || a.script.localeCompare(b.script))
  }
  await evaluate('initial', deep ? '首轮评估（全部队友顺序）' : '首轮评估')
  if (!successful.length) throw Error('所有候选均未完成。' + (failed[0]?.error ?? ''))
  const initial = successful[0]
  const firstPass = initial.dps
  const initialCount = successful.length
  if (deep) {
    pool.push(...refinements(successful).filter(unique))
    await evaluate('refine', '连段与技能深化')
  }

  // Optimize one measured leader per driver, including the off-field
  // damage dealers in that script. Use replays only to propose changes.
  // The parent and every child compete on the same unmodified base.
  const beforeTiming = successful.length
  const leaders = [...Map.groupBy(successful, (p) => p.driver).values()].map((group) => group[0])
  const budgets = new Map()
  const observations = new Map()
  let traced = 0
  emit('observe', '逐帧诊断元素底与能量缺口', 0, leaders.length)
  for (const [rank, parent] of leaders.entries()) {
    signal?.throwIfAborted()
    const diagnostic = { driver: parent.driver, seed: extraSeed(rank), traced: false, failed: false }
    diagnostics.push(diagnostic)
    let feedback
    try {
      feedback = await observe(runtime, run, base + parent.script + '\n', team, diagnostic.seed, parent.driver)
      observations.set(parent.driver, feedback)
      diagnostic.traced = feedback.traced
      if (feedback.traced) traced++
    } catch {
      if (signal?.aborted) throw signal.reason
      // A failed diagnostic must not disqualify an already measured plan.
      diagnostic.failed = true
      feedback = { energy: [], aura: [], reactions: [], generators: [] }
    }
    emit('observe', '逐帧诊断元素底与能量缺口', rank + 1, leaders.length)
    const reserved = deep ? Math.min(10, adaptiveVariants(parent, team, input.delay).length) : 0
    const budget = deep ? 22 - reserved : rank === 0 ? 14 : 5
    const edits = timingVariants(parent, team, feedback).filter((p) => !seen.has(p.script))
    const selected = shortlist(edits, budget).filter(unique)
    budgets.set(parent.driver, deep ? 22 - selected.length : rank === 0 ? 10 : 5)
    pool.push(...selected)
  }
  await evaluate('timing', '反应与循环时机优化')
  // Rank complete conditional policies. Never choose by burst count, by a
  // lucky replay or by the best action sequence for each individual seed.
  const beforeAdaptive = successful.length
  for (const [driver, group] of Map.groupBy(successful, (p) => p.driver)) {
    const variants = adaptiveVariants(group[0], team, input.delay).filter((p) => !seen.has(p.script))
    pool.push(...shortlistAdaptive(variants, budgets.get(driver)).filter(unique))
  }
  await evaluate('adaptive', '动态补能与切人接球优化')
  const beforePolicy = successful.length
  const emptyIds = new Set<string>(team.filter((_, i) => empty[i]).map((c) => c.id))
  for (let round = 0; round < 2; round++) {
    const candidates = policyRound(successful, team, observations, emptyIds, input.duration * 60, deep, round, seen)
    if (!candidates.length) break
    pool.push(...candidates.filter(unique))
    await evaluate(round ? 'combine' : 'policy', round ? '组合入选策略' : '优化起手、增益与站场时间')
  }
  const refined = successful.length - initialCount
  const [{ adjust: _adjust, edits: _edits, group: _group, ...best }, second] = successful
  // This is a separate realization, not an average action timeline.
  emit('sample', '生成入选手法逐帧时间轴', 0, 1)
  const config = base + best.script + '\n'
  const rawSample = await simulateWith(runtime, run, 'replay', config, extraSeed(4))
  const sample = buildReplaySample(rawSample, team, input.duration * 60)
  emit('sample', '生成入选手法逐帧时间轴', 1, 1)
  const close = !!second && best.dps - second.dps < (2 * Math.hypot(best.sd, second.sd)) / Math.sqrt(input.iterations)
  const ranking = successful.map(({ driver, title, order, dps, sd, kind }) => ({ driver, title, order, dps, sd, kind }))
  const optimization = {
    initialCount,
    firstSeed,
    diagnostics,
    reserveGuard,
    adaptive: beforePolicy - beforeAdaptive,
    policy: successful.length - beforePolicy,
    timed: successful.length - beforeTiming,
    traced,
    leaders: leaders.length,
    initial: {
      driver: initial.driver,
      title: initial.title,
      sd: initial.sd,
      characters: initial.characters.map(({ id, actions, reactions }) => ({ id, actions, reactions })),
    },
  }
  return {
    version: runtime.version,
    engine: runtime.engine,
    engineId: runtime.engineId,
    engineMode: runtime.mode,
    buildId: runtime.buildId,
    sourceVersion: runtime.sourceVersion,
    best,
    ranking,
    failed,
    config,
    sample,
    close,
    firstPass,
    refined,
    optimization,
  }
}

function buildReplaySample(rawSample: any, team: any[], totalFrames: number) {
  const sample = readTimeline(rawSample, team, true)
  const { logs, statMods, decisions: _decisions, ...trace } = rawSample.replay
  sample.trace = trace
  const archon = team.findIndex((c) => c.id === 'anastasya')
  if (archon >= 0) trace.seal = sealMeter(logs ?? rawSample.logs, archon)
  sample.effects.push(
    ...effectWindows({ ...rawSample, active: trace.active, logs: logs ?? rawSample.logs, statMods }, team, totalFrames),
  )
  sample.effects.sort((a, b) => a.start - b.start)
  return sample
}

export async function evaluateScriptWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  input: any,
  script: string,
  meta: { driver?: string; title?: string; order?: string[]; reason?: string; verified?: boolean } = {},
  signal?: AbortSignal,
) {
  const { team, base } = prepare(input)
  const safeScript = validateActionScript(
    script,
    team.map((c) => c.id),
  )
  signal?.throwIfAborted()
  const firstSeed = input.firstSeed ?? randomSeed()
  const sampleSeed = BigInt.asUintN(64, BigInt(firstSeed) + BigInt(input.iterations)).toString()
  const config = base + safeScript + '\n'
  const data = summary(await simulateWith(runtime, run, 'batch', config, firstSeed))
  if (data.duration !== input.duration || data.iterations !== input.iterations || !Number.isFinite(data.dps)) {
    throw Error('未执行完整时长或次数')
  }
  if (data.characters.some((c, i) => c.id !== team[i].id)) throw Error('角色顺序不一致')
  signal?.throwIfAborted()
  const rawSample = await simulateWith(runtime, run, 'replay', config, sampleSeed)
  const sample = buildReplaySample(rawSample, team, input.duration * 60)

  const driver =
    meta.driver && team.some((c) => c.id === meta.driver)
      ? meta.driver
      : (data.characters.slice().sort((a, b) => b.field - a.field)[0]?.id ?? team[0].id)
  const order = Array.isArray(meta.order) && meta.order.length ? meta.order : team.map((c) => c.id)
  const title = meta.title || '固定手法'
  const best = {
    driver,
    title,
    order,
    reason: meta.reason || '沿用固定手法执行控制变量对比。',
    script: safeScript,
    kind: 'fixed',
    ...data,
  }
  const ranking = [{ driver, title, order, dps: best.dps, sd: best.sd, kind: 'fixed' }]
  const optimization = {
    initialCount: 1,
    firstSeed,
    diagnostics: [],
    reserveGuard: false,
    adaptive: 0,
    policy: 0,
    timed: 0,
    traced: 1,
    leaders: 1,
    initial: {
      driver,
      title,
      sd: best.sd,
      characters: best.characters.map(({ id, actions, reactions }) => ({ id, actions, reactions })),
    },
  }
  return {
    version: runtime.version,
    engine: runtime.engine,
    engineId: runtime.engineId,
    engineMode: runtime.mode,
    buildId: runtime.buildId,
    sourceVersion: runtime.sourceVersion,
    best,
    ranking,
    failed: [],
    config,
    sample,
    close: false,
    firstPass: best.dps,
    refined: 0,
    fixedScript: true,
    verified: Boolean(meta.verified),
    optimization,
  }
}

// Slot order from gcsim v2.52.1 pkg/core/attributes/stats.go. The snapshot
// already folds HP%, ATK% and DEF% into the three totals (simulation/details.go).
const slots = [
  null,
  'def%',
  'def',
  'hp',
  'hp%',
  'atk',
  'atk%',
  'er',
  'em',
  'cr',
  'cd',
  'heal',
  'pyro%',
  'hydro%',
  'cryo%',
  'electro%',
  'anemo%',
  'geo%',
  'dendro%',
  'phys%',
  'atkspd%',
  'dmg%',
  null,
  'base_hp',
  'base_atk',
  'base_def',
]
const entries = (values) => Object.fromEntries(slots.flatMap((key, i) => (key ? [[key, values[i]]] : [])))
const nonzero = (obj: Record<string, number>) =>
  Object.fromEntries(Object.entries(obj).filter(([, v]) => Math.abs(v) > 1e-7))

function modifiers(log, c, team) {
  const result = []
  // Only accepted StatMods with numeric contributions, never a proc scheduled
  // for later or an AttackMod that depends on an opponent / type of attack.
  for (const [key, lines] of Object.entries(log ?? {})) {
    if (!Array.isArray(lines) || lines[0] !== 'status: added') continue
    const stats = {}
    for (const text of lines.slice(2)) {
      const [name, raw] = text.split(': ')
      const value = Number(raw)
      if (slots.includes(name) && Number.isFinite(value) && value !== 0) stats[name] = value
    }
    if (Object.keys(stats).length) result.push({ key, label: modifierName(key, c, team), stats })
  }
  // The Go logger emits these keys in map order, which varies even
  // across repeated runs of the same panel.
  return result.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

export async function initialPanelWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  input: any,
  signal?: AbortSignal,
) {
  const { team, base } = prepare(input)
  signal?.throwIfAborted()
  // This request has no rotation. Use the first party slot as the initial
  // active character throughout. The one wait is solely a valid CLI script.
  const sample = await simulateWith(runtime, run, 'panel', base + 'active ' + team[0].id + ';\nwait(1);\n')
  const characters = team.map((c, i) => {
    const detail = sample.character_details[i]
    if (detail?.name !== c.id || detail.snapshot?.length !== slots.length || !detail.snapshot.every(Number.isFinite))
      throw Error('未能读取' + c.name + '的开场属性')
    const log = sample.logs.filter((e) => e.frame === 0 && e.char_index === i)
    const pre = log.find((e) => e.event === 'character' && e.msg === 'stat calc done for ' + c.id)?.logs.final_stats
    const statsCheck = log.find((e) => e.event === 'snapshot' && e.msg === 'stats-check')?.logs
    const start = log.find((e) => e.event === 'character' && e.msg === 'starting hp set')?.logs.starting_hp
    const stats = entries(detail.snapshot)
    const sources = []
    if (pre?.length === slots.length && detail.stats?.length === slots.length) {
      // Base stats already contain the raw artifact rolls, remove those
      // before displaying character / ascension / weapon contributions.
      const intrinsic = pre.map((v, j) => v - detail.stats[j])
      sources.push({ key: 'intrinsic', label: '角色、突破与武器基础属性', stats: nonzero(entries(intrinsic)) })
      const rolls = nonzero(entries(detail.stats))
      if (Object.keys(rolls).length) sources.push({ key: 'rolls', label: '圣遗物主副词条', stats: rolls })
    }
    sources.push(...modifiers(statsCheck, c, team))
    return { id: c.id, stats, currentHP: start ?? (stats.hp * c.hp) / 100, levels: talentLevels(team, i), sources }
  })
  return {
    active: team[0].id,
    characters,
    engine: runtime.engine,
    version: runtime.version,
    engineId: runtime.engineId,
    engineMode: runtime.mode,
    buildId: runtime.buildId,
  }
}

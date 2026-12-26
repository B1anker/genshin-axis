import { stripInactiveFavonius } from '../adaptive.ts'
import { prepare, validateActionScript } from '../config.ts'
import { simulateWith, type SimulationRunner, type SimulationRuntime } from './runtime.ts'
import { deriveSearchSeed, seedAfter } from './seed.ts'
import { summary } from './summary.ts'
import { readWinningTimeline } from './timeline.ts'

export interface ScriptInfo {
  driver?: string
  title?: string
  order?: string[]
  reason?: string
  verified?: boolean
}

/** What `/evaluate` and the browser worker are sent. */
export interface ScriptRequest extends ScriptInfo {
  input: any
  script: string
}

/** Runs one given script instead of searching, with a result shaped like that of a search. */
export async function evaluateScriptWith(
  runtime: SimulationRuntime,
  run: SimulationRunner,
  input: any,
  script: string,
  info: ScriptInfo = {},
  signal?: AbortSignal,
) {
  const { team, base } = prepare(input)
  const validated = validateActionScript(
    script,
    team.map((c) => c.id),
  )
  const { script: safeScript, removedFavonius } = stripInactiveFavonius(validated, team)
  const sanitized = removedFavonius.length ? { removedFavonius } : undefined
  signal?.throwIfAborted()
  const firstSeed = input.firstSeed ?? deriveSearchSeed(input)
  const config = base + safeScript + '\n'
  const data = summary(await simulateWith(runtime, run, 'batch', config, firstSeed))
  if (data.duration !== input.duration || data.iterations !== input.iterations || !Number.isFinite(data.dps))
    throw Error('未执行完整时长或次数')
  if (data.characters.some((c, i) => c.id !== team[i].id)) throw Error('角色顺序不一致')
  signal?.throwIfAborted()
  const replay = await simulateWith(runtime, run, 'replay', config, seedAfter(firstSeed, input.iterations))
  const sample = readWinningTimeline(replay, team, input.duration)

  const driver = team.some((c) => c.id === info.driver)
    ? info.driver
    : (data.characters.slice().sort((a, b) => b.field - a.field)[0]?.id ?? team[0].id)
  const order = Array.isArray(info.order) && info.order.length ? info.order : team.map((c) => c.id)
  const title = info.title || '固定手法'
  const best = {
    driver,
    title,
    order,
    reason: info.reason || '沿用固定手法执行控制变量对比。',
    script: safeScript,
    kind: 'fixed',
    ...data,
  }
  return {
    version: runtime.version,
    engine: runtime.engine,
    engineId: runtime.engineId,
    engineMode: runtime.mode,
    buildId: runtime.buildId,
    sourceVersion: runtime.sourceVersion,
    best,
    ranking: [{ driver, title, order, dps: best.dps, sd: best.sd, kind: 'fixed', retested: false }],
    failed: [],
    config,
    sample,
    close: false,
    firstPass: best.dps,
    refined: 0,
    fixedScript: true,
    verified: Boolean(info.verified),
    ...(sanitized ? { sanitized } : {}),
    optimization: {
      initialCount: 1,
      firstSeed,
      evalSeed: String(firstSeed),
      retested: false,
      retestIterations: input.iterations,
      retestCount: 0,
      searchIterations: input.iterations,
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
    },
  }
}

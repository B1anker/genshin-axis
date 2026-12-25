// bun scripts/benchmark-planner.ts --iterations 48 --repeat 2 雷神国家队 胡桃双水 > planner.jsonl
// Omit preset names to run every preset. Both planners share one native Axis
// runtime. Only searchWith (including diagnosis and final replay) is timed.
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { verifyRuntime } from '../lib/node/axis.ts'
import { prepare } from '../lib/config.ts'
import { nativeRunner, simulate } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { searchWith } from '../lib/simulation/search.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial, presets } from '../shared/team/settings.ts'

const baseline = '98785c5020930093052f0ed588c3d6fa2096f0cf'
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    duration: { type: 'string', default: '60' },
    iterations: { type: 'string', default: '48' },
    repeat: { type: 'string', default: '1' },
    seed: { type: 'string', default: '1' },
    energy: { type: 'string', default: 'both' },
    driver: { type: 'string', default: '' },
    deep: { type: 'boolean', default: false },
  },
})
const names = positionals.length ? positionals : Object.keys(presets)
const repeat = Number(values.repeat)
const settings = {
  duration: Number(values.duration),
  iterations: Number(values.iterations),
  firstSeed: values.seed,
  driver: values.driver,
  deep: values.deep,
}
if (!Number.isSafeInteger(repeat) || repeat < 1) throw Error('--repeat 需要正整数')
if (!['both', 'empty', 'full'].includes(values.energy)) throw Error('--energy 需要 both、full 或 empty')
const energies = values.energy === 'both' ? ['full', 'empty'] : [values.energy]
const cases = names.flatMap((preset, i) => {
  if (!Object.hasOwn(presets, preset)) throw Error('未知预设 ' + preset)
  return energies.map((energy, j) => {
    const input = { ...initial(catalog, preset), ...settings, empty: energy === 'empty' }
    const { base } = prepare(input)
    return { preset, energy, input, base, offset: i + j }
  })
})

// The holdout excludes all search, diagnostic and replay seeds, even at uint64 wraparound.
const checkSeed = BigInt.asUintN(64, BigInt(values.seed) + 10000n).toString()
const checkIterations = 160
const runtime = verifyRuntime()
const run = nativeRunner(runtime)
async function measure(search: typeof searchWith, { input, base }: (typeof cases)[number]) {
  const copy = structuredClone(input)
  const start = performance.now()
  const { best, failed, ranking, config, optimization } = await search(runtime, run, copy)
  const ms = performance.now() - start
  if (config !== base + best.script + '\n') throw Error('候选与固定输入不匹配')
  const { driver, title, order, script, dps, sd } = best
  return {
    ms,
    driver,
    title,
    order,
    script,
    dps,
    sd,
    candidates: ranking.length + failed.length,
    failed,
    diagnosticErrors: optimization.diagnostics.filter((d) => d.failed),
  }
}

const dir = await mkdtemp(join(tmpdir(), 'axis-planner-'))
try {
  const archive = join(dir, 'baseline.tar')
  execFileSync(
    'git',
    [
      'archive',
      '--format=tar',
      '-o',
      archive,
      baseline,
      'lib',
      'public',
      'engine/cmd/axis/capabilities.json',
      'data/characters',
      'data/weapons.json',
    ],
    { cwd: join(import.meta.dir, '..') },
  )
  execFileSync('tar', ['-xf', archive, '-C', dir])
  const v1 = await import(join(dir, 'lib/simulation.ts'))
  const planners = { v1: v1.searchWith as typeof searchWith, v2: searchWith }
  type Winner = Awaited<ReturnType<typeof measure>> & { checkDps?: number; checkSd?: number; checkError?: string }
  for (const item of cases) {
    const { preset, energy, input } = item
    const { base } = prepare({ ...input, iterations: checkIterations })
    for (let trial = 1; trial <= repeat; trial++) {
      // Balance order across presets even when only a single repeat is requested.
      const order: (keyof typeof planners)[] = (trial + item.offset) % 2 ? ['v1', 'v2'] : ['v2', 'v1']
      const results: Record<string, Winner | { searchError: string }> = {}
      for (const id of order) {
        try {
          results[id] = await measure(planners[id], item)
        } catch (err) {
          results[id] = { searchError: err.message }
          process.exitCode = 1
        }
      }
      for (const id of order) {
        const winner = results[id]
        if ('searchError' in winner) continue
        try {
          const s = summary(await simulate(base + winner.script + '\n', false, undefined, false, checkSeed, runtime))
          if (s.iterations !== checkIterations || s.duration !== input.duration || !Number.isFinite(s.dps))
            throw Error('复测时长、次数或伤害无效')
          winner.checkDps = s.dps
          winner.checkSd = s.sd
        } catch (err) {
          winner.checkError = err.message
          process.exitCode = 1
        }
      }
      console.log(
        JSON.stringify({
          preset,
          energy,
          trial,
          order,
          ...settings,
          checkSeed,
          checkIterations,
          baseline,
          buildId: runtime.buildId,
          ...results,
        }),
      )
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}

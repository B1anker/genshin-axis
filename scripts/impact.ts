// Pair the frozen historical ablations with live measurements on exactly
// the same policy, configuration, duration and ordered seed range.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenarios, history, validateArchive, baselineRows, assertBaseline } from './impact/scenarios.ts'
import { measureConfig, seed } from './impact/run.ts'
import { verifyRuntime } from '../lib/node/axis.ts'
import { outputDir } from './validation/output.ts'

const n = 160
const revision = verifyRuntime().version
validateArchive(seed, n)
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const round = (x) => Number(x.toFixed(3))
const stats = (rows: Record<string, any>[]) =>
  Object.fromEntries(
    [...new Set(rows.flatMap((r) => Object.keys(r)))]
      .filter((k) => !['seed', 'frames', 'last'].includes(k))
      .map((k) => [k, round(mean(rows.map((r) => r[k] ?? 0)))]),
  )
const stress = ['faster', 'slower', 'sameFrame']
const data = new Map()
const file = join(outputDir(), 'mechanics.json')
const records = scenarios.map(({ config: _config, results: _results, ...row }) => ({
  ...row,
  results: {},
  comparisons: [],
}))
const baseline = new Map()
data.set('baseline', baseline)
for (const record of records) {
  const rows = baselineRows(record.key)
  baseline.set(record.key, rows)
  record.results.baseline = stats(rows)
}
const jobs = [...new Set<string>(scenarios.flatMap((s) => Object.keys(s.results))), 'axis', ...stress]
for (const variant of jobs) {
  const rows = new Map()
  data.set(variant, rows)
  const experiments = scenarios.filter(
    (s) =>
      variant === 'axis' ||
      Object.hasOwn(s.results, variant) ||
      (stress.includes(variant) && s.key.startsWith('danica-')),
  )
  // Worker concurrency is bounded separately from the Go build.
  async function run() {
    while (experiments.length) {
      const { key, config, results } = experiments.shift()
      const result = results[variant] ?? (await measureConfig(variant, config, n))
      if (result.length !== n || result.some((row, i) => row.seed !== seed + i || !Number.isFinite(row.dps)))
        throw Error('场次、种子或伤害不完整 ' + key + ' ' + variant)
      rows.set(key, result)
      const summary = stats(result)
      records.find((r) => r.key === key).results[variant] = summary
      console.log(key, variant, Math.round(summary.dps))
    }
  }
  await Promise.all([run(), run(), run()])
}
for (const r of records) {
  function compare(base, test) {
    const a = data.get(base).get(r.key),
      b = data.get(test).get(r.key)
    const delta = b.map((x, i) => {
      if (x.seed !== a[i].seed) throw Error('种子错位 ' + r.key)
      return x.dps - a[i].dps
    })
    const d = mean(delta)
    const sem = Math.sqrt(delta.reduce((s, x) => s + (x - d) ** 2, 0) / (n * (n - 1)))
    r.comparisons.push({
      base,
      test,
      dps: round(d),
      percent: round((d * 100) / mean(a.map((x) => x.dps))),
      changed: delta.filter((x) => x !== 0).length,
      maxAbsDps: Math.max(...delta.map(Math.abs)),
      ci95Dps: [round(d - 1.975 * sem), round(d + 1.975 * sem)],
    })
  }
  compare('before', 'after')
  compare('after', 'baseline')
  compare('baseline', 'axis')
  if (r.key.startsWith('ice-')) {
    compare('before', 'seal')
    if (r.cons.anastasya === 6) compare('repeatTriumph', 'seal')
    compare('seal', 'ice')
  }
  if (r.key.startsWith('wind-')) compare('single', 'multiple')
  if (r.key.startsWith('royal-')) compare('noUpgrade', 'after')
  if (r.key.startsWith('danica-')) {
    compare('before', 'frames')
    compare('frames', 'anchor')
    for (const what of stress) compare('axis', what)
  }
}
writeFileSync(file, JSON.stringify({ revision, seed, n, history, policy: '集中爆发', records }, null, 2) + '\n')

if (process.argv.includes('--exact')) {
  for (const { key } of records) assertBaseline(key, data.get('axis').get(key))
  console.log(`全部 ${records.length * n} 场 DPS 与迁移前生产基线完全一致`)
}

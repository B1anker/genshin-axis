import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// Fixed policies and observations from the retired ablation binaries.
// Never re-plan one side of a paired experiment using a newer rotation.
const source = new URL('../../examples/validation/history/impact.json.gz', import.meta.url)
const compressed = readFileSync(source)
const sha256 = createHash('sha256').update(compressed).digest('hex')
if (sha256 !== '94d9bbef911015c6aade3fe10f776560d66631b8bdfa1acb01c005439236ebfe')
  throw Error('历史影响分析归档内容变更')
const archive = JSON.parse(gunzipSync(compressed).toString('utf8'))
export const scenarios = archive.records
// "after" in the older ablation study predates the actual migration.
// Report the old production run separately, with one DPS value per seed.
const data = readFileSync(new URL('../../examples/validation/history/baseline.json', import.meta.url))
const baselineHash = createHash('sha256').update(data).digest('hex')
if (baselineHash !== 'a2b739bbb0e693b06bc0b605ee67941f1ac766880e14a9dcf65cd1b625fe44e6')
  throw Error('旧生产样本内容变更')
const baseline = JSON.parse(data.toString('utf8'))
export const history = {
  revision: archive.revision,
  executables: archive.executables,
  sha256,
  baseline: { revision: baseline.revision, runner: baseline.runner, sha256: baselineHash },
}

export function baselineRows(key: string) {
  return baseline.cases[key].dps.map((dps: number, i: number) => ({ seed: baseline.seed + i, dps }))
}

export function validateArchive(seed: number, count: number) {
  if (
    archive.seed !== seed ||
    archive.n !== count ||
    scenarios.length !== 17 ||
    baseline.seed !== seed ||
    baseline.n !== count ||
    Object.keys(baseline.cases).length !== scenarios.length ||
    new Set(scenarios.map((s) => s.key)).size !== scenarios.length
  )
    throw Error('历史场景或种子不完整')
  for (const s of scenarios) {
    const ref = baseline.cases[s.key]
    if (
      createHash('sha256').update(s.config).digest('hex') !== s.configSha256 ||
      ref?.configSha256 !== s.configSha256 ||
      ref.dps.length !== count ||
      !ref.dps.every(Number.isFinite)
    )
      throw Error('配置摘要不匹配 ' + s.key)
    for (const [name, rows] of Object.entries<any[]>(s.results)) {
      if (
        !/^[0-9a-f]{64}$/.test(archive.executables[name]) ||
        rows.length !== count ||
        rows.some((r, i) => r.seed !== seed + i || r.frames !== s.duration * 60 || !r.last || !Number.isFinite(r.dps))
      )
        throw Error('历史种子或构建信息不完整 ' + s.key + ' ' + name)
    }
  }
}

// Compare the complete ordered run. A matching average can hide swapped
// seeds or changes with opposite signs.
export function assertBaseline(key: string, rows: { seed: number; dps: number }[]) {
  const expected = baselineRows(key)
  if (rows.length !== expected.length) throw Error(`${key} 场次数不符`)
  for (const [i, { seed, dps }] of rows.entries()) {
    const ref = expected[i]
    if (seed !== ref.seed || dps !== ref.dps)
      throw Error(`${key} 种子 ${ref.seed} 预期 DPS ${ref.dps}，实际种子 ${seed} 的 DPS 为 ${dps}`)
  }
}

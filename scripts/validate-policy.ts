// Compare whole *policies*, never pick an action sequence in hindsight for
// an individual seed. Keep both the original cohort and a fresh test set
// out of the selection step.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { outputDir } from './validation/output.ts'
import { cases, adaptiveConfig } from './validation/ice.ts'
import { fixtureBuilds, traceVideo } from './validate-video.ts'
import { summarizeEnergy } from './validate-energy.ts'
import { cycles } from './validation/ice-evidence.ts'
import { measureConfig, observerBinary } from './impact/run.ts'
import { recoveryOptions, recoveryLog } from '../lib/adaptive.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import reference from '../examples/validation/results.json' with { type: 'json' }

const fixture = cases.find((c) => c.id === 'ice')
const ref = reference.cases.find((c) => c.id === fixture.id)
const { config, duration: seconds } = fixture
const configSha256 = createHash('sha256').update(config).digest('hex')
if (configSha256 !== ref.configSha256 || config !== adaptiveConfig()) throw Error('固定轴已变更，请先核对视频基线')
const driver = 'anastasya'
const team = Object.values(fixtureBuilds(config)).map((b) => ({
  ...b,
  name: catalog.characters.find((x) => x.id === b.id).name,
}))
const original = { title: '固定轴', note: '按录像输入，缺能则跳过 Q。', policy: null, config }
const proposals = [original]
const seen = new Set([config])
for (const option of recoveryOptions(team, {
  driver,
  order: ['alyosha', 'odette', 'danica'],
  script: config,
  delay: 6,
})) {
  const script = adaptiveConfig(option.policy)
  if (seen.has(script)) continue
  seen.add(script)
  proposals.push({ ...option, config: script })
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const q = (r) => r[driver + '.Q'] ?? 0
function stats(rows) {
  const ds = rows.map((r) => r.dps).sort((a, b) => a - b)
  const percentile = (p) => {
    const i = (ds.length - 1) * p,
      lo = Math.floor(i),
      hi = Math.ceil(i)
    return ds[lo] + (i - lo) * (ds[hi] - ds[lo])
  }
  const counts = {}
  for (const row of rows) counts[q(row)] = (counts[q(row)] ?? 0) + 1
  const six = rows.filter((r) => q(r) === 6)
  return {
    meanDps: mean(ds),
    p10: percentile(0.1),
    p90: percentile(0.9),
    counts,
    meanQ: mean(rows.map(q)),
    sixDps: six.length ? mean(six.map((r) => r.dps)) : null,
  }
}
const run = (proposal, { count, seed }) => measureConfig('video', proposal.config, count, { seconds, firstSeed: seed })
const training: { seed: number; count: number; candidates: any[]; selected?: number } = {
  seed: 810001,
  count: 256,
  candidates: [],
}
const queue = proposals.entries()
async function worker() {
  for (const [index, p] of queue) {
    const { config: _config, ...description } = p
    const result = { ...description, ...stats(await run(p, training)) }
    training.candidates[index] = result
    console.log(index, Math.round(result.meanDps), result.counts[6], p.title)
  }
}
await Promise.all([worker(), worker(), worker()])
training.selected = training.candidates.reduce((best, r, i, a) => (r.meanDps > a[best].meanDps ? i : best), 0)
const winner = proposals[training.selected]
async function compare(seed, count) {
  const [a, b] = await Promise.all([original, winner].map((p) => run(p, { seed, count })))
  const trials = a.map((r, i) => ({ seed: r.seed, q: q(r), newQ: q(b[i]), dps: r.dps, newDps: b[i].dps }))
  const delta = trials.map((t) => t.newDps - t.dps)
  const gainedDps = mean(delta)
  const ci95 = 1.96 * Math.sqrt(delta.reduce((s, d) => s + (d - gainedDps) ** 2, 0) / (count - 1) / count)
  const recovered = trials.filter((t) => t.q < 6 && t.newQ === 6).length
  const lost = trials.filter((t) => t.q === 6 && t.newQ < 6).length
  return { seed, count, baseline: stats(a), adaptive: stats(b), paired: { recovered, lost, gainedDps, ci95 }, trials }
}
const batch = await compare(reference.seed, reference.count)
if (
  Math.abs(batch.baseline.meanDps - ref.video.meanDps) > 1e-4 ||
  ref.video.characters[driver].bursts.some((g) => batch.baseline.counts[g.n] !== g.count)
)
  throw Error('固定轴分布不一致，请重新核对原始录像模拟')
const holdout = await compare(840001, 384)
// Inspect the remaining misses only after ranking. Reject a trace that
// diverges from its batch run, even if it has the right number of Qs.
function replay({ seed, newDps, newQ }) {
  const c = { ...fixture, seed, config: winner.config }
  const trace = traceVideo(c, observerBinary('video'))
  const result = summarizeEnergy(
    c,
    trace,
    'adaptive',
    '动态轴',
    '保留原配装和自然暴击，按实战状态调整补打、切人和等待。',
  )
  const { windows, dps } = result
  if (Math.abs(dps - newDps) > 1e-4 || windows.filter((w) => w.cast).length !== newQ)
    throw Error('动态轴逐帧复核不一致 ' + seed)
  return { ...result, recovery: recoveryLog(trace.logs, team) }
}
function audit(trial) {
  const { seed, ledger, windows, recovery } = replay(trial)
  return windows
    .filter((w) => !w.cast)
    .map((w) => {
      const { from, to } = cycles.find((c) => c.cycle === w.cycle)
      const before = (frame) => frame >= from * 60 && frame <= w.frame
      const next = ledger.events.find(
        (e) => e.frame > w.frame && e.t < to && e.recipients.some((r) => r.id === driver && r.post >= w.need),
      )
      return {
        seed,
        ...w,
        favonius: ledger.events.filter((e) => e.favonius && before(e.produced)).map((e) => e.sourceId),
        decisions: recovery.filter((d) => before(d.frame)).map(({ index, ...d }) => ({ ...d, id: team[index].id })),
        fullFrame: next?.frame ?? null,
        fullSource: next?.label ?? null,
      }
    })
}
const misses = batch.trials.filter((t) => t.newQ < 6).flatMap(audit)
const example = replay(batch.trials.find((t) => t.seed === ref.video.trace.seed))
for (const { seed, baseline, adaptive, paired } of [batch, holdout]) console.log(seed, { baseline, adaptive, paired })
const report = {
  id: fixture.id,
  configSha256,
  measuredDps: ref.measuredDps,
  ...batch,
  adaptive: { ...batch.adaptive, ...winner },
  holdout,
  training,
  misses,
  example,
}
writeFileSync(join(outputDir(), 'policy.json'), JSON.stringify(report, null, 2) + '\n')

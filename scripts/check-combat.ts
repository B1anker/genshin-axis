// Exercise the real CLI and compare each action/damage sequence with the
// instrumented replay. No character is required to burst on an empty start.
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { matchesReplay } from '../lib/replay.ts'
import { simulate } from '../lib/node/engine.ts'
import { plans } from '../lib/planner.ts'
import { adaptiveVariants } from '../lib/optimizer.ts'
import { recoveryLog } from '../lib/adaptive.ts'
import { parseSample } from '../lib/sample.ts'
import { damageFormula } from '../shared/combat/hit-formula.ts'
import { energyReport } from '../lib/energy.ts'
import { annotateHits } from '../lib/aura.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const dynamic = process.argv.includes('--adaptive')
const queue = [false, true].flatMap((empty) => catalog.characters.map((char) => ({ char, empty })))
const counts: Record<string, number> = { runs: 0, casts: 0, hits: 0, verified: 0, partial: 0, maxError: 0 }
const failures = []
const supports = ['xingqiu', 'bennett', 'fischl', 'sucrose'].map((id) => catalog.characters.find((c) => c.id === id))
async function check(char, empty) {
  const teamBuilds = [char, ...supports.filter((c) => c !== char)].slice(0, 4).map((c) => build(c, catalog))
  // Dedicated regression fixture. No saved builds or optimizer inputs are touched.
  if (dynamic) teamBuilds.find((c) => c.id === 'bennett').weapon = 'favoniussword'
  const input: Record<string, any> = { ...initial(catalog), team: teamBuilds, empty, duration: 45 }
  const { team, base } = prepare(input)
  const choices = plans(team).filter((p) => p.driver === char.id)
  const parent = choices.find((p) => p.title.startsWith('集中爆发')) ?? choices[0]
  const plan = dynamic
    ? adaptiveVariants(parent, team, input.delay).find((v) => v.policy.catch && v.policy.stages.bennett)
    : parent
  assert.ok(plan, '找不到动态候选')
  const raw = await simulate(base + plan.script + '\n', true, undefined, true)
  const plain = await simulate(base + plan.script + '\n', true, undefined, false, raw.seed)
  assert.ok(matchesReplay(plain, raw), '同种子回放与独立样本不符')
  if (dynamic) counts.adjustments = (counts.adjustments ?? 0) + recoveryLog(raw.logs, team).length
  assert.ok(!raw.replay.warning, raw.replay.warning)
  const { hits, actions } = parseSample(raw.replay, team)
  const names = team.map((c) => c.name)
  for (const hit of hits) {
    const result: any = damageFormula(hit, names)
    assert.ok(
      ['match', 'partial'].includes(result.status),
      [hit.frame, hit.ability, JSON.stringify(result.differences), ...result.limits].join(' · '),
    )
    if (result.status === 'match') counts.verified++
    else counts.partial++
    counts.maxError = Math.max(counts.maxError, Math.abs(result.delta))
  }
  const energy = energyReport(raw.replay, team, actions)
  assert.deepEqual(energy.warnings, [])
  annotateHits(hits, raw.replay)
  assert.ok(hits.length && hits.every((h) => h.aura), '存在缺少附着记录的命中')
  counts.runs++
  counts.casts += energy.players.reduce((n, p) => n + p.casts.length, 0)
  counts.hits += hits.length
}
async function worker() {
  while (queue.length) {
    const { char, empty } = queue.shift()
    try {
      await check(char, empty)
    } catch (error) {
      failures.push([char.id, empty ? '零资源' : '满资源', error.message])
    }
  }
}
await Promise.all([worker(), worker(), worker()])
console.log(counts)
if (failures.length) {
  console.error(failures)
  process.exitCode = 1
}

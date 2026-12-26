import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { search, simulate } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { adaptiveVariants, shortlistAdaptive } from '../lib/optimizer.ts'
import { prepareBurst, recoveryLog } from '../lib/adaptive.ts'
import { initial } from '../shared/team/settings.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { cases, adaptiveConfig } from '../scripts/validation/ice.ts'
import report from '../examples/validation/policy.json' with { type: 'json' }

for (const [preset, driver] of [
  ['草行久超绽放', 'nahida'],
  ['冰神双冰双雷', 'anastasya'],
]) {
  test(preset + ' ranks conditional and original rotations on the same trials with all inputs intact', async () => {
    const input = { ...initial(catalog, preset), driver, duration: 40, iterations: 12, empty: true }
    const danica = input.team.find((c) => c.id === 'danica')
    if (danica) danica.weapon = 'favoniusgreatsword'
    input.enemy.particles = 300000
    const saved = structuredClone(input)
    const { team, base } = prepare(input)
    const p = plans(team).find((x) => x.driver === driver)
    const variants = adaptiveVariants(p, team, input.delay)
    const shortlist = shortlistAdaptive(variants, 10)
    assert.ok(shortlist.some((v) => v.policy.catch === 'early'))
    assert.ok(shortlist.some((v) => v.policy.catch === 'critical' && !Object.keys(v.policy.stages).length))
    assert.ok(shortlist.some((v) => v.policy.targets.length > 1 && Object.keys(v.policy.stages).length))
    assert.equal(new Set(variants.map((v) => v.script)).size, variants.length)
    assert.ok(variants.some((v) => v.script.includes('status.favonius-cd')))
    assert.ok(variants.some((v) => v.script.includes('.incomingoff')))
    for (const v of variants) {
      assert.doesNotMatch(v.script, / add stats| add weapon| set_energy|start_energy|ignore_burst_energy/)
      assert.equal(v.driver, driver)
      assert.deepEqual(v.order, p.order)
    }
    const r = await search(input)
    assert.deepEqual(input, saved)
    const retestBase = prepare({ ...input, iterations: r.optimization.retestIterations }).base
    assert.ok(r.config.startsWith(retestBase))
    assert.deepEqual(r.failed, [])
    assert.equal(r.sample.trace.warning, undefined)
    assert.ok(r.optimization.adaptive > 0)
    assert.equal(r.optimization.adaptive, r.ranking.filter((row) => row.kind === 'adaptive').length)
    assert.ok(r.ranking.some((row) => row.kind !== 'adaptive'))
    assert.equal(r.ranking[0].dps, r.best.dps)
    assert.equal(r.best.dps, Math.max(...r.ranking.filter((row) => row.retested).map((row) => row.dps)))
    assert.ok(Number.isSafeInteger(r.optimization.firstSeed))
    const repeat = summary(await simulate(r.config, false, undefined, false, r.optimization.evalSeed))
    assert.ok(Math.abs(repeat.dps - r.best.dps) < 1e-6)
    assert.equal(repeat.iterations, r.optimization.retestIterations)
  })
}

test('the replay records a full gauge wait and stops when the real cooldown ends', async () => {
  const input = { ...initial(catalog, '草行久超绽放'), duration: 30 }
  const { base, team } = prepare(input)
  const id = 'nahida'
  const p = { finish: id, finishHits: 2, cooldown: 90, stages: {}, targets: [id] }
  const code = prepareBurst(p, id)
  // Let the real Q consume energy and recover via many guaranteed particles.
  const config =
    base +
    'active nahida;\nnahida burst;\n' +
    'while .nahida.burst.cd > 80 { nahida attack; }\n' +
    code +
    '\nif .nahida.burst.ready { nahida burst; }\nwait(1800);'
  const raw = await simulate(
    config
      .replace('target lvl=', 'target hp=1000000000000 particle_threshold=1000 particle_drop_count=10 lvl=')
      .replace('workers=2', 'damage_mode_duration=30 workers=2'),
    true,
    undefined,
    true,
  )
  assert.ok(!raw.replay.warning, raw.replay.warning)
  const events = recoveryLog(raw.logs, team)
  assert.equal(events.length, 1)
  const [wait] = events
  assert.equal(wait.kind, 'cd')
  assert.equal(wait.energy, wait.max)
  assert.equal(wait.index, 0)
  const casts = raw.replay.decisions.filter((d) => d.cast)
  assert.equal(casts.length, 2)
  assert.ok(casts[1].frame > wait.frame && casts[1].frame - wait.frame <= 90)
})

test('the published result is one fixed policy chosen by mean DPS, never a per-seed oracle', () => {
  const { config } = cases[0]
  assert.equal(config, adaptiveConfig())
  assert.equal(createHash('sha256').update(config).digest('hex'), report.configSha256)
  const { training, adaptive, holdout } = report
  const selected = training.candidates[training.selected]
  assert.equal(selected.meanDps, Math.max(...training.candidates.map((c) => c.meanDps)))
  assert.deepEqual(selected.policy, adaptive.policy)
  assert.equal(adaptive.config, adaptiveConfig(selected.policy))
  assert.equal(adaptive.config.split('wait(')[0], config.split('wait(')[0])
  const seeds = new Set()
  for (const { seed, count } of [training, report, holdout]) {
    for (let i = seed; i < seed + count; i++) {
      assert.ok(!seeds.has(i))
      seeds.add(i)
    }
  }
  for (const { seed, count, baseline, adaptive, paired, trials } of [report, holdout]) {
    assert.equal(trials.length, count)
    assert.deepEqual(
      trials.map((t) => t.seed),
      Array.from({ length: count }, (_, i) => i + seed),
    )
    assert.equal(trials.filter((t) => t.q < 6 && t.newQ === 6).length, paired.recovered)
    assert.equal(trials.filter((t) => t.q === 6 && t.newQ < 6).length, paired.lost)
    assert.equal(baseline.counts[6] + paired.recovered - paired.lost, adaptive.counts[6])
    const gain = trials.reduce((s, t) => s + t.newDps - t.dps, 0) / count
    assert.ok(Math.abs(gain - paired.gainedDps) < 1e-5)
    assert.ok(Math.abs(gain - adaptive.meanDps + baseline.meanDps) < 1e-5)
    assert.ok(gain > paired.ci95 && paired.ci95 > 0)
  }
  for (const { seed, newQ } of report.trials) {
    const misses = report.misses.filter((w) => w.seed === seed)
    assert.equal(misses.length, 6 - newQ)
    assert.ok(misses.every((w) => w.deficit > 0 || w.cd > 0))
  }
})

test('a decimal first seed reproduces the search, diagnostics and separate winning replay', async () => {
  const input = {
    ...initial(catalog, '雷神国家队'),
    driver: 'raidenshogun',
    duration: 20,
    iterations: 8,
    firstSeed: '18446744073709551615',
  }
  const copy = structuredClone(input)
  for (const firstSeed of [null, -1, 0.5, 2 ** 53, '', '01', '+2', '1e3', '18446744073709551616', {}, []]) {
    assert.throws(() => prepare({ ...input, firstSeed }), /首种子/)
  }
  const first = await search(input)
  const second = await search({ ...input, firstSeed: first.optimization.firstSeed })
  assert.deepEqual(input, copy)
  assert.equal(first.optimization.firstSeed, input.firstSeed)
  assert.deepEqual(first.optimization.diagnostics, [{ driver: input.driver, seed: '7', traced: true, failed: false }])
  assert.equal(first.sample.seed, '11')
  assert.ok(first.sample.dps > 0)
  const replay = await simulate(first.config, true, undefined, true, first.sample.seed)
  assert.equal(first.sample.dps, replay.dps)
  assert.equal(first.sample.totalDamage, replay.total_damage)
  assert.deepEqual(first.failed, [])
  assert.equal(first.config, second.config)
  assert.deepEqual(first.ranking, second.ranking)
  assert.deepEqual(first.best, second.best)
  assert.deepEqual(first.optimization.diagnostics, second.optimization.diagnostics)
  assert.deepEqual(first.sample.actions, second.sample.actions)
  assert.deepEqual(first.sample.hits, second.sample.hits)
  assert.deepEqual(first.sample.trace.bursts, second.sample.trace.bursts)
  assert.equal(first.sample.totalDamage, second.sample.totalDamage)
}, 30000)

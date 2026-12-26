import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare, Invalid } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { search, simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const example = (name?: string): any => ({ ...initial(catalog, name), duration: 40, iterations: 12 })
const approx = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b)

test('only supported characters, weapons, stats and bounded numeric inputs can reach gcsim', () => {
  for (const mutate of [
    (v) => (v.team[1].id = v.team[2].id),
    (v) => (v.team[0].weapon = v.team[1].weapon),
    (v) => (v.team[0].weapon += '"; import "bad'),
    (v) => (v.enemy.res.pyro = '1; target'),
    (v) => (v.team[0].talents[2] = 13),
    (v) => (v.team[0].pieces[2].main = 'constructor'),
    (v) => (v.team[0].pieces[2].subs[1][0] = v.team[0].pieces[2].main),
    (v) => (v.iterations = 50000),
    (v) => (v.particleDelay = 0),
    (v) => (v.particleDelay = 181),
    (v) => (v.particleDelay = 33.5),
    (v) => (v.particleDelay = '60'),
    (v) => v.team.splice(0, 2, ...catalog.characters.slice(0, 2).map((c) => build(c, catalog))),
  ]) {
    const v = example()
    mutate(v)
    assert.throws(() => prepare(v), Invalid)
  }
})

test('particle timing only changes travel, preserving existing builds in both engines', async () => {
  for (const name of ['刻菲激化', '米提亚星超导']) {
    const input = example(name)
    const { team, base } = prepare({ ...input, particleDelay: 62 })
    assert.equal(base.match(/set_particle_delay/g).length, 4)
    assert.deepEqual(team, prepare(input).team)
    assert.equal(base.replace(/^set_particle_delay.*;\n/gm, ''), prepare(input).base)
    const sample = await simulate(base + plans(team)[0].script, true, undefined, true)
    assert.ok(!sample.replay.warning, sample.replay.warning)
    assert.ok(sample.replay.logs.some((e) => e.msg === 'particle' && e.frame - e.logs.produced === 62))
  }
})

test('independent resistances, 2+2, percent units and traversal of all permutations', () => {
  const cfg = example()
  cfg.team[0].sets[1] = 'noblesseoblige'
  cfg.enemy.res.electro = -20
  cfg.enemy.res.physical = 70
  const { base, team } = prepare(cfg)
  assert.match(base, /electro=-0.2 /)
  assert.match(base, /physical=0.7 /)
  assert.doesNotMatch(base, / resist=/)
  assert.match(base, /electro%=0.466/)
  assert.match(base, /raidenshogun add set="noblesseoblige" count=2/)
  assert.match(base, /raidenshogun add set="emblemofseveredfate" count=2/)
  const p = plans(team, true)
  assert.equal(p.length, 96)
  assert.equal(new Set(p.map((x) => x.script)).size, 96)
  for (const c of team) assert.equal(new Set(p.filter((x) => x.driver === c.id).map((x) => x.order.join())).size, 6)
})

test('a real first hit reconstructs from talent, buffs, level defense, resistance and crit', async () => {
  for (const [electro, mult] of [
    [-20, 1.1],
    [10, 0.9],
    [70, 0.3],
    [100, 0.2],
  ]) {
    const cfg = example()
    cfg.enemy.res.electro = electro
    const { base } = prepare(cfg)
    const config = base + 'active raidenshogun;\nraidenshogun skill;\nwhile 1 { raidenshogun attack; }\n'
    const { hits } = parseSample(await simulate(config, true))
    const h = hits.find((h) => h.element === 'electro')
    const c = h.calc
    approx(c.talent, 1.9924)
    approx(c.def_mod, 190 / 390)
    approx(c.res_mod, mult)
    approx(h.damage, c.total_scaling * c.talent * (1 + c.bonus_dmg) * c.def_mod * mult * (h.crit ? 1 + c.cd : 1))
  }
})

test('national search runs four drivers and reconciles per-character and total damage', async () => {
  const cfg = example()
  const r = await search(cfg)
  assert.deepEqual(r.failed, [])
  assert.equal(r.optimization.initialCount, 16)
  assert.equal(r.ranking.length, 16 + r.refined)
  assert.equal(r.refined, r.optimization.timed)
  assert.ok(r.optimization.timed > 0)
  assert.equal(r.optimization.traced, 4)
  assert.ok(r.best.dps >= r.firstPass)
  assert.equal(new Set(r.ranking.map((x) => x.driver)).size, 4)
  assert.equal(r.ranking[0].dps, r.best.dps)
  assert.equal(r.best.dps, Math.max(...r.ranking.filter((x) => x.retested).map((x) => x.dps)))
  assert.equal(r.optimization.retested, true)
  assert.equal(r.best.iterations, r.optimization.retestIterations)
  approx(r.best.dps * cfg.duration, r.best.total)
  approx(
    r.best.dps,
    r.best.characters.reduce((a, c) => a + c.dps, 0),
  )
  assert.ok(r.best.characters.some((c) => c.reactions.vaporize > 0))
  assert.ok(r.sample.actions.some((a) => a.action === 'swap'))
  assert.equal(r.sample.trace.warning, undefined)
  assert.equal(r.sample.trace.frames, r.best.duration * 60)
  assert.equal(r.sample.trace.players.length, 4)
  assert.ok(r.sample.effects.some((e) => e.kind === 'set'))
  assert.ok(r.sample.hits.some((h) => h.calc?.talent > 0))
  assert.equal(r.sample.hits.filter((h) => h.damage > 0 && !h.calc).length, 0)
})

test('multi-target, zero energy, fixed driver, bloom to hyperbloom and actual damage events', async () => {
  const cfg = example('草行久超绽放')
  cfg.driver = 'nahida'
  cfg.empty = true
  cfg.enemy.count = 3
  cfg.enemy.particles = 250000
  cfg.enemy.immune = true
  const r = await search(cfg)
  assert.deepEqual(r.failed, [])
  assert.ok(r.ranking.every((c) => c.driver === 'nahida'))
  assert.match(r.config, /start_energy=0/)
  assert.equal(r.config.match(/freeze_resist=1/g).length, 3)
  assert.equal(new Set(r.sample.hits.map((h) => h.target)).size, 3)
  assert.ok(r.best.characters.some((c) => c.reactions.bloom > 0))
  assert.ok(r.best.characters[2].reactions.hyperbloom > 0)
  assert.ok(r.sample.hits.some((h) => h.index === 2 && h.reaction === 'hyperbloom'))
  assert.ok(!r.sample.actions.some((a) => a.frame < 60 && a.action === 'burst'))
})

test('paired presets change only Raiden artifacts and clear conflicting substats', () => {
  const a = initial(catalog, '雷神绫人 · 常规')
  const b = initial(catalog, '雷神绫人 · 三精通')
  for (const piece of b.team[0].pieces.slice(2)) {
    assert.equal(piece.main, 'em')
    assert.equal(piece.value, 187)
    assert.ok(piece.subs.every(([key, n]) => key !== 'em' || !n))
  }
  b.team[0].pieces.splice(2, 3, ...a.team[0].pieces.slice(2))
  assert.deepEqual(a, b)
})

test('deep search keeps all first-pass results and refines the selected driver', async () => {
  const cfg = { ...example('奥黛塔星扩散'), driver: 'sucrose', deep: true }
  const r = await search(cfg)
  assert.deepEqual(r.failed, [])
  const candidates = new Set(
    plans(prepare(cfg).team, true)
      .filter((p) => p.driver === cfg.driver)
      .map((p) => p.script),
  )
  assert.equal(r.ranking.length, candidates.size + r.refined)
  const refinements = r.refined - r.optimization.timed
  assert.ok(refinements >= 2 && refinements <= 6)
  const timing = r.optimization.timed - r.optimization.policy
  assert.ok(timing > 0 && timing <= 22)
  assert.ok(r.optimization.policy > 0 && r.optimization.policy <= 16)
  assert.equal(r.optimization.policy, r.ranking.filter((p) => p.kind === 'policy').length)
  assert.ok(r.ranking.every((x) => x.driver === cfg.driver))
  assert.ok(r.ranking.some((x) => x.title.endsWith('缩短连段')))
  assert.ok(r.ranking.some((x) => x.title.endsWith('延长连段')))
  assert.ok(r.best.dps >= r.firstPass)
  assert.ok(r.ranking.some((x) => x.retested && x.dps === r.firstPass))
  assert.equal(r.ranking[0].dps, r.best.dps)
  assert.equal(typeof r.best.adjust, 'undefined')
})

test('the search evaluates both Durin forms under equal conditions', async () => {
  const cfg = { ...example('杜林双形态'), driver: 'fischl' }
  const r = await search(cfg)
  assert.deepEqual(r.failed, [])
  for (const form of ['白龙', '黑龙']) assert.ok(r.ranking.some((x) => x.title.endsWith(form)))
  assert.match(r.config, /durin skill, (skill|attack);/)
  // The rain swords may leave Hydro for every hit of this follow-up.
  // gcsim then has only the reaction-tagged source and no plain entry.
  const skill = r.best.title.endsWith('白龙') ? 'Confirmation of Purity' : 'Denial of Darkness'
  const sources = r.best.characters[0].sources
  assert.ok((sources[skill] ?? 0) + (sources[skill + ' (vaporize)'] ?? 0) > 0)
})

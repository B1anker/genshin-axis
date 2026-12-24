import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { simulate } from '../lib/node/engine.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'
import { parseSample } from '../lib/sample.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { damageFormula } from '../shared/combat/hit-formula.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'

const event = (type, logs, index = 0) => ({ event: type, frame: 60, char_index: index, logs })
const damage = {
  abil: 'Passion Overload (Press)',
  ele: 'pyro',
  source_frame: 10,
  target: 1,
  damage: 100,
  'attack-tag': 4,
}

for (const [tag, ids] of [
  [30, ['flins', 'ineffa', 'xingqiu', 'yelan']],
  [31, ['zibai', 'columbina', 'xingqiu', 'zhongli']],
  [35, ['sucrose', 'sandrone', 'kaeya', 'diona']],
] as [number, string[]][]) {
  test('real two-target shared reaction contributions for tag ' + tag, async () => {
    verify()
    const input = initial(catalog)
    input.team = ids.map((id) =>
      build(
        catalog.characters.find((c) => c.id === id),
        catalog,
      ),
    )
    input.duration = 30
    input.enemy.count = 2
    const { base, team } = prepare(input)
    const script = plans(team).find((p) => p.driver === ids[0]).script
    const sample = await simulate(base + script + '\n', true, undefined, false, 1)
    const { hits } = parseSample(sample)
    const names = team.map((c) => c.name)
    const checkFormula = (hit) => {
      const formula = damageFormula(hit, names)
      assert.ok(Math.abs(formula.delta) < 1e-7)
      assert.deepEqual(formula.differences, [])
      return formula
    }
    const shared = hits.filter((h) => h.tag === tag)
    assert.equal(new Set(shared.map((h) => h.target)).size, 2)
    for (const h of shared) {
      assert.ok(h.contributors?.length)
      const total = h.contributors.reduce((s, p) => s + p.damage * p.mult, 0)
      assert.ok(Math.abs(total - h.calc.base_dmg) < 1e-6)
      assert.ok(h.contributors.every((p) => p.level > 0 && Number.isFinite(p.em)))
      assert.equal(h.calc.em, undefined)
      const formula = checkFormula(h)
      assert.equal(formula.status, 'partial')
      assert.ok(formula.limits.includes('基础伤害加成只记录了合计。'))
      for (const [i, part] of h.contributors.entries()) {
        assert.equal(part.base_damage_mods, undefined)
        assert.equal(part.mult, [0.6, 0.3, 0.05, 0.05][i])
        assert.ok(formula.symbolic.includes(names[part.index] + '权重'))
      }
    }
    for (const hit of hits.filter((h) => [32, 33, 34, 36, 37].includes(h.tag))) {
      assert.equal(hit.contributors, undefined)
      assert.ok(hit.calc.char_lvl > 0)
      assert.equal(hit.calc.base_damage_mods, undefined)
      checkFormula(hit)
    }
  })
}

test('accepts only executed actions and enemy damage, keeping zero damage applications', () => {
  const seed = '18441403087643953027'
  const sample = parseSample({
    seed,
    logs: [
      event('action', {}),
      event('action', { action: 'swap' }, 2),
      event('action', { action: 'burst' }, 2),
      event('damage', { ...damage, damage_pre_shield: 200 }),
      event('damage', { ...damage, target: 0 }),
      event('damage', damage, -1),
      event('damage', { ...damage, damage: 0 }),
    ],
  })
  assert.equal(sample.seed, seed)
  assert.deepEqual(sample.actions, [
    { frame: 60, index: 2, action: 'swap' },
    { frame: 60, index: 2, action: 'burst' },
  ])
  assert.equal(sample.hits.length, 1)
  assert.equal(sample.hits[0].damage, 0)
  assert.equal(sample.hits[0].reaction, '')
})

test('matches overlapping damage and calc entries by origin and target', () => {
  const calc = { target: 1, abil: damage.abil, src_frame: 10, damage: 100, em: 123, talent: 2 }
  const { hits } = parseSample({
    logs: [
      event('damage', { ...damage, amp: 'vaporize' }),
      event('damage', { ...damage, target: 2 }),
      event('calc', { ...calc, target: 2, res_mod: 0.25 }),
      event('calc', { ...calc, res_mod: 0.9 }),
      event('damage', { ...damage, cata: 'aggravate' }),
      event('damage', { ...damage, 'attack-tag': 17 }),
      event('damage', { ...damage, 'attack-tag': 29 }),
    ],
  })
  assert.deepEqual(
    hits.map((h) => h.reaction),
    ['vaporize', '', 'aggravate', 'overload', 'hyperbloom'],
  )
  assert.equal(hits[0].calc.em, 123)
  assert.equal(hits[0].calc.res_mod, 0.9)
  assert.equal(hits[1].calc.res_mod, 0.25)
  assert.equal(hits[2].calc, undefined)
})

test('real combat sample distinguishes hold from tap and retains hit calculations', async () => {
  verify()
  const cfg = readFileSync(new URL('../examples/mastery.txt', import.meta.url), 'utf8')
  const original = await simulate(cfg, true)
  const { hits, actions } = parseSample(original)
  assert.ok(actions.some((a) => a.index === 2 && a.action === 'hold'))
  assert.ok(actions.some((a) => a.index === 0 && a.action === 'skill'))
  const enemyDamage = original.logs.filter((e) => e.event === 'damage' && e.logs.target > 0)
  assert.equal(hits.length, enemyDamage.length)
  assert.ok(hits.length > 0)
  assert.ok(
    hits.filter((h) => h.tag === 4).every((h) => Number.isFinite(h.calc?.def_mod) && Number.isFinite(h.calc?.res_mod)),
  )
})

test('incomplete or mismatched group data never substitutes another character’s stats', () => {
  const base = { ...damage, abil: 'lunarcharged', source_frame: 60, 'attack-tag': 30 }
  const contributor = {
    target: 1,
    damage: 100,
    mult: 0.6,
    em: 120,
    cr: 0.5,
    cd: 0.8,
    crit: false,
    contrib_map: [true, true],
  }
  const first = { ...event('element', contributor), msg: 'lunarcharged contributor 1' }
  const second = {
    ...event('element', { ...contributor, damage: 50, mult: 0.3 }, 1),
    msg: 'lunarcharged contributor 2',
  }
  const parse = (events, flat = 75) =>
    parseSample({
      logs: [
        ...events,
        event('damage', base),
        event('calc', { ...base, flat_dmg: flat, base_dmg: flat, em: 0, cr: 1, char_lvl: 0 }),
      ],
    }).hits[0]
  assert.deepEqual(
    parse([first, second]).contributors.map((p) => p.index),
    [0, 1],
  )
  for (const h of [
    parse([first]),
    parse([second]),
    parse([first, second], 99),
    parse([{ ...first, frame: 59 }, second]),
    parse([first, { ...second, logs: { ...second.logs, target: 2 } }]),
    parse([first, { ...second, char_index: 0 }]),
    parse([first, { ...second, msg: 'another contributor 2' }]),
  ]) {
    assert.equal(h.shared, true)
    assert.equal(h.contributors, undefined)
    assert.equal(h.calc.char_lvl, undefined)
    assert.equal(h.calc.em, undefined)
    assert.equal(h.crit, undefined)
  }
})

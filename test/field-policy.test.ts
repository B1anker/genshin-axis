import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { canPrecastSkill, fieldStop, hasFieldRule } from '../lib/field-policy.ts'
import { plans } from '../lib/planner.ts'

function rotation(input, driver, title = '集中爆发') {
  const { base, team } = prepare(input)
  const parent = plans(team).find((p) => p.driver === driver && p.title === title)
  const replay = async (script: string, seed = 53) => {
    const raw = await simulate(base + script + '\n', true, undefined, true, seed)
    assert.ok(!raw.replay.warning, raw.replay.warning)
    return parseSample(raw, team)
  }
  return { parent, replay }
}

test('field checks are optional, can combine a stance with a support condition and work on ordinary drivers', () => {
  assert.equal(fieldStop('lohen'), '')
  assert.equal(fieldStop('sucrose', { guard: true }), '')
  assert.equal(hasFieldRule('constructor'), false)
  assert.match(fieldStop('arlecchino', { guard: true }), /bolratio < 0\.3/)
  const exit = '.yelan.status.yelanburst == 0 && .yelan.burst.ready'
  const combined = fieldStop('hutao', { guard: true, exit })
  assert.ok(combined.includes('.hutao.status.paramita') && combined.includes('|| (' + exit + ')'))
  const { parent } = rotation(initial(catalog, '菲谢尔双魔导'), 'sucrose', '循环补能')
  const field = { exit: '.xingqiu.burst.ready' }
  const stop = fieldStop('sucrose', field)
  assert.ok(stop && !parent.script.includes(stop))
  // The same handoff is possible during the main combo and period padding.
  const [turn, fill] = parent.adjust({ field }).script.split('while f() - startFrame')
  assert.ok(turn.includes(stop) && fill.includes(stop))
})

test('opening E is independent from the ability that gates field attacks', () => {
  for (const id of ['raidenshogun', 'kamisatoayaka', 'tartaglia', 'cyno']) {
    assert.ok(hasFieldRule(id) && canPrecastSkill(id), id)
  }
  for (const id of ['lohen', 'hutao', 'wanderer', 'wriothesley', 'chasca', 'ifa']) {
    assert.ok(!canPrecastSkill(id), id)
  }
})

test('each declared field state really opens a damaging turn in Axis', async () => {
  for (const c of catalog.characters.filter((c) => hasFieldRule(c.id))) {
    const input = initial(catalog, '洛恩双魔导')
    input.team[0] = build(c, catalog)
    const { parent, replay } = rotation(input, c.id)
    const sample = await replay(parent.adjust({ field: { guard: true } }).script)
    assert.ok(
      sample.actions.some((a) => a.index === 0 && ['attack', 'high_plunge'].includes(a.action)),
      c.id,
    )
    assert.ok(sample.actions.at(-1).frame > 50 * 60, c.id)
  }
})

test('the guarded policy stops inside N3, keeps the follow-up skill and makes progress on a cold start', async () => {
  for (const empty of [false, true]) {
    const { parent, replay } = rotation({ ...initial(catalog, '洛恩双魔导'), empty }, 'lohen')
    const physical = (h) => h.index === 0 && h.tag === 1 && h.element === 'physical' && h.damage > 0
    const baseline = await replay(parent.script)
    const guarded = await replay(parent.adjust({ field: { guard: true } }).script)
    assert.ok(baseline.hits.some(physical))
    assert.ok(!guarded.hits.some(physical))
    assert.ok(guarded.hits.some((h) => h.index === 0 && h.ability.startsWith('Etched Into Bone')))
    assert.ok(guarded.actions.at(-1).frame > 55 * 60)
  }
})

test('Windfavored explicitly ends on a cold start so the next supports can take the field', async () => {
  const input = { ...initial(catalog), empty: true }
  input.team = ['wanderer', 'xingqiu', 'yelan', 'bennett'].map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  const { parent, replay } = rotation(input, 'wanderer', '短轴快切')
  const { actions } = await replay(parent.adjust({ field: { guard: true } }).script)
  const entry = actions.findIndex((a) => a.index === 0 && a.action === 'skill')
  assert.ok(entry >= 0)
  const exit = actions.findIndex((a, i) => i > entry && a.index !== 0)
  assert.ok(exit > entry)
  assert.equal(actions[exit - 1].action, 'skill')
  assert.ok(actions.at(-1).frame > 55 * 60)
})

test('two energy-recovery normals plus N3 cannot queue a charge after Ayaka wraps to N1', async () => {
  const { parent, replay } = rotation({ ...initial(catalog, '神鹤万心'), empty: true }, 'kamisatoayaka', '短轴快切')
  const plan = parent.adjust({
    sequence: ['shenhe', 'sangonomiyakokomi', 'kaedeharakazuha'],
    shift: -1,
    recovery: { stages: {}, finish: 'kamisatoayaka', finishHits: 2 },
  })
  const { actions } = await replay(plan.script, 10117)
  const sequence = actions.map((a) => (a.index === 0 ? a.action : '-')).join(' ')
  assert.match(sequence, /attack attack attack attack attack -/)
  assert.match(sequence, /attack charge/)
})

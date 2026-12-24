import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { applyTeamTier } from '../shared/team/quick-build.ts'
import { build } from '../shared/team/builds.ts'
import { mechanicBreakdown } from '../shared/combat/timeline.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { adaptiveVariants } from '../lib/optimizer.ts'
import { search, simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'

function ice(cons = 0) {
  const input = initial(catalog, '冰神双冰双雷')
  input.team = applyTeamTier(input.team, 'c6_30', catalog)
  input.team[3].cons = cons
  input.iterations = 8
  return input
}
const member = (id) =>
  build(
    catalog.characters.find((c) => c.id === id),
    catalog,
  )
const shields = (logs) =>
  logs.filter(
    (e) =>
      e.event === 'shield' && e.logs.name === 'Danica Skill' && ['shield added', 'shield overridden'].includes(e.msg),
  )

test('support Danica opens before every setup, even when a timing change requests her last', async () => {
  const { team, base } = prepare(ice())
  const candidates = plans(team, true).filter((p) => p.driver === 'anastasya')
  assert.ok(candidates.some((p) => p.title === '奥黛塔二段战技'))
  assert.ok(candidates.some((p) => p.title.includes('上盾快切')))
  for (const p of candidates) {
    const reordered = p.adjust({ sequence: ['odette', 'mitya', 'danica'] })
    assert.deepEqual(reordered.order, ['danica', 'odette', 'mitya'])
    assert.equal(p.order[0], 'danica')
    assert.match(p.script, /^active danica;/)
  }
  for (const script of new Set<string>(candidates.map((p) => p.script))) {
    const raw = await simulate(base + script + '\n', true)
    const { actions } = parseSample(raw)
    const first = actions.find((a) => a.index === 0 && a.action === 'hold')
    const entry = shields(raw.logs)[0]
    assert.ok(entry && entry.frame < first.frame && first.frame < entry.logs.expiry, script)
    assert.equal(actions[0].index, 3)
    assert.equal(actions[0].action, 'skill')
  }
})

test('a single anchor protects three consecutive C6 Anastasya turns, including shield refreshes', async () => {
  const { base, team } = prepare(ice())
  const p = plans(team).find((p) => p.driver === 'anastasya' && p.title.includes('上盾快切'))
  const raw = await simulate(base + p.script + '\n', true, undefined, true)
  assert.ok(!raw.replay.warning, raw.replay.warning)
  for (const run of [raw, raw.replay]) {
    const { actions } = parseSample(run, team)
    const casts = actions.filter((a) => a.index === 3 && a.action === 'skill')
    const guards = shields(run.logs)
    assert.deepEqual(
      casts.map((a) => a.variant),
      [undefined, 'danica_entry', 'danica_entry', 'danica_entry'],
    )
    assert.deepEqual(
      casts.slice(1).map((a) => a.frame),
      guards.map((e) => e.frame),
    )
    assert.ok(guards.slice(1).every((g, i) => g.frame < guards[i].logs.expiry && g.frame - guards[i].frame >= 16 * 60))
    assert.ok(
      actions
        .filter((a) => a.index === 0 && a.action === 'hold')
        .every((a) => guards.some((g) => g.frame < a.frame && a.frame < g.logs.expiry)),
    )
  }
})

test('C1 uses real Will with an empty start, C2+ gains the opening shield directly', async () => {
  for (const cons of [1, 2, 6]) {
    const { base, team } = prepare({ ...ice(cons), empty: true })
    const p = plans(team).find((p) => p.driver === 'anastasya' && p.title === '集中爆发')
    const raw = await simulate(base + p.script + '\n', true)
    const { actions } = parseSample(raw, team)
    const first = shields(raw.logs)[0]
    assert.ok(first.frame < actions.find((a) => a.action === 'hold').frame)
    assert.equal(first.frame === actions[0].frame, cons >= 2)
    assert.equal(
      actions.find((a) => a.frame === first.frame && a.action === 'skill').variant,
      cons >= 2 ? 'danica_guard' : 'danica_entry',
    )
    assert.ok(!actions.some((a) => a.index === 3 && a.action === 'charge'))
  }
})

test('catching particles can trigger Protect early and still cast the planned guard burst', async () => {
  const { base, team } = prepare({ ...initial(catalog, '冰神双冰双雷'), duration: 45, empty: true })
  const parent = plans(team).find((p) => p.driver === 'mitya' && p.title.includes('护卫爆发'))
  const p = adaptiveVariants(parent, team, 12).find(
    (v) => v.policy.catch === 'critical' && v.policy.targets.includes('danica'),
  )
  const raw = await simulate(base + p.script + '\n', true)
  const catchEvent = raw.logs.find((e) => e.event === 'user' && e.msg.startsWith('recovery swap danica '))
  assert.ok(catchEvent)
  const { actions } = parseSample(raw)
  const entry = actions.findIndex((a) => a.frame >= catchEvent.frame && a.variant === 'danica_entry')
  assert.ok(entry > 0)
  assert.equal(actions[entry + 1].index, 3)
  assert.equal(actions[entry + 1].action, 'burst')
})

test('when no ally can charge the anchor, use bounded real normals and swap out before returning', async () => {
  const input = ice()
  input.team = ['hutao', 'yelan', 'xingqiu', 'danica'].map(member)
  const { team, base } = prepare({ ...input, empty: true })
  const p = plans(team).find((p) => p.driver === 'hutao' && p.title === '短轴快切')
  const raw = await simulate(base + p.script + '\n', true)
  const guard = shields(raw.logs)[0]
  const { actions, hits } = parseSample(raw, team)
  assert.ok(guard.frame < actions.find((a) => a.index === 0 && a.action === 'skill').frame)
  assert.equal(actions.filter((a) => a.index === 3 && a.action === 'attack' && a.frame < guard.frame).length, 4)
  assert.ok(hits.some((h) => h.index === 3 && h.ability.startsWith('Storm Anchor Normal')))
})

test('automatic search protects the first carry turn even if the only other shield Q starts empty', async () => {
  const input = ice()
  input.team = ['danica', 'odette', 'sucrose', 'baizhu'].map(member)
  input.emptyById = { baizhu: true }
  input.duration = 20
  const auto = await search(input)
  assert.equal(auto.optimization.reserveGuard, true)
  assert.ok(auto.ranking.every((p) => p.driver !== 'danica' && p.order[0] === 'danica'))
  assert.ok(auto.sample.effects.some((e) => e.key === 'danica-shield'))
  const manual = await search({ ...input, driver: 'danica' })
  assert.equal(manual.best.driver, 'danica')
  assert.equal(manual.optimization.reserveGuard, false)
  assert.ok(manual.sample.hits.some((h) => h.ability.startsWith('Will to Purge')))
})

test('support shield bursts survive E-only refinements only at the required constellation', () => {
  for (const [id, cons] of [
    ['thoma', 0],
    ['dahlia', 0],
    ['baizhu', 0],
    ['beidou', 1],
    ['yanfei', 4],
  ] as const) {
    for (const level of new Set([0, cons])) {
      const team = ['hutao', 'yelan', 'xingqiu', id].map(member)
      team[3].cons = level
      const p = plans(team).find((p) => p.driver === 'hutao' && p.title === '短轴快切')
      assert.equal(p.adjust({ skip: id }).script.includes(id + ' burst;'), level >= cons, id + ' C' + level)
    }
  }
})

test('shield coverage shows the first real shield and counts overlaps only once', () => {
  const effects = [
    { key: 'danica-maid-defend', start: 1, end: 600 },
    { start: 180, end: 420, shield: true },
    { start: 60, end: 240, shield: true },
    { start: 480, end: 660, shield: true },
  ]
  assert.deepEqual(mechanicBreakdown({ hits: [], effects }, [], 10), [
    { frame: 60, label: '首次上盾 1.00s · 全场覆盖 80.0%' },
  ])
})

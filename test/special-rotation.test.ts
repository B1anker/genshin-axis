import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { plans } from '../lib/planner.ts'
import { simulate } from '../lib/node/engine.ts'
import { prepare } from '../lib/config.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'
import { build } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import catalog from '../public/catalog.json' with { type: 'json' }

verify()
// Exercise the generated policies unchanged, including checks made between
// animations. Count actual casts and resource debits from the simulator.
async function run(ids, title, empty, driver = 0) {
  const members = ids.split(' ').map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  const { team, base } = prepare({ ...initial(catalog), team: members, duration: 45, iterations: 8, empty })
  const plan = plans(team).find((p) => p.driver === team[driver].id && p.title === title)
  const data = await simulate(base + plan.script + '\n', true)
  const events = data.logs.filter((x) => x.char_index === 0)
  const moves = events.filter((x) => x.event === 'action' && x.logs.action && x.logs.action !== 'swap')
  return {
    moves: moves.map((x) => x.logs.action),
    bursts: moves.filter((x) => x.logs.action === 'burst').map((x) => x.frame),
    hits: events.filter((x) => x.event === 'damage').map((x) => x.logs.abil),
    debits: (source) => events.filter((x) => x.event === 'energy' && x.logs.source === source).map((x) => x.logs),
    spirit: events.filter((x) => x.msg === 'fighting spirit consumed').map((x) => x.logs.amount),
  }
}

const iceTeam = 'skirk furina escoffier shenhe'

test('Skirk can open with Ruin when full, or tap E and enhance normals from zero', async () => {
  const full = await run(iceTeam, '集中爆发', false)
  assert.deepEqual(full.moves.slice(0, 3), ['burst', 'skill', 'attack'])
  assert.equal(full.debits('skirk-burst-ruin')[0].pre_drain, 100)
  assert.ok(full.hits.includes('Havoc: Ruin (Final)'))
  const empty = await run(iceTeam, '集中爆发', true)
  assert.deepEqual(empty.moves.slice(0, 3), ['skill', 'burst', 'attack'])
  assert.equal(empty.debits('skirk-skill')[0].pre_recovery, 0)
  assert.ok(empty.hits.includes('Normal (Skill) 0'))
  assert.ok(empty.hits.includes('Charge (Skill) 0'))
  for (const { bursts } of [full, empty]) {
    assert.ok(bursts.length >= 2)
    assert.ok(bursts.slice(1).every((frame, i) => frame - bursts[i] >= 900))
  }
})

test('off-field Skirk charges with hold E and saves her Q for Ruin', async () => {
  for (const empty of [false, true]) {
    const result = await run(iceTeam, '集中爆发', empty, 1)
    assert.equal(result.moves[0], empty ? 'skill' : 'burst')
    assert.ok(result.debits('skirk-skill-hold').length > 0)
    assert.equal(result.debits('skirk-skill').length, 0)
    const costs = result.debits('skirk-burst-ruin')
    assert.ok(costs.length > 0)
    assert.ok(costs.every((x) => x.pre_drain >= 50 && x.post_drain === 0))
    assert.ok(result.hits.includes('Havoc: Ruin (Final)'))
  }
})

test('Mavuika builds Fighting Spirit, respects 18 s cooldown and consumes at least 100', async () => {
  for (const empty of [false, true]) {
    const { spirit, bursts } = await run('mavuika bennett xilonen citlali', '短轴快切', empty)
    assert.ok(bursts.length >= 2)
    assert.equal(bursts.length, spirit.length)
    assert.ok(spirit.every((value) => value >= 100 && value <= 200))
    if (empty) assert.ok(spirit[0] < 200)
    else assert.equal(spirit[0], 200)
    assert.ok(bursts.slice(1).every((frame, i) => frame - bursts[i] >= 1080))
  }
})

for (const [party, hit] of [
  ['flins ineffa columbina sucrose', 'Thunderous Symphony'],
  ['varesa iansan xianyun furina', 'Volcano Kablam'],
]) {
  const id = party.split(' ')[0]
  test(id + ' can reserve 30-energy bursts for the special window from either start', async () => {
    for (const empty of [false, true]) {
      const sample = await run(party, '短轴快切', empty)
      const costs = sample.debits(id + '-burst-energy-drain')
      assert.ok(costs.length > 0)
      assert.ok(costs.every((x) => x.pre_drain >= 30 && Math.abs(x.pre_drain - x.post_drain - 30) < 1e-6))
      assert.ok(sample.hits.includes(hit))
    }
    const normal = await run(party, '集中爆发', false)
    const first = normal.debits(id + '-burst-energy-drain')[0]
    assert.equal(first.pre_drain, first.max_energy)
    assert.equal(first.post_drain, 0)
  })
}

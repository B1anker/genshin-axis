import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { energyEvents } from '../lib/energy-events.ts'
import { productionGroups, energyTracks } from '../shared/combat/energy-tracks.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
async function run(preset: string, script: string, change?: (input: any) => void) {
  const input = initial(catalog, preset)
  input.duration = 20
  input.enemy.particles = 0
  change?.(input)
  const { team, base } = prepare(input)
  const config = base + script + '\nwait(1300);\n'
  const sample = await simulate(config, true, undefined, true)
  assert.ok(!sample.replay.warning, sample.replay.warning)
  const events = energyEvents(sample.replay, team)
  // The command without frame snapshots still records production and pickup.
  const plain = await simulate(config, true, undefined, false, sample.seed)
  assert.deepEqual(events, energyEvents({ ...plain, frames: input.duration * 60 }, team))
  return events
}

test('Bennett funnels Pyro particles to Xiangling with the logged ER and field multipliers', async () => {
  const rows = await run('雷神国家队', 'active bennett; bennett skill; xiangling attack:5;', (s) => (s.empty = true))
  const e = rows.find((r) => r.key === 'bennett')
  const grouped = productionGroups(rows).find((x) => x.element === 'pyro')
  assert.equal(grouped.count, e.count)
  assert.deepEqual(grouped.batches, [e])
  assert.deepEqual([e.kind, e.source, e.active, e.element, e.frame - e.produced], ['skill', 2, 3, 'pyro', 80])
  assert.deepEqual(
    e.recipients.map((r) => r.index),
    [0, 1, 2, 3],
  )
  for (const r of e.recipients) {
    const expected = (r.index >= 2 ? 3 : 1) * (r.index === 3 ? 1 : 0.6) * r.er * e.count
    assert.equal(r.active, r.index === 3)
    assert.equal(r.amount, expected)
    assert.ok(Math.abs(r.delta - expected) < 1e-8)
    assert.equal(r.post - r.pre, r.delta)
    assert.equal(r.overflow, 0)
  }
})

test('last-second skill records production without inventing the catcher or the energy', async () => {
  const rows = await run('雷神国家队', 'active bennett; wait(1150); bennett skill;')
  assert.equal(rows.length, 1)
  const [e] = rows
  assert.equal(e.key, 'bennett')
  assert.ok(e.produced < 1200 && e.frame >= 1200)
  assert.equal(e.active, null)
  assert.deepEqual(e.recipients, [])
  assert.equal(productionGroups(rows)[0].count, e.count)
})

test('Raiden burst drains once then refunds each member directly, distinguishing capped recipients', async () => {
  const rows = await run('雷神国家队', 'active raidenshogun; raidenshogun burst, attack:15;')
  const drain = rows.find((r) => r.type === 'drain')
  assert.equal(drain.recipients[0].amount, -90)
  assert.equal(drain.recipients[0].post, 0)
  const grants = rows.filter((r) => r.key === 'raiden-burst')
  const traces = energyTracks({ players: [], events: grants }, [])
  assert.equal(traces.length, grants.length)
  assert.deepEqual(
    traces.slice(0, 4).map((t) => t.recipient),
    [0, 1, 2, 3],
  )
  assert.equal(traces[0].start, grants[0].frame)
  assert.equal(traces[0].end, grants[0].frame + 1)
  assert.ok(grants.length >= 4)
  assert.deepEqual(
    grants.slice(0, 4).map((r) => r.recipients[0].index),
    [0, 1, 2, 3],
  )
  for (const e of grants.slice(0, 4)) {
    assert.deepEqual([e.type, e.kind, e.source, e.active, e.produced], ['direct', 'skill', 0, null, null])
    const [r] = e.recipients
    assert.ok(r.amount > 0)
    assert.equal(r.er, null)
    assert.equal(r.active, null)
    assert.equal(r.overflow, r.index === 0 ? 0 : r.amount)
    assert.equal(r.delta, r.index === 0 ? r.amount : 0)
  }
})

test('electro resonance, Favonius and skill particles keep separate producers and pickup times', async () => {
  const rows = await run('刻菲激化', 'active nahida; nahida skill; fischl skill; keqing attack:7;')
  const e = rows.find((r) => r.key === 'electro-res')
  assert.deepEqual([e.label, e.kind, e.source, e.active, e.frame - e.produced], ['双雷共鸣', 'team', null, 0, 100])
  const hydro = await run('草行久超绽放', 'yelan add stats cr=1; active yelan; yelan skill; nahida attack:3;')
  const fav = hydro.find((r) => r.key === 'favonius-yelan')
  const skill = hydro.find((r) => r.key === 'yelan')
  assert.equal(fav.frame, skill.frame)
  assert.deepEqual([fav.element, fav.count, fav.kind, fav.source, fav.active], ['none', 3, 'weapon', 3, 0])
  assert.match(fav.label, /西风猎弓/)
  assert.equal(skill.element, 'hydro')
})

test('negative direct changes retain the weapon and artifact source, plus later Kitain refunds', async () => {
  const rows = await run('雷神国家队', 'active xiangling; xiangling skill;', (input) => {
    input.team[3].weapon = 'kitaincrossspear'
    input.team[3].sets = Array(2).fill('shimenawasreminiscence')
  })
  const costs = rows.filter((r) => r.type === 'drain')
  assert.deepEqual(
    costs.map((e) => [e.kind, e.source, e.recipients[0].amount]),
    [
      ['set', 3, -15],
      ['weapon', 3, -3],
    ],
  )
  assert.equal(rows.filter((e) => e.type === 'direct' && e.key === 'kitain').length, 3)
})

test('preserve same-frame batches and only display deferred deliveries beyond the replay', () => {
  const { team } = prepare(initial(catalog, '雷神国家队'))
  const queued = (delay) => ({
    event: 'energy',
    msg: 'particle queued',
    frame: 10,
    char_index: -1,
    logs: { source: 'hp_drop', ele: 'none', count: 2, delay },
  })
  const batch = team.map((_, index) => ({
    event: 'energy',
    msg: 'particle',
    frame: 20,
    char_index: index,
    logs: {
      source: 'hp_drop',
      ele: 'none',
      count: 2,
      produced: 10,
      is_active: index === 1,
      ER: 1,
      pre_recovery: 79,
      post_recovery: 80,
      max_energy: 80,
      amt: index === 1 ? 4 : 2.4,
    },
  }))
  const logs = [queued(100), queued(10), queued(10), queued(90), ...batch, ...batch]
  const events = energyEvents({ logs, frames: 100 }, team)
  assert.deepEqual(
    events.map((e) => [e.kind, e.frame, e.active, e.recipients.length]),
    [
      ['enemy', 20, 1, 4],
      ['enemy', 20, 1, 4],
      ['enemy', 100, null, 0],
      ['enemy', 110, null, 0],
    ],
  )
  assert.equal(events[0].recipients[1].overflow, 3)
  assert.equal(energyEvents({ logs }, team).length, 2)
})

test('separate the refund owner from the recipient and preserve unrecognized sources', () => {
  const { team } = prepare(initial(catalog, '雷神国家队'))
  team[2].sets = ['theexile', 'theexile']
  const logs: any[] = ['exile-4pc', 'na-ca-on-hit', 'unidentified'].map((source) => ({
    event: 'energy',
    msg: 'adding energy',
    frame: 40,
    char_index: 3,
    logs: { source, "rec'd": 1, pre_recovery: 2, post_recovery: 3, max_energy: 80 },
  }))
  logs.push({ event: 'energy', msg: 'adding energy', frame: 41, char_index: 1, logs: { source: 'unknown' } })
  assert.deepEqual(
    energyEvents({ logs }, team).map((e) => [e.kind, e.source, e.recipients[0].index]),
    [
      ['set', 2, 3],
      ['normal', 3, 3],
      ['other', null, 3],
    ],
  )
})

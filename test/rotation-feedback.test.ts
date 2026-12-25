import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { annotateHits } from '../lib/aura.ts'
import { energyReport } from '../lib/energy.ts'
import { rotationFeedback } from '../lib/rotation-feedback.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()

test('Q gaps distinguish cooldown, resource, arrival, and actual readiness', () => {
  const team = [{ id: 'bennett' }, { id: 'xiangling' }, { id: 'mavuika' }]
  const normal = { frame: 100, need: 60, value: 55, until: 50, mode: 'normal' }
  const players = [
    { skips: [normal], full: [0, 119], windows: [{ mode: 'normal', start: 119 }] },
    { skips: [{ ...normal, need: 80, value: 80, until: 122 }], full: [80], windows: [{ mode: 'normal', start: 122 }] },
    { skips: [{ ...normal, mode: 'spirit' }], full: [], windows: [] },
  ]
  const ball = {
    type: 'particle',
    count: 2,
    frame: 119,
    produced: 88,
    source: 0,
    active: 1,
    recipients: [{ index: 0, delta: 5 }],
  }
  const events = [
    { ...ball, frame: 102, produced: 101 },
    { ...ball, frame: 104, recipients: [] },
    ball,
    { ...ball, source: null },
    { ...ball, type: 'direct', source: 1 },
  ]
  const sample = { actions: [], hits: [], energy: { players, events } }
  const { energy, generators } = rotationFeedback(sample, team)
  assert.deepEqual(generators, ['bennett'])
  assert.deepEqual(energy, [
    {
      id: 'bennett',
      frame: 100,
      deficit: 5,
      cd: 0,
      full: 19,
      wait: 19,
      particle: { source: 'bennett', active: 'xiangling', produced: 88, frame: 119 },
    },
    { id: 'xiangling', frame: 100, deficit: 0, cd: 22, full: 0, wait: 22, particle: null },
  ])
  sample.actions.push({ index: 0, frame: 119, action: 'burst' })
  players[1].windows = []
  const gaps = rotationFeedback(sample, team).energy
  assert.equal(gaps.length, 1)
  assert.equal(gaps[0].wait, null)
})

test('only real applications and reaction events count, within the same enemy and horizon', () => {
  const team = [{ id: 'bennett' }, { id: 'xingqiu' }]
  const hit = {
    index: 0,
    frame: 1,
    element: 'pyro',
    ability: 'burst',
    tag: 6,
    damage: 200,
    target: 1,
    aura: { applied: 25, before: [], triggers: [], reacted: false },
  }
  const hits = [
    hit,
    { ...hit, frame: 4, target: 2 },
    { ...hit, frame: 6, index: 1, element: 'hydro', aura: { ...hit.aura, applied: 0 } },
    {
      ...hit,
      frame: 12,
      index: 1,
      element: 'hydro',
      aura: { ...hit.aura, before: ['pyro: 20'], triggers: ['vaporize'], reacted: true },
    },
    {
      ...hit,
      frame: 15,
      aura: { ...hit.aura, before: ['electro: 10', 'hydro: 10'], triggers: ['overload', 'vaporize'], reacted: true },
    },
    { ...hit, frame: 16, tag: 17, reaction: 'overload', aura: { ...hit.aura, applied: 0 } },
    { ...hit, frame: 17, aura: { ...hit.aura, applied: 0 } },
    { ...hit, frame: 20 },
  ]
  const { aura, reactions } = rotationFeedback({ hits }, team, { frames: 20 })
  assert.deepEqual(aura, [
    {
      id: 'bennett',
      tag: 6,
      ability: 'burst',
      element: 'pyro',
      target: 1,
      reaction: 'vaporize',
      needs: 'hydro',
      provider: 'xingqiu',
      delay: 11,
      hits: 2,
      reacted: 1,
      missedDamage: 200,
    },
  ])
  assert.deepEqual(reactions, [
    { id: 'xingqiu', reaction: 'vaporize', count: 1 },
    { id: 'bennett', reaction: 'overload', count: 1 },
    { id: 'bennett', reaction: 'vaporize', count: 1 },
  ])
  assert.deepEqual(rotationFeedback({ hits: [{ ...hit, aura: undefined }] }, team), {
    aura: [],
    energy: [],
    reactions: [],
    generators: [],
  })
})

async function replay(name, script) {
  const input = initial(catalog, name)
  input.enemy.count = 2
  input.duration = 20
  const { team, base } = prepare(input)
  const raw = await simulate(base + script + '\nwait(1300);\n', true, undefined, true)
  const sample = parseSample(raw, team)
  assert.ok(!raw.replay.warning, raw.replay.warning)
  annotateHits(sample.hits, raw.replay)
  sample.energy = energyReport(raw.replay, team, sample.actions)
  return { sample, trace: raw.replay, ...rotationFeedback(sample, team, raw.replay) }
}

test('reverse-only Melt still suggests Cryo timing for burst and bike hits', async () => {
  const { sample, aura, reactions } = await replay(
    '火神融化',
    'active mavuika; mavuika burst, charge:4, charge[final=1]; citlali skill;',
  )
  assert.deepEqual(reactions, [{ id: 'citlali', reaction: 'melt', count: 2 }])
  for (const target of [1, 2]) {
    const gaps = aura.filter((g) => g.target === target)
    assert.ok(gaps.some((g) => g.tag === 6 && g.provider === 'citlali' && g.needs === 'cryo' && g.reacted === 0))
    const spins = sample.hits.filter((h) => h.target === target && h.ability.includes('(Cyclic)'))
    const gap = gaps.find((g) => g.tag === 2 && g.ability.includes('(Cyclic)'))
    assert.equal(gap.hits, spins.filter((h) => h.aura.applied > 0).length)
    assert.ok(gap.hits < spins.length)
  }
})

test('core triggers are counted once per core even when hyperbloom damages two targets', async () => {
  const { sample, trace, reactions } = await replay(
    '草行久超绽放',
    'active nahida; nahida skill; xingqiu skill; kukishinobu skill;',
  )
  const count = trace.logs.filter((e) => e.msg === 'hyperbloom triggered').length
  assert.ok(count > 0 && sample.hits.filter((h) => h.reaction === 'hyperbloom').length > count)
  assert.deepEqual(
    reactions.filter((r) => r.reaction === 'hyperbloom'),
    [{ id: 'kukishinobu', reaction: 'hyperbloom', count }],
  )
})

import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { annotateHits } from '../lib/aura.ts'
import { auraChanged } from '../shared/combat/aura.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const party = ['mavuika', 'citlali', 'xilonen', 'bennett']
test('switching aura is distinct from gauge loss or reordering existing auras', () => {
  const changed = (before, after) => auraChanged({ aura: { before, after } })
  assert.ok(changed([], ['cryo: 20.000']))
  assert.ok(changed(['cryo: 0.001'], []))
  assert.ok(changed(['hydro: 10.000'], ['electro: 10.000', 'hydro: 10.000']))
  assert.ok(!changed(['hydro: 10.000', 'electro: 15.000'], ['electro: 10.000', 'hydro: 5.000']))
  assert.ok(!changed(['pyro: 18.000'], ['pyro: 5.500']))
  assert.ok(!auraChanged({}))
})
async function run(script, ids = party, count = 1) {
  const input = initial(catalog)
  input.duration = 20
  input.enemy.count = count
  input.team = ids.map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  const { team, base } = prepare(input)
  const sample = await simulate(base + script + '\nwait(1300);\n', true, undefined, true)
  const { hits } = parseSample(sample, team)
  const trace = sample.replay
  assert.ok(!trace.warning, trace.warning)
  annotateHits(hits, trace)
  assert.ok(hits.length && hits.every((h) => h.aura))
  return { hits, trace }
}

test('Mavuika melts the Cryo aura of each target on her own burst hit', async () => {
  const { hits, trace } = await run('active citlali; citlali skill; mavuika burst;', party, 2)
  for (const target of [1, 2]) {
    const [setup, hit] = hits.filter((h) => h.target === target)
    assert.deepEqual(
      [setup.index, setup.element, setup.aura.before, setup.aura.after],
      [1, 'cryo', [], ['cryo: 20.000']],
    )
    assert.deepEqual(trace.auras[target].find((e) => e.frame === setup.frame).data, setup.aura.after)
    assert.ok(hit.frame > setup.frame)
    assert.deepEqual(
      [hit.index, hit.ability, hit.element, hit.reaction, hit.calc.react_mult],
      [0, 'Sunfell Slice', 'pyro', 'melt', 2],
    )
    assert.ok(hit.calc.amp_mult_total > 2)
    assert.match(hit.aura.before[0], /^cryo: /)
    assert.notDeepEqual(hit.aura.before, setup.aura.after)
    assert.deepEqual(hit.aura.after, [])
    assert.deepEqual(hit.aura.triggers, ['melt'])
    assert.equal(hit.aura.reacted, true)
  }
})

test('Citlali triggers reverse melt on Pyro and leaves a residual aura', async () => {
  const {
    hits: [setup, hit],
  } = await run('active mavuika; mavuika burst; citlali skill;')
  assert.deepEqual(
    [setup.index, setup.element, setup.aura.after, setup.aura.triggers],
    [0, 'pyro', ['pyro: 20.000'], []],
  )
  assert.deepEqual([hit.index, hit.element, hit.reaction, hit.calc.react_mult], [1, 'cryo', 'melt', 1.5])
  assert.ok(hit.calc.amp_mult_total > 1.5)
  assert.deepEqual(hit.aura.triggers, ['melt'])
  assert.match(hit.aura.before[0], /^pyro: /)
  assert.match(hit.aura.after[0], /^pyro: /)
  const gauge = (list) => Number(list[0].split(': ')[1])
  assert.ok(Math.abs(gauge(hit.aura.before) - gauge(hit.aura.after) - 12.5) < 0.001)
})

test('the same sequence switches melt owner and needs a fresh application to establish the next aura', async () => {
  const { hits, trace } = await run(
    'active citlali; citlali skill; mavuika burst, charge:4, charge[final=1]; citlali burst;',
  )
  const changes = hits.filter(auraChanged).slice(0, 5)
  assert.deepEqual(
    changes.map((h) => [h.index, h.aura.after[0]?.split(':')[0] ?? 'none']),
    [
      [1, 'cryo'],
      [0, 'none'],
      [0, 'pyro'],
      [1, 'none'],
      [1, 'cryo'],
    ],
  )
  assert.deepEqual(
    changes.filter((h) => h.reaction === 'melt').map((h) => [h.index, h.calc.react_mult]),
    [
      [0, 2],
      [1, 1.5],
    ],
  )
  assert.equal(changes[2].ability, 'Flamestrider Charged Attack (Cyclic)')
  assert.equal(changes[3].aura.applied, 50)
  for (const h of changes) {
    assert.deepEqual(trace.auras[1].find((x) => x.frame === h.frame).data ?? [], h.aura.after)
  }
})

test('the bike combo groups only Cyclic and Final hits and distinguishes ICD-blocked applications', async () => {
  const { hits } = await run('active mavuika; mavuika burst, charge:3, charge[final=1];')
  const [burst, ...bike] = hits
  assert.equal(burst.aura.combo, undefined)
  assert.equal(bike.length, 4)
  assert.ok(bike.every((h) => Number.isInteger(h.aura.combo) && h.aura.combo === bike[0].aura.combo))
  assert.match(bike.at(-1).ability, /Final/)
  assert.deepEqual(
    bike.map((h) => [h.aura.attempted, h.aura.applied]),
    [
      [25, 25],
      [25, 0],
      [25, 0],
      [25, 25],
    ],
  )
  for (const h of bike.slice(1, 3)) {
    assert.deepEqual(h.aura.before, h.aura.after)
    assert.deepEqual(h.aura.triggers, [])
  }
})

test('Bennett can trigger Overload and Vaporize together, separate from delayed Overload damage', async () => {
  const { hits } = await run('active xingqiu; xingqiu skill; fischl skill; bennett skill;', [
    'xingqiu',
    'fischl',
    'bennett',
    'sucrose',
  ])
  const attack = hits.find((h) => h.index === 2 && h.reaction === 'vaporize')
  assert.equal(attack.calc.react_mult, 1.5)
  assert.deepEqual(
    attack.aura.before.map((s) => s.split(':')[0]),
    ['electro', 'hydro'],
  )
  assert.deepEqual(attack.aura.triggers, ['overload', 'vaporize'])
  const damage = hits.find((h) => h.reaction === 'overload')
  assert.equal(damage.frame, attack.frame + 1)
  assert.equal(damage.index, attack.index)
  assert.deepEqual(damage.aura.triggers, [])
  assert.equal(damage.aura.applied, 0)
})

test('identical hits retain the deferred application order, including explicit empty aura and mismatched traces', () => {
  const entry = {
    event: 'damage',
    frame: 45,
    char_index: 1,
    logs: {
      target: 1,
      abil: 'Oz',
      ele: 'electro',
      damage: 2,
      source_frame: 10,
      'attack-tag': 3,
      aura_before: ['pyro: 1.000'],
      aura_after: ['electro: 20.000'],
      attempted_dur: 25,
      applied_dur: 25,
      reacted: false,
      triggers: null,
    },
  }
  const logs = [null, ['electro: 20.000']].map((before) => ({
    ...entry,
    logs: { ...entry.logs, aura_apply_before: before },
  }))
  const { hits } = parseSample({ logs })
  annotateHits(hits, { logs: logs.slice(1) })
  assert.ok(hits.every((h) => !h.aura))
  annotateHits(hits, { logs, warning: 'mismatch' })
  assert.ok(hits.every((h) => !h.aura))
  annotateHits(hits, { logs })
  assert.deepEqual(
    hits.map((h) => h.aura.before),
    [[], ['electro: 20.000']],
  )
})

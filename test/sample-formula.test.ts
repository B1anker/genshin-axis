import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { parseSample } from '../lib/sample.ts'

const event = (event, frame, logs, msg = '', char_index = 0) => ({ event, frame, logs, msg, char_index })
const baseInputs = [null, { stat: 'atk', value: 3000, per: 100, rate: 0.007, cap: 0.14 }, null, null]

test('snapshot operands and Polestar stacks come from the paired calculation', () => {
  const hit = { target: 1, abil: 'Stellar', source_frame: 23, damage: 3000 }
  const values = {
    talent: 1.2,
    base_atk: 700,
    atk_per: 0.5,
    flat_atk: 100,
    total_scaling: 1150,
    char_lvl: 90,
    target_lvl: 100,
    ignore_def: 1,
    def_adj: -0.3,
    def_mod: 1,
    res: -0.1,
    res_mod: 1.05,
    cr: 0.5,
    cd: 1.2,
    is_crit: false,
    pre_amp_dmg: 2000,
    pre_crit_dmg: 3000,
    polestar_stacks: 2,
    reaction_coefficient: 1.7,
    base_damage_inputs: baseInputs,
    base_damage_mods: [0, 0.14, 0, 0],
  }
  const {
    hits: [first],
  } = parseSample({
    logs: [event('damage', 24, { ...hit, 'attack-tag': 36, crit: false }), event('calc', 24, { ...hit, ...values })],
  })
  assert.deepEqual(first.calc, values)
  assert.equal(first.crit, false)
})

test('Electro Swirl and secondary Aggravate preserve distinct reaction terms and source bonuses', () => {
  const hit = { target: 1, abil: 'swirl (aoe)', source_frame: 20, damage: 3000 }
  const terms = {
    reaction_kind: 'transform',
    reaction_level: 90,
    reaction_base: 1446.8535,
    reaction_em: 0,
    reaction_em_bonus: 0,
    reaction_coefficient: 0.6,
    reaction_flat: 1388.97936,
    reaction_bonus: 0.6,
    reaction_flat_mods: { 'vv-4pc': 0.6 },
  }
  const secondary = {
    ...terms,
    reaction_kind: 'catalyze',
    reaction_coefficient: 1.15,
    reaction_bonus: 0,
    reaction_flat_mods: {},
    reaction_flat: 1663.881525,
  }
  const {
    hits: [first],
  } = parseSample(
    {
      logs: [
        event('damage', 21, { ...hit, 'attack-tag': 24, cata: 'aggravate', ele: 'electro' }),
        event('calc', 21, { ...hit, ...terms, catalyzed: true, secondary_reaction: secondary }),
      ],
    },
    [{ id: 'sucrose', name: '砂糖', sets: ['viridescentvenerer', 'viridescentvenerer'] }],
  )
  assert.equal(first.transformReaction, 'swirl-electro')
  assert.equal(first.reaction, 'aggravate')
  assert.deepEqual(first.calc, { ...terms, catalyzed: true, secondary_reaction: secondary })
  assert.equal(first.applied.length, 1)
  assert.match(first.applied[0].label, /剧变/)
  assert.equal(first.applied[0].detail, '反应增伤 +60%')
})

test('delayed Lunar Crystallize matches target, source frame and weighted sum without reusing an instant hit', () => {
  const ability = 'lunarcrystallize'
  const terms = {
    char_lvl: 80,
    reaction_base: 1000,
    reaction_coefficient: 1.6,
    special_multiplier: 1,
    base_damage_inputs: baseInputs,
    em_bonus: 0,
    flat_dmg: 0,
    elevation: 0,
  }
  const shot = (damage, target = 1) =>
    event(
      'element',
      20,
      {
        ...terms,
        target,
        damage,
        crit: true,
        cr: 0.5,
        cd: 1,
        em: 0,
        mult: 0.6,
        contrib_map: [true],
      },
      ability + ' contributor 1',
    )
  function impact(frame, damage) {
    const info = { target: 1, source_frame: 20, abil: ability, damage }
    return [
      event('damage', frame, { ...info, 'attack-tag': 31, crit: true }),
      event('calc', frame, {
        ...info,
        flat_dmg: damage,
        base_dmg: damage,
        cr: 1,
        cd: 0,
        is_crit: true,
        ignore_def: 1,
        def_adj: -0.15,
        def_mod: 1,
        elevation_bonus: 0,
      }),
    ]
  }
  const { hits } = parseSample({
    logs: [
      shot(100),
      shot(200),
      shot(300, 2),
      shot(400),
      ...impact(20, 240),
      ...impact(30, 120),
      ...impact(30, 60),
      ...impact(30, 180),
      ...impact(30, 240),
      ...impact(30, 60),
    ],
  })
  assert.deepEqual(
    hits.map((h) => h.contributors?.[0].damage),
    [400, 200, 100, undefined, undefined, undefined],
  )
  const sample = hits[1]
  for (const [key, value] of Object.entries(terms)) assert.deepEqual(sample.contributors[0][key], value)
  assert.equal(sample.contributors[0].level, 80)
  assert.equal(sample.calc.ignore_def, 1)
  assert.equal(sample.calc.def_adj, -0.15)
  assert.equal(sample.calc.cr, undefined)
  assert.equal(sample.crit, undefined)
})

test('support procs may insert snapshots before an aggregate but may not substitute another hit', () => {
  const hit = { target: 1, source_frame: 10, abil: 'lunarcharged', damage: 60 }
  const contributor = { target: 1, crit: false, damage: 100, cr: 0.4, cd: 1.5, em: 110, mult: 0.6, contrib_map: [true] }
  const parse = (intervening) =>
    parseSample({
      logs: [
        event('element', 10, contributor, 'lunarcharged contributor 1'),
        ...intervening,
        event('damage', 10, { ...hit, 'attack-tag': 30 }),
        event('calc', 10, { ...hit, flat_dmg: 60 }),
      ],
    }).hits[0]
  assert.equal(parse([event('status', 10, {}), event('snapshot', 10, {})]).contributors[0].damage, 100)
  assert.equal(parse([event('action', 10, { action: 'skill' })]).contributors, undefined)
})

test('original Linnea C2 events without a contribution map require the full Geo and Hydro block', () => {
  const hit = { target: 1, source_frame: 15, abil: 'lunarcrystallize', damage: 75 }
  const info = { target: 1, crit: false, cr: 0.4, cd: 1.5, em: 110 }
  const parse = (element, cons) =>
    parseSample({
      character_details: [
        { name: 'linnea', cons, element: 'geo' },
        { name: 'columbina', element },
      ],
      logs: [
        event('element', 15, { ...info, damage: 100, mult: 0.6 }, 'lunarcrystallize contributor 1'),
        event('element', 15, { ...info, damage: 50, mult: 0.3 }, 'lunarcrystallize contributor 2', 1),
        event('damage', 15, { ...hit, 'attack-tag': 31 }),
        event('calc', 15, { ...hit, flat_dmg: 75 }),
      ],
    }).hits[0]
  assert.equal(parse('hydro', 2).contributors.length, 2)
  assert.equal(parse('pyro', 2).contributors, undefined)
  assert.equal(parse('hydro', 1).contributors, undefined)
})

test('simultaneous shared hits keep distinct snapshot, trigger and credit even at equal damage', () => {
  const shot = (attack_sequence, index, snapshot_frame) =>
    event(
      'element',
      30,
      {
        attack_sequence,
        trigger: 2,
        credit: 3,
        snapshot_frame,
        target: 1,
        damage: 100,
        crit: false,
        cr: 0.5,
        cd: 1,
        em: 0,
        mult: 0.6,
        contrib_map: [index === 0, index === 1, false, false],
      },
      'lunarcrystallize contributor 1',
      index,
    )
  function impact(attack_sequence) {
    const info = {
      attack_sequence,
      trigger: 2,
      credit: 3,
      target: 1,
      source_frame: 30,
      abil: 'lunarcrystallize',
      damage: 60,
    }
    return [
      event('damage', 30, { ...info, 'attack-tag': 31 }, '', 3),
      event('calc', 30, { ...info, flat_dmg: 60 }, '', 3),
    ]
  }
  const { hits } = parseSample({
    logs: [shot(41, 0, 20), shot(42, 1, 30), ...impact(42), ...impact(41), ...impact(42)],
  })
  assert.deepEqual(
    hits.map((h) => h.contributors?.[0].index),
    [1, 0, undefined],
  )
  assert.deepEqual(
    hits.map((h) => h.contributors?.[0].snapshotFrame),
    [30, 20, undefined],
  )
  assert.deepEqual([hits[0].trigger, hits[0].index, hits[0].attackSequence], [2, 3, 42])
})

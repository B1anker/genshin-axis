import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { parseSample } from '../lib/sample.ts'

const scroll = ['scrolloftheheroofcindercity', 'scrolloftheheroofcindercity']
const team = [
  { id: 'mavuika', name: '玛薇卡', sets: ['obsidiancodex', 'obsidiancodex'], stats: { 'pyro%': 46.6 } },
  { id: 'xilonen', name: '希诺宁', sets: scroll },
  { id: 'bennett', name: '班尼特' },
  { id: 'citlali', name: '茜特菈莉', weapon: 'starcallerswatch', refine: 5, sets: scroll },
]
function sources(calc, tag = 6) {
  const event = (event, logs) => ({
    event,
    frame: 1607,
    char_index: 0,
    logs: { abil: 'Sunfell Slice', damage: 513630.17142276576, target: 1, source_frame: 1607, ...logs },
  })
  return parseSample(
    {
      logs: [
        event('damage', {
          'attack-tag': tag,
          ele: 'pyro',
          'mavuika-a4-buff': ['status: added', 'expiry_frame: 2000', 'dmg%: 0.4'],
        }),
        event('calc', calc),
      ],
    },
    team,
  ).hits[0].sources
}
const atk = 4713.9559701028
const facts = {
  flat_dmg: 35536.76235191549,
  flat_sources: [
    {
      key: 'mavuika-burst-fs-q',
      stage: 'skill',
      amount: 27152.386387792125,
      source: 0,
      stat: 'atk',
      value: atk,
      rate: 0.0288,
      stacks: 200,
    },
    { key: 'mavuika-c2-q', stage: 'skill', amount: 5656.74716412336, source: 0, stat: 'atk', value: atk, rate: 1.2 },
    {
      key: 'citlali-c1',
      stage: 'event',
      amount: 2727.6288000000004,
      source: 3,
      stat: 'em',
      value: 1363.8144000000002,
      rate: 2,
    },
  ],
  bonus_dmg: 1.9760000000000002,
  ele_per: 0.8660000000000001,
  dmg_sources: [
    { key: 'obsidiancodex-2pc', stage: 'snapshot', amount: 0.15 },
    { key: 'mavuika-a4-buff', stage: 'attack', amount: 0.4, source: 0, rate: 0.002, stacks: 200, factor: 1 },
    {
      key: 'starcallerswatch-buff',
      stage: 'attack',
      amount: 0.56,
      source: 3,
      rate: 0.07,
      stacks: 5,
      extra: 0.21,
      factor: 1,
    },
  ],
  element_sources: [
    { key: 'base-stats', stage: 'base', amount: 0.466 },
    { key: 'scroll-4pc-pyro', stage: 'snapshot', amount: 0.12 },
    { key: 'scroll-4pc-nightsoul-pyro', stage: 'snapshot', amount: 0.28 },
  ],
}

test('Mavuika burst keeps all three full-precision flat operands, buff sources and goblet separate', () => {
  const { flat, dmg, element } = sources(facts)
  assert.deepEqual(
    flat.map((row) => row.value),
    facts.flat_sources.map((row) => row.amount),
  )
  assert.deepEqual(flat[0].formula, { stat: 'atk', value: atk, rate: 0.0288, stacks: 200 })
  assert.deepEqual(flat[2].formula, { stat: 'em', value: 1363.8144000000002, rate: 2 })
  assert.equal(flat[2].source, 3)
  assert.deepEqual(
    dmg.map((row) => [row.kind, row.source, row.value]),
    [
      ['set', 0, 0.15],
      ['skill', 0, 0.4],
      ['weapon', 3, 0.56],
    ],
  )
  assert.deepEqual(dmg[1].formula, { rate: 0.002, stacks: 200, factor: 1, extra: 0 })
  assert.match(dmg[2].label, /祭星者之望/)
  assert.equal(dmg[2].formula.unit, '精炼')
  assert.deepEqual(
    element.map((row) => [row.source, row.value]),
    [
      [0, 0.466],
      [null, 0.12],
      [null, 0.28],
    ],
  )
  assert.match(element[0].label, /火伤杯/)
  assert.match(element[2].label, /夜魂/)
  const explicit = facts.element_sources.map((r) => (r.stage === 'snapshot' ? { ...r, source: 3 } : r))
  assert.deepEqual(
    sources({ ...facts, element_sources: explicit }).element.map((r) => r.source),
    [0, 3, 3],
  )
})

test('only validated totals and formulas are reported, even if rounded snapshots seem to agree', () => {
  assert.deepEqual(sources({ ...facts, bonus_dmg: 1.976001 }).dmg, [])
  assert.deepEqual(sources({ ...facts, flat_sources: facts.flat_sources.slice(1) }).flat, [])
  assert.deepEqual(sources({ ...facts, element_sources: undefined }).element, [])
  assert.deepEqual(
    sources({ ...facts, flat_sources: [{ ...facts.flat_sources[0], source: 1 }, ...facts.flat_sources.slice(1)] }).flat,
    [],
  )
  const rows = sources({ ...facts, dmg_sources: facts.dmg_sources.map((row) => ({ ...row, stacks: 100 })) }).dmg
  assert.equal(rows[1].formula, undefined)
  assert.equal(rows[1].value, 0.4)
  const unknown = sources({
    bonus_dmg: 0.314159265,
    ele_per: 0,
    dmg_sources: [{ key: 'new-effect', amount: 0.314159265 }],
  })
  assert.deepEqual(unknown.dmg, [
    { key: 'new-effect', source: null, kind: 'unknown', label: '未识别效果', value: 0.314159265 },
  ])
})

test('no ordinary buffs for direct or shared special reactions, no double counting reaction terms', () => {
  assert.deepEqual(sources(facts, 36).element, [])
  assert.deepEqual(sources(facts, 32).dmg, [])
  assert.deepEqual(sources(facts, 35), {
    flat: [],
    dmg: [],
    element: [],
    res: [],
    def: [],
    cr: [],
    cd: [],
    elevation: [],
  })
  const values = {
    flat_dmg: 6500,
    reaction_flat: 3000,
    secondary_reaction: { reaction_flat: 2500 },
    flat_sources: [{ key: 'skill-flat', stage: 'skill', amount: 1000, source: 0 }],
  }
  assert.equal(sources(values, 24).flat[0].value, 1000)
  assert.deepEqual(sources({ ...values, flat_dmg: 1000 }, 24).flat, [])
})

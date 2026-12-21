import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { parseSample } from '../lib/sample.ts'

const team = [
  { id: 'odette', name: '奥黛塔', sets: ['heartofthefurnace', 'heartofthefurnace'] },
  { id: 'anastasya', name: '安娜丝塔夏', weapon: 'silverdawn' },
  { id: 'mitya', name: '米提亚', sets: ['gildeddreams', 'gildeddreams'] },
  { id: 'danica', name: '达妮卡', sets: ['heartofthefurnace', 'heartofthefurnace'] },
]
const event = (event, logs, char_index = 0) => ({ event, frame: 300, char_index, logs })
const added = (...lines) => ['status: added', 'expiry_frame: 270', ...lines]
const damage = { target: 1, source_frame: 240, abil: 'Wing', damage: 100, ele: 'cryo', 'attack-tag': 4, crit: false }
const calc = { target: 1, src_frame: 240, abil: 'Wing', damage: 100, cr: 0.7, talent: 1.2, ignore_def: 0 }

test('same-frame ordinary and direct stellar hits keep distinct snapshot, crit and target modifiers', () => {
  const mods = {
    'furnace-2pc': added('atk%: 0.18'),
    'polestar-field-cryo': added('cryo%: 0.35'),
    'polestar-field-electro': added('electro%: 0.35'),
    'mitya-a1': added('em: 120'),
    'anastasya-a1-buff': added('cd: 0.48'),
    'danica-burst-buff': ['status: rejected', 'reason: conditions not met'],
    unknown: added('atk: 500'),
    pre_damage_mods: ['cryo-res', added('cr: 0.15'), 'odette-c2', added('dmg%: 0.2')],
    resist_mods: [
      'danica-a1-cryo',
      added('ele: cryo', 'amount: -0.3'),
      'danica-a1-electro',
      added('ele: electro', 'amount: -0.3'),
    ],
    def_mods: ['anastasya-c2', added('amount: -0.2')],
  }
  const reaction_mods = { 'furnace-4pc-react': 0.5, 'anastasya-burst-love-buff': 0.24, 'odette-a1-buff': 0.3 }
  const logs = [
    event('damage', { ...damage, ...mods }),
    event('damage', { ...damage, ...mods, damage: 300, crit: true, 'attack-tag': 36 }),
    event('calc', {
      ...calc,
      damage: 300,
      ele_per: 0,
      bonus_dmg: 0,
      ignore_def: 1,
      def_adj: -0.2,
      react_bonus: 1.04,
      react_base_dmg_bonus: 0.25,
      base_dmg_bonus: 0.25,
      reaction_coefficient: 1.9,
      reaction_mods,
    }),
    event('calc', { ...calc, ele_per: 0.35, bonus_dmg: 0.55, def_adj: -0.2 }),
  ]
  const {
    hits: [ordinary, stellar],
    effects,
  } = parseSample({ logs }, team)
  assert.deepEqual(
    ordinary.applied.map((row) => row.detail),
    ['攻击力 +18%', '冰伤加成 +35%', '暴击率 +15%', '伤害加成 +20%', '目标冰抗性 -30%', '目标防御力 -20%'],
  )
  assert.equal(ordinary.applied[0].source, 0)
  assert.deepEqual(
    stellar.applied.map((row) => row.detail),
    [
      '暴击伤害 +48%',
      '攻击力 +18%',
      '元素精通 +120',
      '暴击率 +15%',
      '星反应增伤 +24%',
      '星反应增伤 +50%',
      '星反应增伤 +30%',
      '目标冰抗性 -30%',
    ],
  )
  const reverseKeys = (obj) => Object.fromEntries(Object.entries(obj).reverse())
  const reordered = structuredClone(logs)
  reordered[1].logs = reverseKeys(reordered[1].logs)
  reordered[2].logs.reaction_mods = reverseKeys(reaction_mods)
  assert.deepEqual(parseSample({ logs: reordered }, team).hits, [ordinary, stellar])
  assert.equal(stellar.applied.find((row) => row.key === 'furnace-4pc-react').source, null)
  assert.equal(stellar.applied.find((row) => row.key === 'anastasya-burst-love-buff').source, 1)
  assert.equal(stellar.calc.reaction_coefficient, 1.9)
  assert.equal(stellar.calc.base_dmg_bonus, 0.25)
  assert.equal(stellar.calc.react_base_dmg_bonus, 0.25)
  assert.deepEqual(stellar.calc.reaction_mods, reaction_mods)
  assert.equal(effects.length, 4)
  assert.equal(parseSample({ logs }).hits[0].applied, undefined)
  assert.deepEqual(parseSample({ logs: logs.slice(0, 1) }, team).hits[0].applied, [])
})

test('only the stats used by the scaling, element and reaction survive a multi-stat modifier', () => {
  function details(hit, scaling) {
    const mods = {
      'gd-4pc': added('atk%: 0.14', 'em: 100', 'hp: 200', 'def%: 0.32', 'er: 0.2', 'phys%: 0.4', 'cryo%: 0.25'),
    }
    const logs = [event('damage', { ...damage, ...mods, ...hit }, 2), event('calc', { ...calc, ...scaling }, 2)]
    return parseSample({ logs }, team).hits[0].applied.map((row) => row.detail)
  }
  assert.deepEqual(details({ 'attack-tag': 36 }, { use_em: true }), ['元素精通 +100'])
  assert.deepEqual(details({ 'attack-tag': 33 }, { use_hp: true }), ['元素精通 +100 · 生命值 +200'])
  assert.deepEqual(details({ 'attack-tag': 34 }, { use_def: true }), ['元素精通 +100 · 防御力 +32%'])
  assert.deepEqual(details({ 'attack-tag': 34 }, { talent: 0 }), [])
  assert.deepEqual(details({ amp: 'melt' }, { ele_per: 0.25 }), ['攻击力 +14% · 元素精通 +100 · 冰伤加成 +25%'])
  assert.deepEqual(details({ ele: 'physical' }, { ele_per: 0.4 }), ['攻击力 +14% · 物理伤加成 +40%'])
})

test('flat-only direct damage has no reaction multiplier and no crit damage on a non-crit', () => {
  const logs = [
    event('damage', {
      ...damage,
      'attack-tag': 36,
      'anastasya-a1-buff': added('cd: 0.48'),
      'mitya-a1': added('em: 120'),
      'danica-burst-buff': added('atk: 380'),
      resist_mods: ['danica-a1-cryo', added('ele: cryo', 'amount: -0.3')],
    }),
    event('calc', {
      ...calc,
      talent: 0,
      flat_dmg: 100,
      react_bonus: 0.5,
      reaction_mods: { 'furnace-4pc-react': 0.5 },
      react_base_dmg_bonus: 0.14,
      base_damage_mods: [0, 0.14, 0, 0],
    }),
  ]
  assert.deepEqual(parseSample({ logs }, team).hits[0].applied, [
    { kind: 'skill', source: 3, key: 'danica-a1-cryo', label: '1阶突破天赋 · 古海浪的咏歌', detail: '目标冰抗性 -30%' },
  ])
})

test('base talents need a complete slot breakdown matching the direct stellar or lunar total', () => {
  function parse(tag: number, mods: any, bonus: Record<string, any> = { react_base_dmg_bonus: 0.3 }) {
    return parseSample(
      {
        logs: [
          event('damage', { ...damage, 'attack-tag': tag }),
          event('calc', { ...calc, ...bonus, base_damage_mods: mods, react_bonus: 0 }),
        ],
      },
      team,
    ).hits[0]
  }
  const values = [0.1, 0, 0.2, 0]
  const stellar = parse(36, values)
  assert.deepEqual(stellar.calc.base_damage_mods, values)
  assert.deepEqual(stellar.applied, [
    { key: 'base-dmg-0', kind: 'skill', source: 0, label: '星反应天赋', detail: '基础伤害加成 +10%' },
    { key: 'base-dmg-2', kind: 'skill', source: 2, label: '星反应天赋', detail: '基础伤害加成 +20%' },
  ])
  assert.equal(parse(32, values, { base_dmg_bonus: 0.3 }).applied[0].label, '月反应天赋')
  for (const mods of [undefined, [], [0.1, 0.2], [0, 0, 0.2, 0], [null, 0, 0.3, 0], [0, 0, 0.4, -0.1]])
    assert.deepEqual(parse(37, mods).applied, [])
  assert.deepEqual(parse(36, values, {}).applied, [])
  for (const tag of [4, 17, 18, 29]) assert.deepEqual(parse(tag, values).applied, [])
})

test('an amplifying reaction retains its own damage bonus without stellar or lunar attribution', () => {
  const party = [{ id: 'hutao', name: '胡桃', sets: ['crimsonwitchofflames', 'crimsonwitchofflames'] }]
  const logs = [
    event('damage', { ...damage, ele: 'pyro', amp: 'vaporize' }),
    event('calc', { ...calc, react_bonus: 0.15, reaction_mods: { 'crimson-4pc': 0.15 } }),
  ]
  const {
    hits: [hit],
  } = parseSample({ logs }, party)
  assert.deepEqual(
    hit.applied.map((row) => [row.source, row.kind, row.detail]),
    [[0, 'set', '反应增伤 +15%']],
  )
})

test('target effects come from the support and stay on the correct enemy', () => {
  const party = [
    { id: 'kukishinobu', name: '久岐忍' },
    { id: 'nahida', name: '纳西妲', sets: ['deepwoodmemories', 'deepwoodmemories'] },
  ]
  const base = { ...damage, ele: 'dendro', 'attack-tag': 29 }
  const logs = [
    event('damage', { ...base, resist_mods: ['dm-4pc', added('ele: dendro', 'amount: -0.3')] }),
    event('damage', { ...base, target: 2 }),
    event('calc', { ...calc, target: 2, talent: 0 }),
    event('calc', { ...calc, talent: 0 }),
  ]
  const {
    hits: [first, second],
  } = parseSample({ logs }, party)
  assert.deepEqual(first.applied, [
    {
      kind: 'set',
      source: 1,
      key: 'dm-4pc',
      label: '深林的记忆 · 4件套',
      detail: '目标草抗性 -30%',
    },
  ])
  assert.deepEqual(second.applied, [])
})

test('shared reactions keep lunar modifiers on the individual contributor and resistance on the hit', () => {
  const party = [
    { id: 'columbina', name: '哥伦比娅', sets: ['silkenmoonsserenade', 'silkenmoonsserenade'] },
    { id: 'flins', name: '菲林斯', weapon: 'bloodsoakedruins' },
    { id: 'zhongli', name: '钟离' },
  ]
  function contributor(index, damage, mult, react_bonus, reaction_mods) {
    const logs: Record<string, any> = {
      target: 1,
      damage,
      mult,
      react_bonus,
      reaction_mods,
      em: 100,
      cr: 0.6,
      cd: 1.7,
      crit: true,
      contrib_map: [true, true],
    }
    logs[index ? 'base damage bonus' : 'base_damage_bonus'] = index ? 0.1 : 0.2
    logs.base_damage_mods = index ? [0.1, 0, 0, 0] : [0, 0.2, 0, 0]
    return { ...event('element', logs, index), msg: 'lunarcharged contributor ' + (2 - index) }
  }
  const base = { target: 1, source_frame: 300, abil: 'lunarcharged', damage: 75, ele: 'electro', 'attack-tag': 30 }
  const logs = [
    contributor(1, 100, 0.6, 0.28, { 'bloodsoakedruins-lc': 0.28 }),
    contributor(0, 50, 0.3, 0.1, { 'gleaming-moon-devotion-reaction': 0.1 }),
    event('damage', {
      ...base,
      'columbina-c2': added('hp: 500'),
      resist_mods: ['zhongli-electro', added('ele: electro', 'amount: -0.2')],
    }),
    event('calc', { ...base, flat_dmg: 75, base_dmg: 75, use_hp: true, talent: 1 }),
  ]
  const {
    hits: [hit],
  } = parseSample({ logs }, party)
  assert.deepEqual(
    hit.applied.map((row) => row.detail),
    ['目标雷抗性 -20%'],
  )
  assert.deepEqual(
    hit.contributors.map((c) => c.base_damage_bonus),
    [0.1, 0.2],
  )
  assert.deepEqual(
    hit.contributors.map((c) => c.applied.map((a) => [a.source, a.detail])),
    [
      [
        [0, '基础伤害加成 +10%'],
        [1, '月反应增伤 +28%'],
      ],
      [
        [1, '基础伤害加成 +20%'],
        [0, '月反应增伤 +10%'],
      ],
    ],
  )
})

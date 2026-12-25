import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { verifyRuntime as verify } from '../lib/node/axis.ts'
import { effectWindows } from '../lib/effects.ts'
import { simulate } from '../lib/node/engine.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { initial } from '../shared/team/settings.ts'
import { effectRows } from '../shared/combat/timeline.ts'
import catalog from '../public/catalog.json' with { type: 'json' }

const grass = '草行久超绽放'
function setup(name, count = 1) {
  const input = initial(catalog, name)
  input.duration = 30
  input.enemy.count = count
  return prepare(input)
}
async function combat(name: string, count?: number) {
  verify()
  const { base, team } = setup(name, count)
  const p = plans(team).find((p) => p.driver === team[0].id && p.title.includes('集中爆发'))
  const sample = await simulate(base + p.script + '\n', true)
  return { sample, team, rows: effectWindows(sample, team, 1800) }
}
const status = (key, frame, ended, msg = 'stat mod added', char_index = 0, extra = {}) => ({
  event: 'status',
  msg,
  frame,
  ended,
  char_index,
  logs: { key, ...extra },
})

test('recorded contributions supersede registered callbacks, follow stack values and omit constant resonance', () => {
  const { team } = setup(grass)
  const logs = [0, 1, 2, 3].map((i) => status('nahida-a1', 120, 900, 'stat mod added', i))
  logs.push(status('ironsting', 100, 600, 'stat mod added', 2))
  const statMods = [
    { key: 'hydro-res-hpp', index: 1, start: 0, end: 900, stats: { 'hp%': 0.25 } },
    { key: 'nahida-a1', index: 0, start: 120, end: 400, stats: { em: 226.1 } },
    { key: 'nahida-a1', index: 1, start: 400, end: 510, stats: { em: 226.1 } },
    { key: 'ironsting', index: 2, start: 100, end: 160, stats: { 'dmg%': 0.12 } },
    { key: 'ironsting', index: 2, start: 160, end: 600, stats: { 'dmg%': 0.24 } },
  ]
  const rows = effectWindows({ logs, statMods }, team, 900)
  assert.equal(rows.length, 4)
  assert.deepEqual(
    rows.map((r) => [r.key, r.start, r.end, r.source, r.recipient, r.detail]),
    [
      ['ironsting', 100, 160, 2, 2, '伤害加成 +12%'],
      ['nahida-a1', 120, 400, 0, 0, '元素精通 +226.1'],
      ['ironsting', 160, 600, 2, 2, '伤害加成 +24%'],
      ['nahida-a1', 400, 510, 0, 1, '元素精通 +226.1'],
    ],
  )
  assert.deepEqual(effectWindows({ logs, statMods: [] }, team, 900), [])
})

test('unmodified CLI uses actual expiry and front character for Nahida and Yelan, deduplicates unlabelled targets', async () => {
  const { sample, rows } = await combat(grass, 2)
  const dm = rows.filter((r) => r.key === 'dm-4pc')
  assert.ok(dm.length)
  assert.ok(
    dm.every(
      (r, i) =>
        r.target === null &&
        r.source === 0 &&
        r.kind === 'set' &&
        /目标未区分.*草抗.*-30%/.test(r.detail) &&
        (!i || dm[i - 1].end < r.start),
    ),
  )
  assert.ok(rows.some((r) => r.key === 'nahida-q' && r.label === '摩耶之殿'))
  assert.ok(rows.some((r) => r.key === 'ironsting' && r.source === 2 && r.kind === 'weapon'))
  assert.ok(rows.some((r) => r.key === 'flower-4pc-buff' && r.source === 2))
  assert.ok(!rows.some((r) => /icd|particle|-cd$|nahida-a4/.test(r.key)))
  for (const key of ['nahida-a1', 'yelan-a4']) {
    const spans = rows.filter((r) => r.key === key)
    assert.ok(spans.length)
    const applies = sample.logs.filter((r) => r.msg?.endsWith('mod added') && r.logs?.key === key)
    const swaps = sample.logs.filter((r) => r.event === 'action' && r.logs.action === 'swap')
    for (let f = 0; f < 1800; f++) {
      const active = swaps.findLast((r) => r.frame <= f)?.char_index ?? 0
      const accepted = applies.some((r) => r.char_index === active && r.frame <= f && f < r.ended)
      assert.deepEqual(
        spans.filter((r) => r.start <= f && f < r.end).map((r) => r.recipient),
        accepted ? [active] : [],
      )
    }
  }
})

test('unmodified CLI keeps Bennett residuals after swapping and each recipient of Noblesse and Raiden', async () => {
  const { sample, rows } = await combat('雷神国家队')
  for (const key of ['nob-4pc', 'raiden-e']) {
    const list = rows.filter((r) => r.key === key)
    assert.deepEqual(new Set(list.map((r) => r.recipient)), new Set([0, 1, 2, 3]))
    assert.ok(list.every((r) => r.source === (key === 'raiden-e' ? 0 : 2)))
  }
  const field = rows.find((r) => r.key === 'bennett-field' && r.recipient === 2)
  const first = sample.logs.find(
    (r) => r.msg === 'stat mod added' && r.logs.key === 'bennett-field' && r.char_index === 2,
  )
  assert.equal(field.source, 2)
  assert.equal(field.end, first.ended)
  assert.ok(
    sample.logs.some(
      (r) => r.event === 'action' && r.logs.action === 'swap' && field.start < r.frame && r.frame < field.end,
    ),
  )
  assert.ok(rows.some((r) => r.key === 'engulfing-er' && r.kind === 'weapon' && r.source === 0))
  assert.ok(rows.every((r) => r.start >= 0 && r.end <= 1800 && r.end > r.start))
})

test('two Deepwood wearers can refresh distinct enemies without assigning unverified sources', () => {
  const { team } = setup('菈乌玛月绽放', 2)
  const pair = (target, index, frame, ended = frame) => [
    status('dm-4pc', frame, ended, frame === ended ? 'enemy mod refreshed' : 'enemy mod added', -1, {
      target,
      ele: 'dendro',
      value: -0.3,
    }),
    { event: 'artifact', msg: 'dm 4pc proc', char_index: index, frame, logs: { char: index } },
  ]
  const logs = [
    ...pair(1, 2, 10, 500),
    ...pair(2, 2, 10, 480),
    ...pair(2, 2, 20),
    ...pair(1, 0, 30),
    status('dm-4pc', 40, 40, 'enemy mod refreshed', -1, { target: 2 }),
  ]
  const rows = effectWindows({ logs }, team, 490)
  assert.deepEqual(
    rows.map((r) => [r.target, r.source, r.start, r.end]),
    [
      [1, 2, 10, 30],
      [2, 2, 10, 40],
      [1, 0, 30, 490],
      [2, null, 40, 480],
    ],
  )
})

test('Jade Shield combines only identical full groups per enemy', () => {
  const { team } = setup('雷神绫人 · 常规', 2)
  const logs = [1, 2].flatMap((target) =>
    ['pyro', 'hydro', 'dendro', 'cryo', 'electro', 'geo', 'anemo', 'physical'].map((ele) =>
      status('zhongli-' + ele, 20, target === 2 && ele === 'cryo' ? 80 : 90, 'enemy mod added', -1, {
        target,
        ele,
        value: -0.2,
      }),
    ),
  )
  const rows = effectWindows({ logs }, team, 200)
  assert.equal(rows.filter((r) => r.target === 1).length, 1)
  assert.match(rows.find((r) => r.target === 1).detail, /全元素与物理抗性 -20%/)
  assert.equal(rows.filter((r) => r.target === 2).length, 8)
})

const shield = (name, frame, expiry?, msg = 'shield added', hp?) => ({
  event: 'shield',
  msg,
  frame,
  ended: frame,
  char_index: -1,
  logs: { name, expiry, ...(hp !== undefined ? { hp } : {}) },
})

test('shield windows follow refreshes, breaks and early expiry without inferring shields from stance', () => {
  const team = [{ id: 'danica' }, { id: 'thoma' }, { id: 'diona' }]
  const logs = [
    status('danica-maid-defend', 1, 200, 'status mod added'),
    shield('Thoma Skill', 10, 150, 'shield added', 12559.99),
    shield('Danica Skill', 15, 170),
    shield('Icy Paws (Shield)', 20, 40),
    shield('Icy Paws (Shield)', 20, 80, 'shield overridden'),
    shield('Thoma Burst', 30, 70, 'shield overridden', 12559.99),
    shield('Danica Skill', 35, 170, 'shield taking damage'),
    shield('Danica Skill', 45, 170, 'shield broken'),
    shield('Icy Paws (Shield)', 60, undefined, 'shield expired'),
    shield('Danica Skill', 95, 300),
  ]
  const rows = effectWindows({ logs }, team, 200)
  assert.deepEqual(
    rows.map((r) => [r.key, r.start, r.end, r.source]),
    [
      ['danica-maid-defend', 1, 200, 0],
      ['thoma-shield', 10, 70, 1],
      ['danica-shield', 15, 45, 0],
      ['diona-shield', 20, 60, 2],
      ['danica-shield', 95, 200, 0],
    ],
  )
  assert.equal(rows[1].detail, '护盾量 12,560 · 保护当前场上角色')
  assert.equal(rows[2].detail, '保护当前场上角色')
})

test('only team shields with a matching source count, excluding counters, personal shields and crystals', () => {
  const team = [{ id: 'beidou', cons: 1 }, { id: 'yanfei', cons: 4 }, { id: 'noelle' }, { id: 'columbina', cons: 1 }]
  const names = [
    'Tidecaller (Shield)',
    'Devotion (Shield)',
    'Rainsea Shield',
    'Crystallize cryo',
    'Danica Skill',
    "Sea Beast's Scourge (Shield)",
    'Supreme Amnesty (Shield)',
    'Noelle Skill',
  ]
  const logs = names.map((name) => shield(name, 1, 180))
  assert.deepEqual(
    effectWindows({ logs }, team, 200).map((r) => r.key),
    ['beidou-shield', 'yanfei-shield', 'noelle-shield'],
  )
  assert.deepEqual(
    effectWindows(
      { logs },
      [
        { id: 'beidou', cons: 0 },
        { id: 'yanfei', cons: 3 },
      ],
      200,
    ),
    [],
  )
})

test('both CLIs and observers keep real shields separate from stance and resistance effects', async () => {
  verify()
  for (const [name, script, id, other] of [
    [
      '冰神双冰双雷',
      'active danica; danica skill; odette skill, burst; mitya skill, burst; danica swap;',
      'danica',
      'danica-maid-defend',
    ],
    ['雷神绫人 · 常规', 'active zhongli; zhongli skill[hold=1];', 'zhongli', 'zhongli'],
  ]) {
    const { base, team } = setup(name)
    const sample = await simulate(base + script + ' wait(1800);\n', true, undefined, true)
    assert.ok(!sample.replay.warning, sample.replay.warning)
    for (const record of [sample, sample.replay]) {
      const event = record.logs.find((e) => e.event === 'shield' && e.msg === 'shield added')
      const rows = effectRows(effectWindows(record, team, 1800), 0, 1800)
      const row = rows.find((r) => r.key === id + '-shield')
      assert.ok(event && row && rows.some((r) => r.key === other))
      assert.equal(
        row.source,
        team.findIndex((c) => c.id === id),
      )
      assert.equal(row.recipient, null)
      if (id === 'danica') assert.equal(row.label, '御卫护盾')
      assert.match(row.detail, /^护盾量 [\d,]+ · 保护当前场上角色$/)
      assert.deepEqual(row.spans, [{ start: event.frame, end: Math.min(1800, event.logs.expiry), instant: false }])
    }
  }
})

test('CLI enemy events differentiate DEF, elemental resistance and physical resistance', () => {
  const team = ['nahida', 'lisa', 'xingqiu', 'klee'].map((id) => catalog.characters.find((c) => c.id === id))
  const logs = ['nahida-c2', 'lisa-a4', 'xingqiu-c2', 'kleec2', 'superconduct-phys-shred'].map((key) =>
    status(key, 20, 400, 'enemy mod added', -1),
  )
  const rows = effectWindows({ logs, target_details: [{}] }, team, 600)
  assert.deepEqual(
    rows.map((r) => [r.source, r.target, r.detail]),
    [
      [0, 1, '防御力 -30%'],
      [1, 1, '防御力 -15%'],
      [2, 1, '水抗性降低'],
      [3, 1, '防御力 -23.3%'],
      [null, 1, '物理抗性 -40%'],
    ],
  )
})

test('favonius procs include exact queued particle count and type with safe fallback', () => {
  const team = [
    { id: 'xilonen', name: '希诺宁', weapon: 'favoniussword' },
    { id: 'aethercryo', name: '旅行者', weapon: 'favoniuslance' },
    { id: 'xingqiu', name: '行秋', weapon: 'sacrificialsword' },
  ]
  const logs = [
    { event: 'weapon', msg: "favonius proc'd", frame: 120, ended: 120, char_index: 0 },
    {
      event: 'energy',
      msg: 'particle queued',
      frame: 120,
      ended: 120,
      char_index: -1,
      logs: { source: 'favonius-xilonen', count: 3, ele: 'none', delay: 100 },
    },
    { event: 'weapon', msg: "favonius proc'd", frame: 240, ended: 240, char_index: 1 },
    {
      event: 'energy',
      msg: 'particle queued',
      frame: 240,
      ended: 240,
      char_index: -1,
      logs: { source: 'favonius-travelercryo', count: 2, ele: 'cryo', delay: 100 },
    },
    { event: 'weapon', msg: "favonius proc'd", frame: 360, ended: 360, char_index: 0 },
    { event: 'weapon', msg: "sacrificial proc'd", frame: 420, ended: 420, char_index: 2 },
  ]
  const rows = effectWindows({ logs }, team, 600)
  assert.deepEqual(
    rows.map((r) => [r.start, r.detail]),
    [
      [120, '瞬时触发 · 产生 3 颗无色微粒'],
      [240, '瞬时触发 · 产生 2 颗冰微粒'],
      [360, '瞬时触发 · 产生 3 颗无色微粒'],
      [420, '瞬时触发 · 重置战技冷却'],
    ],
  )
})

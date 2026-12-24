import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { annotateHits } from '../lib/aura.ts'
import { appliedEffects } from '../lib/hit-effects.ts'
import { policyFeedback } from '../lib/policy-feedback.ts'

const vv = 'viridescentvenerer'
const team = [
  { id: 'sucrose', element: 'anemo', sets: [vv, vv] },
  { id: 'bennett', element: 'pyro' },
  { id: 'fischl', element: 'electro' },
  { id: 'lohen', element: 'cryo' },
]
const hit = (frame: number, changes = {}) => ({
  frame,
  index: 3,
  target: 1,
  damage: 100,
  tag: 1,
  element: 'cryo',
  ability: 'N1',
  aura: { applied: 1 },
  applied: [],
  ...changes,
})

test('VV gaps include never-swirled off-field damage and use only same-target aura providers', () => {
  const hits = [
    hit(1, { damage: 300, index: 2, element: 'electro' }),
    hit(2, { target: 2, damage: 0 }),
    hit(3, { target: 2, aura: { applied: 0 } }),
    hit(4, { target: 1, applied: [{ key: 'vvcryo', source: 0 }] }),
    hit(5, { target: 2, applied: [{ key: 'vvcryo', source: 0 }] }),
    hit(6, { target: 2, applied: [{ key: 'vvelectro', source: 0 }] }),
    hit(7, { index: 1, element: 'pyro', target: 2, damage: 999 }),
  ]
  const trace = { frames: 7 }
  const { swirls, refresh } = policyFeedback({ hits }, team, trace, 'lohen')
  assert.deepEqual(swirls, [
    { element: 'electro', target: 1, damage: 300, uncovered: 300, providers: ['fischl'] },
    { element: 'cryo', target: 2, damage: 300, uncovered: 200, providers: ['lohen'] },
  ])
  assert.deepEqual(refresh, [])
  const twoPiece = [{ ...team[0], sets: [vv, ''] }, ...team.slice(1)]
  assert.deepEqual(policyFeedback({ hits }, twoPiece, trace, 'lohen').swirls, [])
  assert.deepEqual(policyFeedback({ hits }, team, { ...trace, warning: 'incomplete' }, 'lohen').swirls, [])
})

test('refresh compares matching moves and real summon windows, keeping only trusted conditions', () => {
  const hits = [
    hit(30, {
      applied: [
        { source: 1, key: 'bennett-field' },
        { source: 0, key: 'unknown; wait(500);' },
      ],
    }),
    hit(60, { tag: 6, ability: 'Q', damage: 200 }),
    hit(70, { damage: 90 }),
    hit(80, { damage: 50, applied: [{ source: 1, key: 'bennett-field' }] }),
    hit(110, { damage: 500, tag: 4, ability: 'lingering damage' }),
  ]
  const logs = [
    { event: 'status', char_index: 2, frame: 20, ended: 60, logs: { key: 'oz-active' } },
    { event: 'status', char_index: 1, frame: 60, ended: 90, logs: { key: 'oz-active' } },
    { event: 'status', char_index: 2, frame: 75, ended: 95, logs: { key: 'oz-active' } },
  ]
  const active = [
    { frame: 0, data: 3 },
    { frame: 100, data: 0 },
  ]
  const { refresh } = policyFeedback({ hits }, team, { frames: 120, logs, active }, 'lohen')
  assert.deepEqual(refresh, [
    { id: 'fischl', key: '.fischl.oz-duration', ready: '(.fischl.skill.ready || .fischl.burst.ready)', uncovered: 290 },
    { id: 'sucrose', key: '', ready: '', uncovered: 140 },
    { id: 'bennett', key: '.status.bennettburst', ready: '.bennett.burst.ready', uncovered: 90 },
  ])
})

test('refresh checks the action that can restore each missing effect', () => {
  const members = ['sangonomiyakokomi', 'kukishinobu', 'kaedeharakazuha', 'lohen'].map((id) => ({ id }))
  const logs = ['kokomiskill', 'kuki-e'].map((key) => ({
    event: 'status',
    char_index: -1,
    frame: 1,
    ended: 30,
    logs: { key },
  }))
  const hits = [hit(10, { applied: [{ key: 'kazuha-a4-cryo', source: 2 }] }), hit(40)]
  const { refresh } = policyFeedback({ hits }, members, { frames: 100, logs }, 'lohen')
  assert.deepEqual(Object.fromEntries(refresh.map((g) => [g.id, g.ready])), {
    sangonomiyakokomi: '.sangonomiyakokomi.skill.ready',
    kukishinobu: '.kukishinobu.skill.ready',
    kaedeharakazuha: '(.kaedeharakazuha.skill.ready || .kaedeharakazuha.burst.ready)',
  })
  const gear = [
    hit(10, {
      applied: [
        { key: 'tom-4pc', source: 2 },
        { key: 'nob-4pc', source: 1 },
      ],
    }),
    hit(40),
  ]
  const { refresh: sets } = policyFeedback({ hits: gear }, members, { frames: 100 }, 'lohen')
  assert.deepEqual(Object.fromEntries(sets.map((g) => [g.key, g.ready])), {
    '.lohen.mods.tom-4pc': '.kaedeharakazuha.skill.ready',
    '.lohen.mods.nob-4pc': '.kukishinobu.burst.ready',
  })
})

test('field estimate ignores precasts, truncated final spans and physical zero-damage setup', () => {
  const trace = {
    frames: 1300,
    active: [0, 10, 100, 680, 800, 1090, 1190].map((frame, i) => ({ frame, data: i % 2 ? 1 : 3 })),
  }
  const actions = [100, 800, 1190].map((frame) => ({ frame, index: 3, action: 'attack' }))
  const hits = [
    hit(1, { element: 'physical', damage: 0 }),
    hit(820, { element: 'physical' }),
    hit(1300, { element: 'physical' }),
  ]
  assert.deepEqual(policyFeedback({ hits, actions }, team, trace, 'lohen').field, { frames: 580, physical: 1 })
})

test('lightweight driver diagnostics agree with the detailed replay for full and empty energy', async () => {
  for (const empty of [false, true]) {
    const { base, team } = prepare({ ...initial(catalog, '万达国际'), duration: 45, iterations: 8, empty })
    const driver = 'tartaglia'
    const plan = plans(team).find((p) => p.driver === driver && p.title === '集中爆发')
    const raw = await simulate(base + plan.script + '\n', true, undefined, true, 53)
    const light = parseSample(raw)
    annotateHits(light.hits, raw.replay, (hit, logs) => {
      hit.applied = appliedEffects(logs, hit, team)
    })
    const full = parseSample(raw, team)
    annotateHits(full.hits, raw.replay)
    const report = policyFeedback(light, team, raw.replay, driver)
    assert.deepEqual(report, policyFeedback(full, team, raw.replay, driver))
    assert.ok(report.swirls.some((g) => g.element === 'hydro' && g.providers.includes(driver)))
    assert.ok(report.swirls.some((g) => g.element === 'pyro' && g.providers.includes('xiangling')))
    assert.ok(report.field.frames > 0)
  }
})

import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReportView } from '../ui/src/components/calculator/ReportView.tsx'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { initial, startFlags } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { search, simulate } from '../lib/node/engine.ts'
import { plans } from '../lib/planner.ts'
import { policyRound } from '../lib/rotation-policy.ts'
import { parseSample } from '../lib/sample.ts'
import { auditCasts } from '../lib/energy.ts'

const party = (ids: string[], extra = {}) => ({
  ...initial(catalog),
  iterations: 8,
  duration: 45,
  firstSeed: 53,
  driver: ids[0],
  team: ids.map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  ),
  ...extra,
})
function setup(input, observed) {
  const { team, base } = prepare(input)
  const raw = plans(team).filter((p) => p.driver === input.driver)
  const parent = raw.find((p) => p.title === '集中爆发')
  const seen = new Set<string>(raw.map((p) => p.script))
  const empty = new Set<string>(input.team.filter((_, i) => startFlags(input)[i]).map((c) => c.id))
  const feedback = new Map([
    [
      input.driver,
      {
        policy: { swirls: [], field: { frames: 500, physical: 0 }, refresh: [] },
        energy: [],
        generators: [],
        ...observed,
      },
    ],
  ])
  const round = (parents, turn = 0) =>
    policyRound(parents, team, feedback, empty, input.duration * 60, true, turn, seen)
  return { team, base, parent, seen, round }
}

test('a one-off elemental opener competes with residual aura, off-field and dual-element setup', async () => {
  const input = party(['lohen', 'beidou', 'sucrose', 'bennett'])
  const observed = {
    policy: {
      field: { frames: 650, physical: 3 },
      refresh: [],
      swirls: [
        { element: 'cryo', target: 1, providers: ['lohen'] },
        { element: 'pyro', target: 1, providers: ['bennett'] },
      ],
    },
  }
  const { round, base, team, parent, seen } = setup(input, observed)
  const old = parent.adjust({ sequence: ['beidou', 'bennett', 'sucrose'] }, '先调序', '先调序。')
  const candidates = round([old])
  const opener = candidates.find((p) => p.group === 'swirl-cryo')
  assert.ok(opener)
  assert.doesNotMatch(opener.reason, /先调序/)
  assert.match(opener.script, /^active lohen;\nif .lohen.burst.ready \{ lohen burst; \}\nwhile 1/)
  assert.deepEqual(opener.order, ['sucrose', 'beidou', 'bennett'])
  assert.ok(candidates.some((p) => p.group === 'residual' && !p.script.split('while 1')[0].includes('burst;')))
  assert.ok(candidates.some((p) => p.group === 'swirl-pyro' && p.order[0] === 'bennett'))
  assert.ok(candidates.some((p) => p.group === 'double' && p.script.includes('.debuff.res.t0.vvpyro')))
  const replay = await simulate(base + opener.script + '\n', true, undefined, true, 53)
  const sample = parseSample(replay, team)
  assert.ok(sample.hits.some((h) => h.index === 0 && h.damage > 0 && h.applied.some((a) => a.key === 'vvcryo')))
  assert.deepEqual(auditCasts(replay.replay, team, sample.actions), [])
  for (const p of candidates) seen.add(p.script)
  const children = round([opener], 1)
  assert.ok(children.length > 0 && children.length <= 6)
  assert.ok(
    children.every(
      (p) => !seen.has(p.script) && p.script.startsWith('active lohen;') && p.order.join() === opener.order.join(),
    ),
  )
  const cold = setup({ ...input, emptyById: { lohen: true } }, observed)
  assert.ok(
    cold
      .round([cold.parent])
      .every((p) => !p.script.split('while 1')[0].includes('lohen burst;') && p.group !== 'rebuild'),
  )
})

test('field clock begins after setup and only a usable source can trigger the guarded exit', async () => {
  const input = party(['yoimiya', 'bennett', 'fischl', 'yunjin'])
  const { round, base, team, parent } = setup(input, {
    policy: {
      field: { frames: 612, physical: 4 },
      swirls: [],
      refresh: [
        { id: 'bennett', key: '.status.bennettburst', ready: '.bennett.burst.ready', uncovered: 300 },
        {
          id: 'fischl',
          key: '.fischl.oz-duration',
          ready: '(.fischl.skill.ready || .fischl.burst.ready)',
          uncovered: 250,
        },
      ],
    },
  })
  const candidates = round([parent])
  const exit = candidates.find((p) => p.group === 'refresh' && p.script.includes('.status.bennettburst'))
  assert.match(
    exit.script,
    /bennett burst;[\s\S]*let fieldStart = f\(\);[\s\S]*f\(\) - fieldStart >= 306 && .bennett.swap.ready && .status.bennettburst == 0 && \(.bennett.burst.ready\)/,
  )
  assert.ok(candidates.some((p) => p.script.includes('.fischl.oz-duration < 612')))
  const raw = await simulate(base + exit.script + '\n', true, undefined, true, 53)
  assert.deepEqual(auditCasts(raw.replay, team, parseSample(raw).actions), [])
  assert.ok(!round([parent.adjust({ skip: 'bennett' })]).some((p) => p.script.includes('.status.bennettburst')))
})

test('partial and empty starts preserve the actual participants and use bounded opening and recovery actions', async () => {
  const input = party(['raidenshogun', 'bennett', 'xiangling', 'rosaria'], {
    emptyById: { xiangling: true, raidenshogun: true },
  })
  const { round, base, parent, team } = setup(input, {
    energy: [
      { id: 'xiangling', deficit: 60 },
      { id: 'rosaria', deficit: 10 },
    ],
    generators: ['bennett', 'rosaria'],
  })
  const candidates = round([parent])
  const pickup = candidates.find((p) => p.group === 'battery')
  assert.match(
    pickup.script,
    /^active bennett;[\s\S]*bennett skill;[\s\S]*xiangling swap;[\s\S]*xiangling.arrival[\s\S]*if .xiangling.burst.ready[\s\S]*while 1/,
  )
  assert.ok(candidates.some((p) => p.group === 'rebuild' && p.script.includes('raidenshogun attack:6;')))
  assert.ok(candidates.some((p) => p.group === 'finish' && p.script.includes('f() < 2460')))
  for (const p of candidates) {
    assert.doesNotMatch(p.script, /ignore_burst_energy|start_energy|add stats|undefined/)
    const raw = await simulate(base + p.script + '\n', true, undefined, true, 53)
    assert.deepEqual(auditCasts(raw.replay, team, parseSample(raw).actions), [])
  }
})

test('the production search retains all original plans, respects a custom driver and ranks both generations', async () => {
  const input = party(['tartaglia', 'sucrose', 'xiangling', 'kukishinobu'], { empty: true })
  const original = structuredClone(input)
  const stages = new Set<string>()
  const r = await search(input, undefined, (e) => stages.add(e.stage))
  assert.deepEqual(input, original)
  assert.deepEqual(r.failed, [])
  assert.ok(stages.has('policy') && stages.has('combine') && stages.has('retest'))
  const children = r.ranking.filter((p) => p.kind === 'policy')
  assert.equal(children.length, r.optimization.policy)
  assert.ok(children.length > 0 && children.length <= 12)
  assert.ok(r.ranking.every((p) => p.driver === input.driver))
  assert.equal(r.ranking[0].dps, r.best.dps)
  assert.equal(r.best.dps, Math.max(...r.ranking.filter((p) => p.retested).map((p) => p.dps)))
  assert.ok(r.ranking.some((p) => p.retested && p.dps === r.firstPass))
  assert.equal(r.config, prepare({ ...input, iterations: r.optimization.retestIterations }).base + r.best.script + '\n')
  const html = renderToStaticMarkup(
    createElement(ReportView, {
      data: r,
      chars: prepare(input).team,
      baseline: null,
      onToggleBaseline: () => {},
      tab: 'ranking',
      setTab: () => {},
    }),
  )
  assert.ok(html.includes('排轴器 V2') && html.includes(children.length + ' 套起手'))
})

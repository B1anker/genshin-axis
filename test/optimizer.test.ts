import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { shortlist, timingVariants } from '../lib/optimizer.ts'
import { simulate, search } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { parseSample } from '../lib/sample.ts'
import { auditCasts } from '../lib/energy.ts'

const example = (name?: string): any => ({ ...initial(catalog, name), iterations: 8, duration: 40 })
const empty = { energy: [], aura: [], reactions: [], generators: [] }
function policy(team, driver, feedback, title = '循环补能') {
  const p = plans(team).find((p) => p.driver === driver && p.title === title)
  // A perfect Q count makes it possible to test replay-based candidates
  // independently from the aggregate E/Q mismatch heuristic.
  p.characters = team.map(({ id }) => ({ id, actions: { skill: 2, burst: 2 } }))
  return timingVariants(p, team, { ...empty, ...feedback })
}

test('same-target aura, recharge, actual reset and technique can be optimized together', async () => {
  const input = example('火神融化')
  input.enemy.count = 2
  const feedback = {
    energy: [{ id: 'citlali', cd: 0, wait: 79, deficit: 3, frame: 1505, particle: { frame: 1584 } }],
    aura: [{ id: 'mavuika', provider: 'citlali', needs: 'cryo', tag: 2, target: 2, delay: 35 }],
  }
  for (const technique of ['standard', 'doubleDash']) {
    input.team[0].technique = technique
    const { base, team } = prepare(input)
    const variants = policy(team, 'mavuika', feedback)
    const p = shortlist(variants, 14).find((v) => v.kind === 'combined' && v.script.includes('.element.t1.cryo'))
    assert.ok(p)
    assert.match(
      p.script,
      /\.citlali\.burst\.cd <= 85.*wait\(5\);.*if \.citlali\.burst\.ready.*canReset && \.citlali\.status\.sacrificial-cd > 0/s,
    )
    assert.doesNotMatch(p.script, /\.mavuika\.energy|add stats|ignore_burst_energy|start_energy/)
    assert.equal(p.script.includes('charge_cancel=1'), technique === 'doubleDash')
    assert.match(p.script, /mavuika burst;.*\.element\.t1\.cryo > 0.*mavuika charge/s)
    const raw = await simulate(base + p.script + '\n', true, undefined, true)
    const { actions } = parseSample(raw)
    assert.deepEqual(auditCasts(raw.replay, team, actions), [])
    const first = actions.find((a) => a.index === 3 && a.action === 'skill')
    const exit = actions.find((a) => a.frame > first.frame && a.action === 'swap')
    const extra = actions.filter((a) => a.index === 3 && a.frame < exit.frame && a.action === 'skill').length > 1
    const proc = raw.logs.some((e) => e.char_index === 3 && e.msg === "sacrificial proc'd" && e.frame < exit.frame)
    assert.equal(extra, proc)
  }
  input.team[3].weapon = 'thrillingtalesofdragonslayers'
  assert.ok(policy(prepare(input).team, 'mavuika', feedback).every((p) => !p.script.includes('sacrificial-cd')))
})

test('off-field Vaporize and Hyperbloom triggers can change the order, skills and battery', async () => {
  const { team, base } = prepare(example('雷神国家队'))
  const variants = policy(team, 'raidenshogun', {
    energy: [{ id: 'xiangling', cd: 4, wait: 40, deficit: 9, frame: 660, particle: { frame: 700 } }],
    generators: ['bennett', 'xiangling'],
    aura: [{ id: 'xiangling', tag: 6, target: 1, needs: 'hydro', provider: 'xingqiu', delay: 28 }],
  })
  assert.ok(variants.some((p) => p.order.join() === 'bennett,xingqiu,xiangling'))
  assert.ok(
    variants.some(
      (p) =>
        p.script.includes('bennett skill; }') &&
        p.script.includes('xiangling swap;') &&
        p.script.includes('if .xiangling.energy >= .xiangling.energymax { break; }'),
    ),
  )
  assert.ok(variants.every((p) => !p.script.includes('xingqiu attack')))
  const v = variants.find((p) => p.kind === 'aura')
  assert.match(
    v.script,
    /if \.xiangling\.burst\.ready.*element\.t0\.hydro.*if \.xiangling\.burst\.ready \{ xiangling burst; \}/s,
  )
  const stats = summary(await simulate(base + v.script + '\n'))
  assert.ok(stats.characters[3].reactions.vaporize > 0)
  const bloom = policy(prepare(example('草行久超绽放')).team, 'nahida', {
    reactions: [{ id: 'kukishinobu', reaction: 'hyperbloom', count: 30 }],
  })
  assert.ok(bloom.some((v) => v.kind === 'uptime' && v.script.match(/kukishinobu skill;/g).length === 2))
  assert.equal(bloom.length, new Set(bloom.map((p) => p.script)).size)
})

test('the final script keeps the custom build and mixed start intact, even with very low ER', async () => {
  const input = example('胡桃双水')
  input.driver = 'hutao'
  input.emptyById = { xingqiu: true, zhongli: true }
  input.team[0].cons = 1
  for (const c of input.team) for (const p of c.pieces) for (const sub of p.subs) if (sub[0] === 'er') sub[1] = 0
  const before = structuredClone(input)
  const { team } = prepare(input)
  const r = await search(input)
  assert.deepEqual(input, before)
  assert.equal(r.config, prepare({ ...input, iterations: r.optimization.retestIterations }).base + r.best.script + '\n')
  assert.doesNotMatch(r.best.script, /ignore_burst_energy|start_energy|add stats|add set|add weapon|^options/m)
  assert.equal(r.optimization.leaders, 1)
  assert.ok(r.ranking.every((p) => p.driver === 'hutao'))
  assert.ok(r.ranking.some((p) => p.kind === 'cycle'))
  assert.equal(r.optimization.initialCount, 4)
  assert.ok(r.best.dps >= r.firstPass)
  assert.equal(r.best.iterations, r.optimization.retestIterations)
  assert.deepEqual(r.failed, [])
  assert.deepEqual(r.sample.energy.warnings, [])
  assert.deepEqual(
    r.sample.trace.bursts.map((rows) => rows[0].data.value === 0),
    team.map((c) => !!before.emptyById[c.id]),
  )
  assert.deepEqual(
    r.optimization.initial.characters.map((c) => c.id),
    team.map((c) => c.id),
  )
})

test('fixed rotations do not advertise absent checks or overwrite earlier deep edits', () => {
  const { team } = prepare(example('刻菲激化'))
  const variants = policy(team, 'keqing', {
    energy: [{ id: 'fischl', cd: 0, wait: 30, deficit: 3 }],
    aura: [{ id: 'keqing', tag: 2, provider: 'nahida', target: 1, needs: 'quicken', delay: 10 }],
  })
  assert.ok(variants.every((v) => !v.reason.includes('菲谢尔的 Q 差')))
  const p = plans(team, true)[0]
  const short = p.adjust({ shift: -1 }, '缩短连段')
  assert.equal(short.adjust({ shift: 1 }, '延长连段'), short)
  const recast = p.adjust({ recast: 'nahida' }, '补纳西妲战技')
  assert.equal(recast.adjust({ feed: { id: 'keqing', source: 'zhongli', frames: 100 } }), recast)
})

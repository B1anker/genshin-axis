import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { plans, refinements } from '../lib/planner.ts'
import { search, simulate } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
async function run(preset, technique, title, empty = false) {
  const input = initial(catalog, preset)
  input.team[0].technique = technique
  const { base, team } = prepare({ ...input, empty, duration: 30, iterations: 8 })
  const plan = plans(team).find((p) => p.driver === team[0].id && p.title === title)
  const { logs } = await simulate(base + plan.script + '\n', true)
  const actions = logs.filter((x) => x.event === 'action' && x.logs.action)
  const firstQ = actions.find((x) => x.char_index === 0 && x.logs.action === 'burst').frame
  const nextSwap = actions.find((x) => x.frame > firstQ && x.logs.action === 'swap').frame
  const mine = logs.filter((x) => x.char_index === 0 && x.frame >= firstQ && x.frame < nextSwap)
  return {
    plan,
    firstQ,
    nextSwap,
    actions,
    mine,
    hits: mine.filter((x) => x.event === 'damage'),
    applied: mine.filter((x) => x.event === 'element' && x.msg === 'application'),
  }
}

test('ordinary Mavuika hits the target eight times, finishes and hands off after the hit', async () => {
  const { plan, firstQ, nextSwap, hits, applied, actions } = await run('火神融化', 'standard', '循环补能')
  assert.deepEqual(plan.order, ['xilonen', 'bennett', 'citlali'])
  assert.deepEqual(
    actions.filter((e) => e.frame <= firstQ && e.logs.action === 'swap').map((e) => e.logs.target),
    [...plan.order, 'mavuika'],
  )
  assert.match(plan.reason, /45 帧.*42 帧/)
  assert.equal(hits[0].logs.abil, 'Sunfell Slice')
  assert.equal(hits[0].logs.amp, 'melt')
  const cyclic = hits.filter((h) => h.logs.abil.endsWith('(Cyclic)'))
  // One target at 1.5 m, 15 buffered frames. The hit gate (42f) and
  // elemental application ICD (150f / 3 hits) run independently.
  assert.deepEqual(
    cyclic.map((x) => x.frame - firstQ),
    [136, 178, 220, 262, 304, 346, 389, 434],
  )
  const frames = new Set(applied.map((e) => e.frame))
  assert.deepEqual(
    cyclic.map((h) => frames.has(h.frame)),
    [true, false, false, true, true, false, false, true],
  )
  const final = hits.find((h) => h.logs.abil.endsWith('(Final)'))
  assert.equal(final.frame - cyclic.at(-1).frame, 45)
  assert.ok(nextSwap > final.frame)
})

test('Mavuika double dash restarts the spin with two real dash collisions per group', async () => {
  const { plan, firstQ, nextSwap, hits, applied, mine } = await run('火神融化', 'doubleDash', '循环补能')
  assert.match(plan.reason, /双玛头近似/)
  const bike = hits.filter((x) => x.logs.abil.startsWith('Flamestrider '))
  const combo = bike.slice(0, 7)
  assert.deepEqual(
    combo.map((x) => x.frame - firstQ),
    [136, 142, 162, 168, 188, 230, 275],
  )
  assert.deepEqual(
    combo.map((x) => x.logs.abil.split(' ').at(-1)),
    ['(Cyclic)', 'Sprint', '(Cyclic)', 'Sprint', '(Cyclic)', '(Cyclic)', '(Final)'],
  )
  assert.deepEqual(
    applied.filter((x) => x.frame >= combo[0].frame && x.frame <= combo.at(-1).frame).map((x) => x.frame - firstQ),
    [136, 168, 275],
  )
  assert.equal(bike.filter((x) => x.logs.abil.endsWith('(Final)')).length, 3)
  assert.equal(mine.filter((x) => x.event === 'action' && x.msg.includes('charge_cancel=1')).length, 6)
  assert.ok(nextSwap > bike.findLast((x) => x.logs.abil.endsWith('(Final)')).frame)
})

test('Skirk cancels two-hit strings and absorbs rifts on actual enhanced charged hits', async () => {
  for (const empty of [false, true]) {
    const { plan, actions, mine, hits } = await run('丝柯克冻结', 'chargeCancel', '持续输出', empty)
    assert.match(plan.reason, /两枚裂隙/)
    const inputs = actions.filter((x) => x.char_index === 0 && x.logs.action !== 'swap').map((x) => x.logs.action)
    assert.deepEqual(inputs.slice(0, 7), ['skill', 'attack', 'attack', 'burst', 'attack', 'attack', 'dash'])
    const charge = inputs.indexOf('charge')
    assert.deepEqual(inputs.slice(charge - 2, charge), ['attack', 'attack'])
    const chargedHits = hits.filter((x) => x.logs.abil.startsWith('Charge (Skill) '))
    assert.ok(chargedHits.length >= 3)
    assert.ok(
      chargedHits.some((hit) =>
        mine.some(
          (x) =>
            x.frame === hit.frame && x.event === 'energy' && x.logs.source === 'a1-void-rifts' && x.logs.added >= 8,
        ),
      ),
    )
  }
})

test('Skirk N5D N3CD uses one charged input, dashes and absorbs rifts on the delayed hits', async () => {
  for (const empty of [false, true]) {
    const { plan, actions, mine, hits, nextSwap } = await run('丝柯克冻结', 'fiveThree', '集中爆发', empty)
    assert.match(plan.reason, /5A 闪.*3A 重闪/)
    const inputs = actions.filter((x) => x.char_index === 0 && x.frame < nextSwap && x.logs.action !== 'swap')
    const five = [...Array(5).fill('attack'), 'dash']
    const three = [...Array(3).fill('attack'), 'charge', 'dash']
    assert.deepEqual(
      inputs.map((x) => x.logs.action),
      ['skill', 'burst', ...five, ...three, ...five, ...five],
    )
    assert.ok(inputs.every((x) => x.logs.stam_post >= 0))
    const start = inputs.findIndex((x) => x.logs.action === 'charge')
    const charge = inputs[start].frame
    assert.equal(inputs[start + 1].frame - charge, 27)
    const impacts = hits.filter((x) => x.logs.abil.startsWith('Charge (Skill) '))
    assert.deepEqual(
      impacts.map((x) => x.frame - charge),
      [28, 37, 46],
    )
    assert.ok(
      impacts.some((hit) =>
        mine.some(
          (x) =>
            x.frame === hit.frame && x.event === 'energy' && x.logs.source === 'a1-void-rifts' && x.logs.added >= 8,
        ),
      ),
    )
  }
})

test('technique changes only the corresponding on-field policies, including deep support permutations', () => {
  for (const [preset, technique, marker] of [
    ['丝柯克冻结', 'chargeCancel', 'skirk dash;'],
    ['丝柯克冻结', 'fiveThree', 'skirk attack:3;'],
    ['火神融化', 'doubleDash', 'charge_cancel=1'],
  ]) {
    const input = initial(catalog, preset)
    const before = plans(prepare(input).team, true)
    input.team[0].technique = technique
    const after = plans(prepare(input).team, true)
    assert.equal(after.length, before.length)
    after.forEach((plan, i) => {
      if (plan.driver === input.team[0].id) {
        assert.ok(plan.script.includes(marker))
        assert.ok(!before[i].script.includes(marker))
      } else assert.equal(plan.script, before[i].script)
    })
  }
})

test('Mavuika melt keeps zero physical hits and Bennett always uses E before Q', async () => {
  for (const technique of ['standard', 'doubleDash']) {
    const input = initial(catalog, '火神融化')
    input.team[0].technique = technique
    const { base, team } = prepare({ ...input, duration: 40, iterations: 8 })
    const mavuikaPlans = plans(team).filter((p) => p.driver === 'mavuika')
    assert.deepEqual(
      mavuikaPlans.map((p) => p.title),
      ['短轴快切', '集中爆发', '持续输出', '循环补能'],
    )

    for (const plan of plans(team, true)) {
      if (plan.driver !== 'bennett') {
        assert.ok(plan.script.includes('bennett skill;'), `${plan.title} missing bennett skill`)
        const skillIdx = plan.script.indexOf('bennett skill;')
        const burstIdx = plan.script.indexOf('bennett burst;')
        assert.ok(burstIdx > skillIdx, `${plan.title} must cast bennett E before Q`)
      }
    }

    for (const plan of mavuikaPlans) {
      const { logs } = await simulate(base + plan.script + '\n', true, undefined, false, 12345)
      const physHits = logs.filter((x) => x.event === 'damage' && x.char_index === 0 && x.logs.ele === 'physical')
      assert.equal(physHits.length, 0, `${technique} / ${plan.title} dealt physical damage`)
      const benActions = logs.filter(
        (x) => x.char_index === 2 && x.event === 'action' && (x.logs.action === 'skill' || x.logs.action === 'burst'),
      )
      assert.deepEqual(
        benActions.slice(0, 2).map((x) => x.logs.action),
        ['skill', 'burst'],
        `${technique} / ${plan.title} Bennett opening`,
      )
    }

    const parent = mavuikaPlans.find((p) => p.title === '循环补能')
    const data = summary(await simulate(base + parent.script + '\n'))
    const extras = refinements([{ ...parent, ...data }])
    assert.ok(extras.every((p) => !p.title.includes('班尼特仅爆发')))
    assert.ok(extras.every((p) => p.script.includes('bennett skill;')))
  }

  const input = initial(catalog, '火神融化')
  const res = await search({ ...input, duration: 40, iterations: 8, firstSeed: 12345 })
  const physHits = res.sample.hits.filter((h) => h.index === 0 && h.element === 'physical')
  assert.equal(physHits.length, 0)
  const benActions = res.sample.actions.filter((a) => a.index === 2 && (a.action === 'skill' || a.action === 'burst'))
  assert.ok(benActions.some((a) => a.action === 'skill'))
  assert.ok(benActions.some((a) => a.action === 'burst'))
  assert.deepEqual(
    benActions.slice(0, 2).map((a) => a.action),
    ['skill', 'burst'],
  )
})

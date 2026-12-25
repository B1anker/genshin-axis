import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { plans, refinements } from '../lib/planner.ts'
import { simulate } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
function config(ids) {
  const team = ids.split(' ').map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  return { ...initial(catalog), team, duration: 20, iterations: 8 }
}
const moves = (s, i) =>
  s.logs
    .filter((x) => x.char_index === i && x.event === 'action' && x.logs?.action && x.logs.action !== 'swap')
    .map((x) => x.logs.action)

test('Nilou completes the water ring without Q in both Bloom and Lunar-Bloom rotations', async () => {
  for (const ids of ['sangonomiyakokomi nilou nahida baizhu', 'columbina nilou nahida lauma']) {
    const { base, team } = prepare(config(ids))
    const pool = plans(team, true)
    assert.ok(pool.every((p) => p.script.includes('nilou skill:4;') && !p.script.includes('nilou burst;')))
    const p = pool.filter((p) => p.driver === team[0].id).at(-1)
    const sample = await simulate(base + p.script + '\n', true)
    assert.deepEqual(moves(sample, 1).slice(0, 4), Array(4).fill('skill'))
    assert.ok(sample.logs.some((x) => x.event === 'damage' && x.char_index === 1 && x.logs.abil === 'Tranquility Aura'))
  }
  const { team } = prepare(config('sangonomiyakokomi nilou nahida fischl'))
  assert.ok(plans(team).some((p) => p.script.includes('nilou burst;')))
})

test('C6 Faruzan uses Q directly and only aims for energy when necessary', async () => {
  const input = config('xiao faruzan furina xianyun')
  for (const [cons, empty, expected] of [
    [6, false, ['burst']],
    [6, true, ['skill', 'aim']],
    [5, false, ['skill', 'aim', 'burst']],
  ] as [number, boolean, string[]][]) {
    input.team[1].cons = cons
    const { base, team } = prepare({ ...input, empty })
    const p = plans(team).find((p) => p.driver === 'xiao' && p.title === '集中爆发')
    const sample = await simulate(base + p.script + '\n', true)
    assert.deepEqual(moves(sample, 1).slice(0, expected.length), expected)
    if (cons === 6 && !empty) {
      assert.ok(!moves(sample, 1).includes('skill'))
      assert.ok(
        sample.logs.some((x) => x.event === 'damage' && x.char_index === 1 && x.logs.abil === 'Pressurized Collapse'),
      )
    }
  }
})

test('Xingqiu uses EQ or QE, appending E only after an actual Sacrificial Sword proc', async () => {
  const input = config('raidenshogun xingqiu bennett xiangling')
  for (const weapon of ['sacrificialsword', 'favoniussword']) {
    input.team[1].weapon = weapon
    const { base, team } = prepare(input)
    const pool = plans(team, true)
    assert.ok(pool.filter((p) => p.driver !== 'xingqiu').every((p) => !p.script.includes('xingqiu attack')))
    for (const [title, opening] of [
      ['短轴快切', ['skill', 'burst']],
      ['循环补能', ['burst', 'skill']],
    ]) {
      const plan = pool.find((p) => p.driver === 'raidenshogun' && p.title === title)
      const sample = await simulate(base + plan.script + '\n', true)
      const reset = sample.logs.some(
        (x) => x.char_index === 1 && x.event === 'weapon' && x.msg === "sacrificial proc'd",
      )
      assert.deepEqual(moves(sample, 1), reset ? [...opening, 'skill'] : opening)
    }
  }
})

test('deep search compares E-only, Q-only and paired utility without changing the driver', async () => {
  const { base, team } = prepare(config('yoimiya zhongli yelan yunjin'))
  const plan = plans(team, true).find((p) => p.driver === 'yoimiya' && p.title === '集中爆发')
  const data = summary(await simulate(base + plan.script + '\n'))
  const extras = refinements([{ ...plan, ...data }])
  assert.ok(extras.length <= 9)
  for (const [name, casts] of [
    ['云堇仅战技', ['skill']],
    ['云堇仅爆发', ['burst']],
  ]) {
    const variant = extras.find((p) => p.title.endsWith(name))
    assert.equal(variant.driver, 'yoimiya')
    const sample = await simulate(base + variant.script + '\n', true)
    assert.deepEqual([...new Set(moves(sample, 3))], casts)
  }
  assert.ok(data.characters[3].actions.skill && data.characters[3].actions.burst)
})

import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { coverage, switches } from '../shared/team/mechanics.ts'
import { build } from '../shared/team/builds.ts'
import { prepare, Invalid } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { verifyRuntime } from '../lib/node/axis.ts'
import { runObserverSeed } from '../scripts/compare-engines.ts'
import { parseSample } from '../lib/sample.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const party = (...ids) => ids.map((id) => catalog.characters.find((c) => c.id === id))
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' != ' + expected)
async function logs(input, script) {
  const { base } = prepare({ ...input, duration: 20, iterations: 8 })
  return (await simulate(base + script + '\n', true)).logs
}

test('a second learned Hexerei enables the buffs on actual damage, not just on the team label', async () => {
  const input = initial(catalog, '菲谢尔双魔导')
  // Avoid Sacrificial Sword resets. Compare stats before the random crit roll.
  Object.assign(input.team[2], { weapon: 'skywardblade', refine: 1 })
  const script =
    'active xingqiu; xingqiu burst,attack,skill; fischl skill; sucrose skill,burst; bennett burst,skill; while 1 { bennett attack; }'
  const on = await logs(input, script)
  assert.ok(coverage(prepare(input).team).labels.some((l) => l.includes('满足双魔导')))
  input.team[1].unlocks = { hexerei: false }
  const off = await logs(input, script)
  assert.ok(coverage(prepare(input).team).labels.some((l) => l.includes('未达双魔导')))
  assert.match(prepare(input).base, /sucrose char .*hexerei=0/)
  const first = (events, i) => events.find((e) => e.char_index === i && e.event === 'calc').logs
  near(first(on, 1).em - first(off, 1).em, 90)
  near(first(on, 1).bonus_dmg - first(off, 1).bonus_dmg, 0.0571428)
  const press = (events) => events.find((e) => e.msg === 'Passion Overload (Press)' && e.event === 'calc').logs
  near(press(on).atk_per - press(off).atk_per, 0.225)
  assert.ok(off.some((e) => e.event === 'damage' && e.msg === 'electrocharged'))
  assert.ok(!JSON.stringify(off).includes('fischl-hexerei-em'))
})

test('Venti, Klee and Albedo support Hexerei in all parties', async () => {
  for (const id of ['venti', 'albedo', 'klee']) {
    assert.equal(switches(id).hexerei, '已完成魔导课业')
  }
  const fullParty = coverage(party('fischl', 'venti', 'albedo', 'klee'), undefined)
  assert.ok(fullParty.labels.some((l) => l.includes('魔导 4 人 · 满足双魔导')))
  assert.deepEqual(fullParty.warnings, [])

  const baseState: any = {
    ...initial(catalog, '菲谢尔双魔导'),
    duration: 25,
    iterations: 8,
    team: ['fischl', 'venti', 'xingqiu', 'anastasya'].map((id) => build(party(id)[0], catalog)),
  }
  Object.assign(baseState.team[2], { weapon: 'skywardblade', refine: 1 })
  const script =
    'active xingqiu; xingqiu burst; fischl skill; venti skill; venti attack:3; xingqiu attack:2; fischl attack:4;\n'

  const rt = verifyRuntime()
  assert.ok(rt.runner)

  const prepOn = prepare(baseState)
  assert.ok(coverage(prepOn.team, undefined).labels.some((l) => l.includes('魔导 2 人 · 满足双魔导')))
  assert.doesNotMatch(prepOn.base, /venti char .*hexerei=0/)

  const stateOff = structuredClone(baseState)
  stateOff.team[1].unlocks = { hexerei: false }
  const prepOff = prepare(stateOff)
  assert.ok(coverage(prepOff.team, undefined).labels.some((l) => l.includes('魔导 1 人 · 未达双魔导')))
  assert.match(prepOff.base, /venti char .*hexerei=0/)

  const [traceOn, traceOff] = await Promise.all([
    runObserverSeed(rt.runner!, prepOn.base + script, 456),
    runObserverSeed(rt.runner!, prepOff.base + script, 456),
  ])

  assert.ok(
    JSON.stringify(traceOn.logs).includes('fischl-hexerei-em'),
    'Expected fischl-hexerei-em when Venti Hexerei is on',
  )
  assert.ok(
    !JSON.stringify(traceOff.logs).includes('fischl-hexerei-em'),
    'Expected no fischl-hexerei-em when Venti Hexerei is off',
  )

  // Fischl gains +90 EM after Electro-Charged under double Hexerei
  const fischlCalcsOn = traceOn.logs.filter((e: any) => e.char_index === 0 && e.event === 'calc')
  const fischlCalcsOff = traceOff.logs.filter((e: any) => e.char_index === 0 && e.event === 'calc')
  const maxEmOn = Math.max(...fischlCalcsOn.map((e: any) => e.logs.em))
  const maxEmOff = Math.max(...fischlCalcsOff.map((e: any) => e.logs.em))
  near(maxEmOn - maxEmOff, 90)

  // Venti Swirl / Anemo skill damage differs when Hexerei is active vs disabled
  const sampleOn = parseSample(traceOn, prepOn.team)
  const sampleOff = parseSample(traceOff, prepOff.team)
  const ventiSwirlOrSkillOn = sampleOn.hits
    .filter((h: any) => h.index === 1)
    .reduce((s: number, h: any) => s + h.damage, 0)
  const ventiSwirlOrSkillOff = sampleOff.hits
    .filter((h: any) => h.index === 1)
    .reduce((s: number, h: any) => s + h.damage, 0)
  assert.notEqual(ventiSwirlOrSkillOn, ventiSwirlOrSkillOff)
})

test('Beidou C6 Revelation affects live Cryo resistance only when enabled', async () => {
  const input = {
    ...initial(catalog, '雷神国家队'),
    duration: 20,
    iterations: 8,
    driver: 'beidou',
    team: party('beidou', 'odette', 'kaeya', 'layla').map((meta) => build(meta, catalog)),
  }
  input.team[0].cons = 6
  const run = async (revelation: boolean) => {
    Object.assign(input.team[0], { unlocks: { revelation } })
    const { base, team } = prepare(input)
    const raw = await simulate(
      base + 'active kaeya; kaeya skill; beidou burst; kaeya burst; wait(400);',
      true,
      undefined,
      true,
      '42',
    )
    return parseSample(raw, team).hits.flatMap((hit) => hit.applied)
  }
  const key = 'beidou-c6-revelation-cryo'
  assert.deepEqual(coverage(input.team).warnings, [])
  const applied = (await run(true)).find((row) => row.key === key)
  assert.equal(applied?.source, 0)
  assert.equal(applied?.detail, '目标冰抗性 -15%')
  assert.ok(!(await run(false)).some((row) => row.key === key))
})

test('two Moonsigns do not grant Lunar conversion and enabled reactions may have zero observations', () => {
  const full = coverage(party('aino', 'illuga', 'fischl', 'xingqiu'))
  assert.ok(full.labels.some((l) => l.includes('满辉')))
  assert.ok(full.labels.some((l) => l.includes('未开启月反应转换')))
  assert.equal(full.reactions.length, 0)
  for (const [preset, key] of [
    ['菲林斯月感电', 'lunarcharged'],
    ['兹白月结晶', 'lunarcrystallize'],
    ['菈乌玛月绽放', 'lunarbloom'],
    ['奥黛塔星扩散', 'stellar-swirl'],
  ]) {
    const { team } = prepare(initial(catalog, preset))
    const observed = (n) =>
      coverage(team, { characters: team.map((_, i) => ({ reactions: { [key]: i < 2 ? n : 0 } })) })
    assert.deepEqual(
      coverage(team).reactions.find((r) => r.key === key),
      { key, mean: undefined },
    )
    assert.equal(observed(0).reactions.find((r) => r.key === key).mean, 0)
    assert.equal(observed(1.5).reactions.find((r) => r.key === key).mean, 3)
  }
})

test('personal revelation affects Yae follow-ups independently of Cryo Traveler conversion', async () => {
  const input = initial(catalog, '冰主星超导')
  const script = 'active yaemiko; yaemiko skill:3; aethercryo skill,burst; while 1 { wriothesley attack; }'
  const on = await logs(input, script)
  input.team[1].unlocks = { revelation: false }
  const off = await logs(input, script)
  const sakura = (e) => e.event === 'damage' && e.msg === 'Sesshou Sakura (Stellar-Conduct)'
  assert.ok(on.some(sakura))
  assert.ok(!off.some(sakura))
  assert.ok(off.some((e) => e.event === 'damage' && e.msg === 'Frostbound Javelin (Stellar-Conduct)'))
  assert.ok(coverage(prepare(input).team).reactions.some((r) => r.key === 'stellar-conduct'))
  assert.equal(coverage(party('yaemiko', 'diona', 'fischl', 'wriothesley')).reactions.length, 0)
})

test('both Travelers accept only the three story flags and the engine applies their stats', async () => {
  const input = initial(catalog, '冰主星超导')
  assert.deepEqual(switches('aethercryo'), switches('luminecryo'))
  const attack = async () =>
    (await logs(input, 'active aethercryo; while 1 { aethercryo attack; }')).find((e) => e.event === 'calc').logs
  const on = await attack()
  input.team[0].unlocks = { base_atk_buff: false, skirk_story_buff: false, true_moon_story_buff: false }
  const off = await attack()
  near(on.base_atk - off.base_atk, 10)
  // Cryo Traveler also converts 8% of total ATK to EM, capped at 160.
  const fromAttack = (c) => Math.min(c.total_scaling * 0.08, 160)
  near(on.em - off.em, 75 + fromAttack(on) - fromAttack(off))
  near(on.cr - off.cr, 0.1)
  near(on.atk_per - off.atk_per, 0.2)
})

test('only boolean switches allowed for each character reach the config', () => {
  const input = initial(catalog, '菲谢尔双魔导')
  for (const unlocks of [
    null,
    [],
    { hexerei: 0 },
    { hexerei: 'false' },
    { constructor: false },
    { revelation: true },
    { base_atk_buff: true },
    { 'hexerei=0];': true },
  ]) {
    input.team[0].unlocks = unlocks
    assert.throws(() => prepare(input), Invalid)
  }
  input.team[0].unlocks = { hexerei: true }
  assert.doesNotMatch(prepare(input).base, /hexerei=0/)
})

import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { plans } from '../lib/planner.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

const team = (ids) => ids.split(' ').map((id) => ({ id }))
const national = team('raidenshogun xingqiu bennett xiangling')

test('all four drivers compete, even if the party order changes', () => {
  const candidates = plans(national)
  assert.equal(candidates.length, 16)
  assert.equal(new Set(candidates.map((p) => p.script)).size, 16)
  for (const { id } of national) {
    assert.equal(candidates.filter((p) => p.driver === id).length, 4)
  }
  assert.deepEqual(
    candidates.map((p) => p.script).sort(),
    plans([...national].reverse())
      .map((p) => p.script)
      .sort(),
  )
})

test('Raiden National casts the eye first, snapshots Pyronado and funnels Bennett particles', () => {
  const p = plans(national).find((p) => p.driver === 'raidenshogun' && p.title === '循环补能')
  assert.match(p.script, /^active raidenshogun;/)
  assert.match(
    p.script,
    /raidenshogun skill;.*xingqiu burst;.*bennett burst;.*xiangling burst;.*raidenshogun burst;.*bennett skill; xiangling attack:2;/s,
  )
  assert.match(p.script, /if \.raidenshogun\.burst\.ready/)
})

test('gear and constellation change the candidate actions', () => {
  const party = team('hutao yelan xingqiu zhongli')
  const base = plans(party)[1].script
  assert.match(base, /skill\[hold=1\]/)
  assert.match(base, /hutao jump;/)
  party[0].cons = 1
  party[2].weapon = 'sacrificialsword'
  const improved = plans(party)[1].script
  assert.match(improved, /hutao dash;/)
  assert.equal(improved.match(/if \.xingqiu\.skill\.ready/g).length, 2)

  const supports = team('nahida kukishinobu xingqiu barbara')
  supports[3].weapon = 'thrillingtalesofdragonslayers'
  const lean = plans(supports)[2].script
  assert.match(lean, /kukishinobu skill;.*barbara skill;.*nahida burst;/s)
  assert.doesNotMatch(lean, /kukishinobu burst;/)
  supports[1].sets = ['noblesseoblige', 'noblesseoblige']
  assert.match(plans(supports)[2].script, /kukishinobu burst;/)
})

test('every listed character has an on-field policy, without energy overrides', () => {
  for (const { id } of catalog.characters) {
    const others = catalog.characters.filter((c) => c.id !== id && !/^(aether|lumine)/.test(c.id)).slice(0, 3)
    const candidates = plans([{ id }, ...others]).filter((p) => p.driver === id)
    assert.ok(candidates.length >= 4 && candidates.length <= (id === 'durin' ? 10 : 5))
    assert.deepEqual(
      candidates.slice(0, 4).map((p) => p.title.split(' · ')[0]),
      ['短轴快切', '集中爆发', '持续输出', '循环补能'],
    )
    for (const p of candidates) {
      assert.match(p.script, new RegExp(id + ' (attack|charge|aim)'))
      assert.doesNotMatch(p.script, /ignore_burst_energy|sleep\(|undefined/)
    }
  }
})

test('reject duplicate or unlisted ids before script interpolation', () => {
  assert.throws(() => plans(team('raiden raiden raiden raiden')))
  assert.throws(() => plans([...national.slice(0, 3), { id: 'eula;' }]))
})

test('extra policies preserve the generic pool and try all six support orders in deep mode', () => {
  const party = team('odette kaedeharakazuha sucrose layla')
  const quick = plans(party)
  const deep = plans(party, true)
  assert.equal(quick.length, 20)
  assert.equal(deep.length, 120)
  assert.ok(quick.slice(0, 16).every((p) => !p.script.includes('odette-skill-recast')))
  assert.ok(quick.slice(16).every((p) => p.script.includes('odette-skill-recast')))
  for (const { id } of party) {
    const extra = deep.slice(96).filter((p) => p.driver === id)
    assert.equal(new Set(extra.map((p) => p.order.join())).size, 6)
    assert.equal(new Set(extra.map((p) => p.script)).size, 6)
    assert.ok(extra.every((p) => !p.order.includes(id)))
  }
})

// Assert actual damage sources instead of a DPS threshold: crits, particles
// and the winning support permutation can all vary from one run to another.
test('gcsim executes the stellar and lunar follow-up hits', async () => {
  verify()
  const cases: [string, string, ...[number, string][]][] = [
    [
      'odette kaedeharakazuha sucrose layla',
      'sucrose',
      [0, "Coda at Dawn's Tolling (Stellar Swirl)"],
      [0, '"Plume" Dance Move (Stellar Swirl)'],
    ],
    ['sandrone odette fischl diona', 'sandrone', [0, 'Condensed Beam (Stellar-Conduct)']],
    ['flins ineffa columbina sucrose', 'flins', [0, 'Thunderous Symphony']],
    ['zibai columbina illuga zhongli', 'zibai', [0, "Spirit Steed's Stride (Lunar-Crystallize)"]],
    [
      'columbina lauma nilou nahida',
      'columbina',
      [0, 'Moondew Cleanse'],
      [1, 'Hymn of Eternal Rest (Hold) (Lunar-Bloom)'],
    ],
  ]
  for (const [ids, driver, ...hits] of cases) {
    const input = initial(catalog)
    input.team = ids.split(' ').map((id) =>
      build(
        catalog.characters.find((c) => c.id === id),
        catalog,
      ),
    )
    input.iterations = 8
    const { base, team } = prepare(input)
    const plan = plans(team)
      .slice(16)
      .find((p) => p.driver === driver)
    assert.ok(plan, driver)
    const result = summary(await simulate(base + plan.script + '\n'))
    assert.equal(result.duration, input.duration)
    for (const [index, source] of hits) assert.ok(result.characters[index].sources[source] > 0, source)
  }
})

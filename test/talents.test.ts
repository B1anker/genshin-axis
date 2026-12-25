import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { talentBonuses, talentLevels } from '../shared/team/talents.ts'
import { talentLevels as editorLevels } from '../shared/team/talents.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

function details(id) {
  return JSON.parse(readFileSync(new URL('../data/characters/' + id + '.json', import.meta.url), 'utf8'))
}

test('the C3/C5 map agrees with every local constellation and never changes the build', () => {
  for (const { id } of catalog.characters) {
    const { skills, constellations } = details(id)
    const member = { id, talents: [7, 8, 9], cons: 0 }
    const expected = [...member.talents]
    const sources: { amount: number; cons: number; source: string }[][] = [[], [], []]
    if (id === 'tartaglia') sources[0].push({ amount: 1, cons: 0, source: id })
    if (id === 'tartaglia') expected[0]++
    for (let n = 0; n <= (id === 'aloy' ? 0 : 6); n++) {
      member.cons = n
      if (n === 3 || n === 5) {
        const { description } = constellations.find((c) => c.level === n)
        const matching = skills.filter((s) => s.name && description.includes(s.name))
        assert.equal(matching.length, 1, id)
        const slot = ['normal', 'skill', 'burst'].indexOf(matching[0].kind)
        assert.ok(slot >= 0, id)
        assert.match(description, /提[高升]3级/, id)
        sources[slot].unshift({ amount: 3, cons: n, source: id })
        expected[slot] += 3
      }
      assert.deepEqual(talentBonuses([member], 0), sources, id + ' C' + n)
      assert.deepEqual(talentLevels([member], 0), expected, id + ' C' + n)
      assert.deepEqual(member.talents, [7, 8, 9])
    }
  }
})

test('Xilonen C3 previews level 13 and uses its damage and shred once with a level 10 input', async () => {
  verify()
  const input = initial(catalog, '火神融化')
  const skill = details('xilonen').skills.find((s) => s.kind === 'skill')
  const index = input.team.findIndex((c) => c.id === 'xilonen')
  input.team[index].talents = [9, 10, 9]
  for (const cons of [0, 3]) {
    input.team[index].cons = cons
    const { team, base } = prepare(input)
    assert.deepEqual(talentBonuses(team, index)[1], cons ? [{ amount: 3, cons: 3, source: 'xilonen' }] : [])
    const levels = [9, cons ? 13 : 10, 9]
    assert.deepEqual(editorLevels(team, index), levels)
    assert.deepEqual(talentLevels(team, index), levels)
    const raw = await simulate(base + 'active xilonen; xilonen skill, attack:2; mavuika skill;\n', true)
    assert.deepEqual(raw.character_details[index].talents, { attack: 9, skill: 10, burst: 9 })
    const { hits } = parseSample(raw)
    const [multiplier, shred] = skill.levels[levels[1] - 1].params
    assert.equal(hits.find((h) => h.index === index).calc.talent, multiplier)
    const pyro = hits.find((h) => h.element === 'pyro')
    assert.ok(Math.abs(pyro.calc.res - (input.enemy.res.pyro / 100 - shred)) < 1e-8)
  }
})

function party(ids) {
  const team = ids.map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  team[2].cons = 6
  return prepare({ ...initial(catalog), team })
}

test('Skirk requires both hydro and cryo, with no other elements', () => {
  const cryo = party(['skirk', 'kaeya', 'wriothesley', 'shenhe']).team
  assert.deepEqual(talentLevels(cryo, 0), [9, 9, 9])
  const mixed = party(['skirk', 'tartaglia', 'xingqiu', 'bennett']).team
  assert.deepEqual(talentLevels(mixed, 0), [10, 9, 9])
  assert.deepEqual(talentLevels(mixed, 2), [10, 12, 12])
})

test('Xingqiu C6 with Tartaglia and Skirk uses all three adjusted multipliers in gcsim', async () => {
  verify()
  const { team, base } = party(['tartaglia', 'skirk', 'xingqiu', 'furina'])
  assert.deepEqual(talentLevels(team, 0), [10, 10, 9])
  assert.deepEqual(talentLevels(team, 1), [10, 10, 9])
  const adjusted = talentLevels(team, 2)
  assert.deepEqual(adjusted, [10, 13, 12])
  assert.deepEqual(talentBonuses(team, 2), [
    [{ amount: 1, cons: 0, source: 'tartaglia' }],
    [
      { amount: 3, cons: 5, source: 'xingqiu' },
      { amount: 1, cons: 0, source: 'skirk' },
    ],
    [{ amount: 3, cons: 3, source: 'xingqiu' }],
  ])
  const raw = await simulate(base + 'active xingqiu;\nxingqiu attack, skill, burst, attack:6;\n', true)
  assert.deepEqual(raw.character_details[2].talents, { attack: 9, skill: 9, burst: 9 })
  const { hits } = parseSample(raw)
  const { skills } = details('xingqiu')
  const abilities = ['Normal 0', 'Guhua Sword: Fatal Rainscreen 0', 'Guhua Sword: Raincutter']
  abilities.forEach((ability, slot) => {
    const hit = hits.find((h) => h.index === 2 && h.ability === ability)
    assert.equal(hit.calc.talent, skills[slot].levels[adjusted[slot] - 1].params[0], ability)
  })
})

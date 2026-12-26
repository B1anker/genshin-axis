import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { loadEquipment } from '../lib/node/equipment.ts'
import { extraCharacters, recentCharacters, aliases } from '../shared/team/roster.ts'
import { initial } from '../shared/team/settings.ts'
import { coverage } from '../shared/team/mechanics.ts'
import { initialPanel } from '../lib/node/panel.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { simulate, search } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { energyReport } from '../lib/energy.ts'
import { annotateHits } from '../lib/aura.ts'
import { talentLevels } from '../shared/team/talents.ts'

const { catalog } = loadEquipment()
const make = (name, empty = false) => ({ ...initial(catalog, name), duration: 45, iterations: 8, empty })
const members = (...ids) => ids.map((id) => catalog.characters.find((c) => c.id === id))

test('extended roster has local art, alias, constellation progression and distinct conversions', () => {
  assert.ok(aliases.anastasya.includes('冰神'))
  const atFive = {
    anastasya: [9, 12, 12],
    danica: [9, 12, 12],
    mitya: [12, 12, 9],
    valeriy: [12, 12, 9],
    vesna: [9, 12, 12],
    lohen: [9, 12, 12],
  }
  for (const c of members(...extraCharacters, 'vodyanitsa')) {
    assert.ok(recentCharacters.includes(c.id) && c.image && c.constellations.length === 6)
    assert.ok(c.constellations.every((x) => x.image))
    assert.equal(c.skills.filter((x) => x.name && x.image).length, 3)
    if (atFive[c.id]) assert.deepEqual(talentLevels([{ ...c, cons: 5, talents: [9, 9, 9] }], 0), atFive[c.id])
  }
  const keys = (...ids) => coverage(members(...ids)).reactions.map((x) => x.key)
  assert.deepEqual(keys('mitya', 'qiqi', 'jean'), ['stellar-conduct'])
  assert.deepEqual(keys('vesna', 'qiqi', 'valeriy'), ['stellar-swirl'])
  assert.deepEqual(keys('anastasya', 'jean', 'valeriy'), ['stellar-conduct', 'stellar-swirl'])
  assert.deepEqual(keys('valeriy', 'qiqi', 'jean'), [])
  assert.ok(coverage(members('lohen', 'sucrose')).labels.some((s) => s.includes('满足双魔导')))
})

async function sample(input, driver) {
  const { base, team } = prepare(input)
  const script = plans(team).find((p) => p.driver === driver && p.title === '集中爆发').script
  const raw = await simulate(base + script + '\n', true, undefined, true)
  assert.ok(!raw.replay.warning, raw.replay.warning)
  const s = parseSample(raw, team)
  s.energy = energyReport(raw.replay, team, s.actions)
  assert.deepEqual(s.energy.warnings, [])
  annotateHits(s.hits, raw.replay)
  assert.ok(s.hits.length && s.hits.every((h) => h.aura))
  assert.ok(s.actions.at(-1).frame > (input.duration - 5) * 60)
  return s
}

test('Mitya consumes beacons, Danica returns for guard, Valeriy charges, Silver Dawn waits for stellar damage', async () => {
  const input = make('米提亚星超导')
  const s = await sample(input, 'mitya')
  assert.ok(
    s.hits.some((h) => h.index === 0 && h.ability.includes('Special Charge') && h.reaction === 'stellar-conduct'),
  )
  assert.ok(s.hits.some((h) => h.index === 3 && h.ability === 'Special Charge'))
  assert.ok(s.actions.filter((a) => a.index === 2 && a.action === 'skill').length >= 2)
  const refunds = s.energy.events.filter((e) => e.key === 'silverdawn-energy')
  assert.ok(refunds.length && refunds.every((e, i) => !i || e.frame - refunds[i - 1].frame >= 18 * 60))
  const { base, team } = prepare({ ...input, empty: true })
  const solo = await simulate(base + 'active anastasya;\nanastasya skill;\nwait(300);\n', true, undefined, true)
  const energy = energyReport(solo.replay, team, parseSample(solo).actions)
  assert.ok(!energy.events.some((e) => e.key === 'silverdawn-energy'))
})

test('ice archon unseals actual slots before switching back, including after reordering', async () => {
  const input = make('冰神双冰双雷')
  input.team.push(input.team.shift())
  const { actions, hits } = await sample(input, 'anastasya')
  const start = actions.findIndex((a) => a.index === 3 && a.action === 'burst')
  assert.ok(start >= 0)
  const stop = actions.findIndex((a, i) => i > start && a.index !== 3)
  assert.ok(stop > start)
  assert.deepEqual(
    actions
      .slice(start, stop)
      .map((a) => a.action)
      .filter((a) => a.startsWith('unseal')),
    ['unseal1', 'unseal2', 'unseal3'],
  )
  assert.ok(hits.some((h) => h.ability.startsWith('Doom 3')))
})

test('Vesna and Vodyanitsa exercise both direct and shared Stellar Swirl', async () => {
  const input = make('薇斯纳星扩散')
  const s = await sample(input, 'vesna')
  assert.ok(s.hits.some((h) => h.index === 0 && h.ability.includes('Lv. 3') && h.reaction === 'stellar-swirl'))
  assert.ok(s.hits.some((h) => h.index === 1 && h.ability.includes('Horn of Spring')))
  assert.ok(s.hits.some((h) => h.shared && h.reaction === 'stellar-swirl' && h.contributors?.length >= 2))
})

test('empty start and C6 special actions remain executable and energy legal', async () => {
  for (const [name, id, ability] of [
    ['米提亚星超导', 'danica', 'Will to Purge'],
    ['冰神双冰双雷', 'anastasya', 'Skill (Hold)'],
    ['薇斯纳星扩散', 'vesna', 'Windborne Blade'],
    ['洛恩双魔导', 'lohen', 'Etched Into Bone'],
  ]) {
    const input = make(name, true)
    for (const c of input.team) c.cons = 6
    const s = await sample(input, id)
    assert.ok(
      s.hits.some((h) => input.team[h.index].id === id && h.ability.startsWith(ability)),
      id,
    )
  }
})

test('existing builds keep the same engine with extended equipment', async () => {
  const input = make('火神融化')
  const before = await initialPanel(input)
  input.team[0].sets = ['empyreansojourn', 'empyreansojourn']
  const after = await initialPanel(input)
  assert.equal(after.buildId, before.buildId)
  assert.ok(after.characters[0].sources.some((s) => s.label === '遥天奉翠华引 · 2件套'))
  assert.equal(before.characters[0].stats.base_atk, after.characters[0].stats.base_atk)
  input.team[0].sets = ['', '']
  input.team[0].weapon = 'torrentsofspring'
  assert.ok((await initialPanel(input)).characters[0].sources.some((s) => s.label === '春潮'))
})

test('extended optimizer preserves gear, same-seed panels, skill and equipment effects', async () => {
  const input = make('米提亚星超导')
  input.driver = 'mitya'
  const copy = structuredClone(input)
  const r = await search(input)
  assert.deepEqual(input, copy)
  assert.match(r.engine, /Genshin Axis/)
  assert.equal(r.sample.trace.players.length, 4)
  assert.deepEqual(r.failed, [])
  assert.ok(
    r.best.dps > 0 &&
      r.ranking.length >= 4 &&
      r.config.startsWith(prepare({ ...copy, iterations: r.optimization.retestIterations }).base),
  )
  for (const label of ['银昼', '春潮', '侦测炉心', '肇史之遗 · 4件套'])
    assert.ok(
      r.sample.effects.some((x) => x.label === label),
      label,
    )
})

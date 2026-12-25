import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { loadEquipment } from '../lib/node/equipment.ts'
import { matchingGear, maxRefine, orderedGear, weaponInfo } from '../shared/team/gear.ts'
import { build, recommendedSets } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import { combatSkills, bonusText, effectiveInput } from '../shared/team/talents.ts'
import { talentBonuses, talentLevels } from '../shared/team/talents.ts'

const { catalog: db } = loadEquipment()
const find = (id, cons = 0) => ({ ...db.characters.find((c) => c.id === id), cons, talents: [10, 10, 10] })

test('artifact suggestions match each playable character and the requested set size', () => {
  const ids = new Set(db.sets.map((s) => s.id))
  for (const char of db.characters) {
    const [a, b] = build(char, db).sets
    const four = recommendedSets(char, 4)
    const two = recommendedSets(char, 2)
    for (const choices of [four, two]) {
      assert.ok(choices.length >= 2 && choices.every((id) => ids.has(id)), char.id)
      assert.equal(new Set(choices).size, choices.length, char.id)
    }
    if (a === b) assert.equal(four[0], a, char.id)
    else {
      assert.deepEqual(two, [a, b], char.id)
      assert.ok(!four.includes(a) && !four.includes(b), char.id)
    }
  }
  assert.deepEqual(recommendedSets(find('luminecryo'), 4), recommendedSets(find('aethercryo'), 4))
  assert.notDeepEqual(recommendedSets(find('luminecryo'), 4), recommendedSets(find('lumineanemo'), 4))
  assert.ok(recommendedSets(find('zhongli'), 2).includes('vourukashasglow'))
  assert.ok(recommendedSets(find('xingqiu'), 4).includes('empyreansojourn'))
})

test('recommendations lead the picker without changing the catalog or bypassing filters', () => {
  const before = db.sets.map((s) => s.id)
  const suggested = recommendedSets(find('anastasya'), 4)
  const list = orderedGear(db.sets, 'goldentroupe', '', suggested)
  assert.equal(list[0].id, 'epochaladvent')
  assert.deepEqual(
    list.slice(0, suggested.length + 1).map((s) => s.id),
    [...suggested, 'goldentroupe'],
  )
  assert.equal(list.length, db.sets.length)
  assert.equal(matchingGear(list, '攻击力', '5')[0].id, 'epochaladvent')
  assert.deepEqual(matchingGear(list, '肇史', '4'), [])
  assert.deepEqual(
    db.sets.map((s) => s.id),
    before,
  )
  const pair = recommendedSets(find('nilou'), 2)
  const second = orderedGear(db.sets, '', pair[0], pair)
  assert.equal(second[0].id, 'vourukashasglow')
  assert.ok(!second.some((s) => s.id === pair[0]))
  assert.equal(orderedGear(db.weapons, 'dullblade')[0].id, 'dullblade')
})

test('Danica checks the other slots for an active four-piece furnace bonus', () => {
  const { team } = initial(db, '冰神双冰双雷')
  const suggest = () => recommendedSets(find('danica'), 4, team)
  assert.equal(suggest()[0], 'disenchantmentindeepshadow')
  assert.ok(!suggest().includes('heartofthefurnace'))
  team.find((c) => c.id === 'odette').sets[1] = ''
  team.find((c) => c.id === 'danica').sets = ['heartofthefurnace', 'heartofthefurnace']
  assert.equal(suggest()[0], 'heartofthefurnace')
})

test('the selector can match local stat, description, shorthand, rarity and English id', () => {
  const swords = db.weapons.filter((x) => x.weaponType === 'sword')
  const search = (q, stars = '') => matchingGear(swords, q, stars).map((w) => w.name)
  assert.deepEqual(search('  Favonius  sword  ', '4'), ['西风剑'])
  assert.ok(search('充能 西风', '4').includes('西风剑'))
  assert.ok(search('顺风而行').includes('西风剑'))
  assert.deepEqual(search('西风剑', '5'), [])
  assert.ok(search('爆伤', '3').includes('黎明神剑'))
  assert.ok(!search('西风猎弓').length)
  assert.ok(search('', 'low').every((name) => swords.find((w) => w.name === name).rarity < 3))
  assert.deepEqual(
    matchingGear(db.sets, '草套', '5').map((s) => s.id),
    ['deepwoodmemories'],
  )
  assert.ok(matchingGear(db.sets, '充能', '5').some((s) => s.id === 'emblemofseveredfate'))
  assert.equal(matchingGear(db.sets, '', '').length, 57)
  assert.deepEqual(
    matchingGear(db.sets, '肇史', '5').map((s) => s.id),
    ['epochaladvent'],
  )
})

test('weapon previews use attainable levels and valid refinement bounds', () => {
  const get = (name) => db.weapons.find((w) => w.name === name)
  assert.deepEqual(weaponInfo(get('西风剑')), { level: 90, atk: 454, stat: '元素充能效率', value: '61.3%' })
  assert.equal(maxRefine(get('西风剑')), 5)
  assert.equal(maxRefine(get('笼钓瓶一心')), 1)
  assert.equal(maxRefine(get('无锋剑')), 1)
  assert.equal(weaponInfo(get('无锋剑')).level, 70)
  assert.equal(weaponInfo(get('无锋剑')).stat, '')
  assert.equal(weaponInfo(get('苍古自由之誓')).value, 198)
})

test('effective talent correction is explicit, includes party passives and never changes an input', () => {
  const team = [find('xilonen', 3)]
  const bonus = talentBonuses(team, 0)[1]
  assert.deepEqual(effectiveInput(10, bonus), { level: 13, extra: 3, corrected: null })
  assert.deepEqual(effectiveInput(12, bonus), { level: null, extra: 3, corrected: 9 })
  assert.equal(effectiveInput(14, bonus).corrected, null)
  assert.equal(effectiveInput(11, []).corrected, null)
  assert.equal(effectiveInput(NaN, bonus).level, null)
  assert.equal(effectiveInput(0, bonus).level, null)
  assert.equal(bonusText(bonus, team), '3 命 +3')
  const freeze = [find('skirk'), find('xingqiu', 5), find('tartaglia'), find('furina')]
  const skill = talentBonuses(freeze, 1)[1]
  assert.equal(bonusText(skill, freeze), '5 命 +3 · 丝柯克 +1')
  assert.equal(effectiveInput(14, skill).corrected, 10)
  assert.equal(effectiveInput(10, skill).level, talentLevels(freeze, 1)[1])
  assert.deepEqual(freeze[1].talents, [10, 10, 10])
  for (const c of db.characters)
    assert.deepEqual(
      combatSkills(c).map((s) => s.kind),
      ['normal', 'skill', 'burst'],
    )
})

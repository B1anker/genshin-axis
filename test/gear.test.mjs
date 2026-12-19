import {test} from 'node:test'
import assert from 'node:assert/strict'
import {loadEquipment} from '../lib/equipment.mjs'
import {matchingGear,maxRefine,weaponInfo} from '../public/gear.mjs'
import {combatSkills,bonusText,effectiveInput} from '../public/talent-editor.mjs'
import {talentBonuses,talentLevels} from '../public/talents.mjs'

const {catalog:db}=loadEquipment()
const find=(id,cons=0)=>({...db.characters.find(c=>c.id===id),cons,talents:[10,10,10]})

test('the selector can match local stat, description, shorthand, rarity and English id',()=>{
  const swords=db.weapons.filter(x=>x.weaponType==='sword')
  const search=(q,stars='')=>matchingGear(swords,q,stars).map(w=>w.name)
  assert.deepEqual(search('  Favonius  sword  ','4'),['西风剑'])
  assert.ok(search('充能 西风','4').includes('西风剑'))
  assert.ok(search('顺风而行').includes('西风剑'))
  assert.deepEqual(search('西风剑','5'),[])
  assert.ok(search('爆伤','3').includes('黎明神剑'))
  assert.ok(!search('西风猎弓').length)
  assert.ok(search('','low').every(name=>swords.find(w=>w.name===name).rarity<3))
  assert.deepEqual(matchingGear(db.sets,'草套','5').map(s=>s.id),['deepwoodmemories'])
  assert.ok(matchingGear(db.sets,'充能','5').some(s=>s.id==='emblemofseveredfate'))
  assert.equal(matchingGear(db.sets,'','').length,57)
  assert.deepEqual(matchingGear(db.sets,'肇史','5').map(s=>s.id),['epochaladvent'])
})

test('weapon previews use attainable levels and valid refinement bounds',()=>{
  const get=name=>db.weapons.find(w=>w.name===name)
  assert.deepEqual(weaponInfo(get('西风剑')),{level:90,atk:454,stat:'元素充能效率',value:'61.3%'})
  assert.equal(maxRefine(get('西风剑')),5)
  assert.equal(maxRefine(get('笼钓瓶一心')),1)
  assert.equal(maxRefine(get('无锋剑')),1)
  assert.equal(weaponInfo(get('无锋剑')).level,70)
  assert.equal(weaponInfo(get('无锋剑')).stat,'')
  assert.equal(weaponInfo(get('苍古自由之誓')).value,198)
})

test('effective talent correction is explicit, includes party passives and never changes an input',()=>{
  const team=[find('xilonen',3)]
  const bonus=talentBonuses(team,0)[1]
  assert.deepEqual(effectiveInput(10,bonus),{level:13,extra:3,corrected:null})
  assert.deepEqual(effectiveInput(12,bonus),{level:null,extra:3,corrected:9})
  assert.equal(effectiveInput(14,bonus).corrected,null)
  assert.equal(effectiveInput(11,[]).corrected,null)
  assert.equal(effectiveInput(NaN,bonus).level,null)
  assert.equal(effectiveInput(0,bonus).level,null)
  assert.equal(bonusText(bonus,team),'3 命 +3')
  const freeze=[find('skirk'),find('xingqiu',5),find('tartaglia'),find('furina')]
  const skill=talentBonuses(freeze,1)[1]
  assert.equal(bonusText(skill,freeze),'5 命 +3 · 丝柯克 +1')
  assert.equal(effectiveInput(14,skill).corrected,10)
  assert.equal(effectiveInput(10,skill).level,talentLevels(freeze,1)[1])
  assert.deepEqual(freeze[1].talents,[10,10,10])
  for(const c of db.characters)assert.deepEqual(combatSkills(c).map(s=>s.kind),['normal','skill','burst'])
})

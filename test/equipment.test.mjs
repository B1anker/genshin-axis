import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import original from '../public/catalog.json' with {type:'json'}
import { loadEquipment } from '../lib/equipment.mjs'

const {catalog,images}=loadEquipment()

test('local metadata preserves the playable catalog and exposes only its referenced PNGs',()=>{
  const used=new Set()
  for(const kind of ['characters','weapons','sets']){
    assert.equal(catalog[kind].length,original[kind].length)
    for(const [i,item] of catalog[kind].entries()){
      const base=original[kind][i]
      for(const key in base)assert.deepEqual(item[key],base[key])
      used.add(item.image)
      for(const x of [...item.skills??[],...item.constellations??[]])used.add(x.image)
      for(const piece of item.pieces??[])if(piece.image)used.add(piece.image)
    }
  }
  assert.deepEqual(new Set(images.keys()),used)
  for(const [path,file] of images){
    assert.match(path,/^\/icons\/(characters|skills|constellations|weapons|artifacts)\/[A-Za-z0-9_-]+\.png$/)
    assert.equal(file.href,new URL('../data'+path,import.meta.url).href)
    assert.equal(readFileSync(file).subarray(0,8).toString('hex'),'89504e470d0a1a0a',path)
  }
})

test('the local character sheet retains skill kinds and the original C3 description',()=>{
  for(const c of catalog.characters){
    for(const kind of ['normal','skill','burst'])assert.ok(c.skills.find(s=>s.kind===kind)?.name,c.id)
    assert.deepEqual(c.constellations.map(v=>v.level),[1,2,3,4,5,6])
  }
  const xilonen=catalog.characters.find(c=>c.id==='xilonen')
  const c3=xilonen.constellations[2]
  assert.equal(c3.name,'献予日炎的巡行式')
  assert.match(c3.description,/音火锻淬的技能等级提高3级/)
})

test('weapon metadata preserves ascensions, passive ranks and weapons without refinements',()=>{
  for(const w of catalog.weapons){
    const high=w.rarity>2
    const stats=w.statsByLevel[high?90:70]
    assert.ok(stats.atk>0 && w.weaponTypeName)
    assert.ok(w.statsByLevel['20+'].atk>w.statsByLevel[20].atk)
    if(high){
      assert.ok(stats.substat.name && Number.isFinite(stats.substat.displayValue))
      assert.ok(w.passive && [1,5].includes(w.effects.length))
      assert.ok(w.effects.every(s=>s&&!/[<>]/.test(s)))
    }else{
      assert.equal(stats.substat,null)
      assert.deepEqual(w.effects,[])
    }
  }
  const sword=catalog.weapons.find(w=>w.id==='favoniussword')
  assert.equal(sword.statsByLevel[90].substat.name,'元素充能效率')
  assert.match(sword.effects[0],/60%/)
  assert.match(sword.effects[4],/100%/)
})

test('artifact slots keep their own names without substituting the flower for missing images',()=>{
  for(const s of catalog.sets){
    assert.deepEqual(s.bonuses.map(b=>b.count),[2,4])
    assert.deepEqual(s.pieces.map(p=>p.slot),['flower','plume','sands','goblet','circlet'])
    assert.equal(s.pieces[0].image,s.image)
    assert.ok(s.pieces.slice(1).every(p=>p.name&&p.slotName&&p.image!==s.image))
  }
})

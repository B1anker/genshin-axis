import { test } from 'bun:test'
import assert from 'node:assert/strict'
import {verify} from '../scripts/setup.ts'
import {effectWindows} from '../lib/effects.ts'
import {simulate} from '../lib/engine.ts'
import {prepare} from '../lib/config.ts'
import {plans} from '../lib/planner.ts'
import {initial} from '../public/settings.ts'
import catalog from '../public/catalog.json' with {type:'json'}

const grass = '草行久超绽放'
function setup(name,count=1) {
  const input = initial(catalog,name)
  input.duration = 30
  input.enemy.count = count
  return prepare(input)
}
async function combat(name: string, count?: number) {
  verify()
  const {base,team} = setup(name,count)
  const p = plans(team).find(p=>p.driver===team[0].id && p.title.includes('集中爆发'))
  const sample = await simulate(base+p.script+'\n',true)
  return {sample,team,rows:effectWindows(sample,team,1800)}
}
const status = (key,frame,ended,msg='stat mod added',char_index=0,extra={}) =>
  ({event:'status',msg,frame,ended,char_index,logs:{key,...extra}})

test('recorded contributions supersede registered callbacks, follow stack values and omit constant resonance', () => {
  const {team} = setup(grass)
  const logs = [0,1,2,3].map(i=>status('nahida-a1',120,900,'stat mod added',i))
  logs.push(status('ironsting',100,600,'stat mod added',2))
  const statMods = [
    {key:'hydro-res-hpp',index:1,start:0,end:900,stats:{'hp%':0.25}},
    {key:'nahida-a1',index:0,start:120,end:400,stats:{em:226.1}},
    {key:'nahida-a1',index:1,start:400,end:510,stats:{em:226.1}},
    {key:'ironsting',index:2,start:100,end:160,stats:{'dmg%':0.12}},
    {key:'ironsting',index:2,start:160,end:600,stats:{'dmg%':0.24}}
  ]
  const rows=effectWindows({logs,statMods},team,900)
  assert.equal(rows.length,4)
  assert.deepEqual(rows.map(r=>[r.key,r.start,r.end,r.source,r.recipient,r.detail]),[
    ['ironsting',100,160,2,2,'伤害加成 +12%'],
    ['nahida-a1',120,400,0,0,'元素精通 +226.1'],
    ['ironsting',160,600,2,2,'伤害加成 +24%'],
    ['nahida-a1',400,510,0,1,'元素精通 +226.1']
  ])
  assert.deepEqual(effectWindows({logs,statMods:[]},team,900),[])
})

test('unmodified CLI uses actual expiry and front character for Nahida and Yelan, deduplicates unlabelled targets',async()=>{
  const {sample,rows} = await combat(grass,2)
  const dm = rows.filter(r=>r.key==='dm-4pc')
  assert.ok(dm.length)
  assert.ok(dm.every((r,i)=>r.target===null && r.source===0 && r.kind==='set' && /目标未区分.*草抗.*-30%/.test(r.detail) &&
    (!i || dm[i-1].end<r.start)))
  assert.ok(rows.some(r=>r.key==='nahida-q' && r.label==='摩耶之殿'))
  assert.ok(rows.some(r=>r.key==='ironsting' && r.source===2 && r.kind==='weapon'))
  assert.ok(rows.some(r=>r.key==='flower-4pc-buff' && r.source===2))
  assert.ok(!rows.some(r=>/icd|particle|-cd$|nahida-a4/.test(r.key)))
  for (const key of ['nahida-a1','yelan-a4']) {
    const spans = rows.filter(r=>r.key===key)
    assert.ok(spans.length)
    const applies = sample.logs.filter(r=>r.msg?.endsWith('mod added') && r.logs?.key===key)
    const swaps = sample.logs.filter(r=>r.event==='action' && r.logs.action==='swap')
    for (let f=0; f<1800; f++) {
      const active = swaps.findLast(r=>r.frame<=f)?.char_index ?? 0
      const accepted = applies.some(r=>r.char_index===active && r.frame<=f && f<r.ended)
      assert.deepEqual(spans.filter(r=>r.start<=f && f<r.end).map(r=>r.recipient),accepted?[active]:[])
    }
  }
})

test('unmodified CLI keeps Bennett residuals after swapping and each recipient of Noblesse and Raiden', async()=>{
  const {sample,rows} = await combat('雷神国家队')
  for(const key of ['nob-4pc','raiden-e']){
    const list = rows.filter(r=>r.key===key)
    assert.deepEqual(new Set(list.map(r=>r.recipient)),new Set([0,1,2,3]))
    assert.ok(list.every(r=>r.source===(key==='raiden-e'?0:2)))
  }
  const field = rows.find(r=>r.key==='bennett-field' && r.recipient===2)
  const first = sample.logs.find(r=>r.msg==='stat mod added' && r.logs.key==='bennett-field' && r.char_index===2)
  assert.equal(field.source,2)
  assert.equal(field.end,first.ended)
  assert.ok(sample.logs.some(r=>r.event==='action' && r.logs.action==='swap' && field.start<r.frame && r.frame<field.end))
  assert.ok(rows.some(r=>r.key==='engulfing-er' && r.kind==='weapon' && r.source===0))
  assert.ok(rows.every(r=>r.start>=0 && r.end<=1800 && r.end>r.start))
})

test('two Deepwood wearers can refresh distinct enemies without assigning unverified sources',()=>{
  const {team}=setup('菈乌玛月绽放',2)
  const pair = (target,index,frame,ended=frame) => [
    status('dm-4pc',frame,ended,frame===ended?'enemy mod refreshed':'enemy mod added',-1,{target,ele:'dendro',value:-0.3}),
    {event:'artifact',msg:'dm 4pc proc',char_index:index,frame,logs:{char:index}}
  ]
  const logs = [...pair(1,2,10,500),...pair(2,2,10,480),...pair(2,2,20),...pair(1,0,30),
    status('dm-4pc',40,40,'enemy mod refreshed',-1,{target:2})]
  const rows = effectWindows({logs},team,490)
  assert.deepEqual(rows.map(r=>[r.target,r.source,r.start,r.end]),[
    [1,2,10,30],[2,2,10,40],[1,0,30,490],[2,null,40,480]
  ])
})

test('Jade Shield combines only identical full groups per enemy',()=>{
  const {team}=setup('雷神绫人 · 常规',2)
  const logs = [1,2].flatMap(target=>['pyro','hydro','dendro','cryo','electro','geo','anemo','physical'].map(ele=>
    status('zhongli-'+ele,20,target===2 && ele==='cryo' ? 80:90,'enemy mod added',-1,{target,ele,value:-0.2})))
  const rows = effectWindows({logs},team,200)
  assert.equal(rows.filter(r=>r.target===1).length,1)
  assert.match(rows.find(r=>r.target===1).detail,/全元素与物理抗性 -20%/)
  assert.equal(rows.filter(r=>r.target===2).length,8)
})

test('CLI enemy events differentiate DEF, elemental resistance and physical resistance',()=>{
  const team=['nahida','lisa','xingqiu','klee'].map(id=>catalog.characters.find(c=>c.id===id))
  const logs=['nahida-c2','lisa-a4','xingqiu-c2','kleec2','superconduct-phys-shred'].map(key=>
    status(key,20,400,'enemy mod added',-1))
  const rows=effectWindows({logs,target_details:[{}]},team,600)
  assert.deepEqual(rows.map(r=>[r.source,r.target,r.detail]),[
    [0,1,'防御力 -30%'], [1,1,'防御力 -15%'], [2,1,'水抗性降低'], [3,1,'防御力 -23.3%'], [null,1,'物理抗性 -40%']
  ])
})

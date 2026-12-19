import test from 'node:test'
import assert from 'node:assert/strict'
import {damageFormula} from '../public/hit-formula.mjs'
import {formulaHtml} from '../public/formula-view.mjs'

import catalog from '../public/catalog.json' with {type:'json'}
import {initial} from '../public/settings.mjs'
import {prepare} from '../lib/config.mjs'
import {plans} from '../lib/planner.mjs'
import {parseSample} from '../lib/sample.mjs'
import {traceBinary} from '../scripts/trace.mjs'
import {traceVideo} from '../scripts/validate-video.mjs'

function meltExample(){
  const input=initial(catalog,'火神融化')
  const [m,x,,c]=input.team
  m.cons=2
  x.cons=4
  c.cons=2
  c.weapon='starcallerswatch'
  c.refine=5
  for(const member of [m,x,c])member.talents=[10,10,10]
  const duration=42
  const {team,base}=prepare({...input,duration})
  const plan=plans(team).find(p=>p.driver==='mavuika'&&p.title==='集中爆发')
  const trace=traceVideo({config:base+plan.script+'\n',seed:1,duration},traceBinary())
  const hit=parseSample(trace,team).hits.filter(h=>h.ability==='Sunfell Slice')[1]
  return {hit,names:team.map(c=>c.name)}
}
const {hit,names}=meltExample()

test('Mavuika melt displays running damage and links the two different additive sources',()=>{
  const f=damageFormula(hit,names)
  assert.equal(f.status,'match')
  assert.equal(f.value.toFixed(6),'1731215.649048')
  assert.equal(hit.reaction,'melt')
  assert.deepEqual(hit.sources.dmg.map(s=>s.value),[.15,.4,.56])
  assert.deepEqual(hit.sources.flat.map(s=>s.key),['mavuika-burst-fs-q','mavuika-c2-q','citlali-c1'])
  assert.deepEqual(f.stages.map(s=>s.label),['基础伤害','普通增伤','防御','抗性','暴击','融化'])
  assert.deepEqual(f.stages.map(s=>Math.round(s.after)),[73279,218077,106243,146084,513630,1731216])
  assert.equal(f.stages.at(-1).after,f.value)
  const html=formulaHtml(f)
  assert.match(html,/4,713.95597 攻击力 × 200 战意 × 2.88%/)
  assert.match(html,/1,363.8144 元素精通 × 200%/)
  assert.match(html,/精5 × 7% \+ 21%/)
  assert.match(html,/35,536.762352/)
  assert.match(html,/111%/)
  for(const ref of ['0-附加基础伤害','1-通用及技能增伤','1-火伤加成','5-精通加成']){
    assert.ok(html.includes('class="formula-token" data-ref="'+ref+'"'))
    assert.ok(html.includes('class="formula-step" data-ref="'+ref+'"'))
    assert.ok(html.includes('class="formula-inline" data-ref="'+ref+'"'))
  }
})

test('old traces retain their damage and show unresolved sources without guessing a character',()=>{
  const f=damageFormula({...hit,sources:null},names)
  assert.equal(f.value,damageFormula(hit,names).value)
  assert.match(formulaHtml(f),/未拆分的部分/)
  const unsafe=structuredClone(hit)
  unsafe.sources.dmg[0].label='<script>'
  assert.doesNotMatch(formulaHtml(damageFormula(unsafe,names)),/<script>/)
})

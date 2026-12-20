// Validation-only. No production executable loads clip data, changes rolls
// or reads these switches. All triggers and energy flow use engine code.
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {compile,traceOverlay} from '../trace.ts'
import {combatOverlay,revision} from '../kqm.ts'
import {parseSample} from '../../lib/sample.ts'
import {traceVideo} from '../validate-video.ts'

const root=fileURLToPath(new URL('../../.engine/kqm/kqmsim-'+revision,import.meta.url))
function slot(trace,id){
  const i=trace.logs.find(l=>l.frame===0&&l.msg==='stat calc done for '+id)?.char_index
  if(!Number.isSafeInteger(i)||i<0)throw Error('未找到 '+id)
  return i
}

function run(c:any,energy:any,conditions:string,isolated?:any){
  const dir=mkdtempSync(join(tmpdir(),'teyvat-crit-'))
  try{
    const overlay=combatOverlay(dir,{energy,precision:false})
    const path=join(root,'pkg/enemy/damage.go')
    const code=readFileSync(overlay[path]??path,'utf8')
    const roll='atk.Info.HitWeakPoint || e.Core.Rand.Float64() <= atk.Snapshot.Stats[attributes.CR]'
    const branch='if '+roll+' {'
    if(code.split(branch).length!==3)throw Error('请检查暴击判定位置')
    // Preserve the normal random draw even on the annotated hit.
    const patch=`rolledCrit := ${roll}
    if !atk.Info.HitWeakPoint && atk.Snapshot.Stats[attributes.CR] > 0 && atk.Snapshot.Stats[attributes.CR] < 1 {
      ${conditions}
    }
    if rolledCrit {`
    overlay[path]=join(dir,'counterfactual.go')
    writeFileSync(overlay[path],code.replaceAll(branch,()=>patch))
    if(isolated){
      // Only in the single-hit test, avoid shifting subsequent rolls for
      // the extra, guaranteed R5 proc. All eligibility checks still run.
      const {frame,index,ability,target}=isolated
      const weapon=join(root,'internal/weapons/common/favonius.go')
      const go=readFileSync(overlay[weapon]??weapon,'utf8')
      const check='if c.Rand.Float64() > prob {'
      if(go.split(check).length!==2)throw Error('请检查西风判定位置')
      overlay[weapon]=join(dir,'favonius.go')
      writeFileSync(overlay[weapon],go.replace(check,()=>`isolated := prob == 1 && c.F == ${frame} &&
        char.Index() == ${index} && atk.Info.Abil == ${JSON.stringify(ability)} && args[0].(info.Target).Key() == ${target}
        if !isolated && c.Rand.Float64() > prob {`))
    }
    const binary=join(dir,'observe'+(process.platform==='win32'?'.exe':''))
    compile(root,dir,traceOverlay(root,dir,overlay),'observe',binary)
    return traceVideo(c,binary)
  }finally{rmSync(dir,{recursive:true,force:true})}
}

const selector=({frame,index,ability,target=1})=>`e.Core.F == ${frame} && e.Key() == ${target} && atk.Info.ActorIndex == ${index} && atk.Info.Abil == ${JSON.stringify(ability)}`

export function critReplay(c,baseline,{id,ability,frame,crit,target=1},{energy=true}={}){
  const index=slot(baseline,id)
  if(![frame,target].every(x=>Number.isSafeInteger(x)&&x>=0)||typeof crit!=='boolean'||typeof ability!=='string')
    throw Error('命中条件不完整')
  function identify(trace) {
    const hits=parseSample(trace).hits.filter(h=>h.frame===frame&&h.target===target&&h.index===index&&h.ability===ability)
    if(hits.length!==1||hits[0].shared||hits[0].damage<=0)throw Error('不能唯一识别独立命中')
    return hits[0]
  }
  if(identify(baseline).crit!==!crit)throw Error('原始暴击结果不符合实验条件')
  const match={frame,index,ability,target}
  const replay=run(c,energy,`if ${selector(match)} { rolledCrit = ${crit} }`,crit?match:null)
  if(identify(replay).crit!==crit)throw Error('未复现目标命中')
  return replay
}

// Anchor the film separately for each set of travel assumptions. If a
// different rotation removes or shifts a hit, report the unmatched mark.
// Never slide to another hit after observing its crit or damage.
export function filmReplay(c,baseline,marks){
  const shots=trace=>parseSample(trace).hits.filter(h=>!h.shared&&h.target===1&&
    trace.active.findLast(s=>s.frame<=h.frame)?.data===h.index)
  const initial=shots(baseline)
  const anchors=marks.map(m=>{
    const index=slot(baseline,m.id)
    const h=initial.filter(h=>h.index===index&&h.ability===m.ability&&Math.abs(h.frame/60-m.t)<=.55)[(m.n??1)-1]
    return {...m,index,frame:h?.frame??null}
  })
  const keys=new Set()
  const rules=[]
  for(const m of anchors){
    if(m.frame==null)continue
    const key=selector(m)
    if(keys.has(key))throw Error('录像标注对应同一模拟命中')
    keys.add(key)
    rules.push(`if ${key} && e.Core.Player.Active() == ${m.index} { rolledCrit = ${m.crit} }`)
  }
  const trace=run(c,true,rules.join('\n'))
  const hits=shots(trace)
  for(const m of anchors){
    const same=hits.filter(h=>h.frame===m.frame&&h.index===m.index&&h.ability===m.ability)
    m.matched=same.length===1&&same[0].crit===m.crit
  }
  return {trace,anchors}
}

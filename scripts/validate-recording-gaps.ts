// One-factor experiments on a private observer. Never change the installed
// binaries or the cohort in recording.json. The dummy clock is never extended.
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {combatOverlay} from './kqm.ts'
import {getKqmSourceRoot} from './build-sources.ts'
import {compile,traceOverlay} from './trace.ts'
import {configs,batch,observations,runSample,align,withPreviousObserver} from './validate-recording.ts'
import {traceVideo} from './validate-video.ts'

export function buildProbe(folder:string,{dance,horn,field,normal,dual,cd,swap,contact,fifth,engineRoot}:Record<string,any>={}){
  const root=getKqmSourceRoot(engineRoot)
  const overlay=combatOverlay(folder,{engineRoot,precision:{dance:!dance,honorTiming:false,applicationTimer:false,handoff:false}})
  function change(path,from,to){
    // The input must already be a copy created by this overlay.
    const local=overlay[join(root,path)]
    if(!local?.startsWith(join(folder,'local_')))throw Error(path)
    const text=readFileSync(local,'utf8')
    if(text.split(from).length!==2)throw Error('探针无法定位 '+path)
    writeFileSync(local,text.replace(from,()=>to))
  }
  if(field)change('pkg/reactable/stellarconduct_gadget.go','sscFieldDur            = 6 * 60','sscFieldDur            = 7 * 60')
  if(normal)change('internal/characters/anastasya/attack.go','{12, 12 + 8, 12 + 8 + 10}','{12, 28, 34}')
  if(fifth)change('internal/characters/anastasya/attack.go','{32, 42, 51}','{32, 41, 51}')
  if(dual)change('pkg/reactable/stellarconduct.go',
    'a.Info.Durability -= r.reduce(attributes.Cryo, a.Info.Durability, 1)',
    'r.reduce(attributes.Cryo, a.Info.Durability, 1)')
  if(cd)change('internal/characters/danica/skill.go','anchorResponse = 15','anchorResponse = 0')
  // Exploratory only. Test whether the observed 1.56 s spacing can be
  // accounted for by direct normals responding on the 90f lower bound.
  if(contact)change('internal/characters/danica/skill.go','if c.StatusIsActive(skillICDKey) {',
    `if c.StatusIsActive(skillICDKey) && !(c.StatusDuration(skillICDKey)<=15 &&
         atk.Info.AttackTag==attacks.AttackTagNormal && atk.Info.Durability>0) {`)
  if(swap){
    const file='internal/characters/anastasya/attack.go'
    // The last N4 contact appears AFTER switching characters in the HUD.
    // Separate the launched arrow's stats from the on-contact effects.
    change(file,'var removed func(action.AnimationState)',`var removed func(action.AnimationState)
    if counter==3 && len(marks)==2 {queueAfter=marks[0]}`)
    change(file,'if next == action.ActionSkill || next == action.ActionBurst { return marks[cut-1] }',
      `if counter==3 && cut==2 && next == action.ActionSwap {return 19}
       if next == action.ActionSkill || next == action.ActionBurst { return marks[cut-1] }`)
    change(file,'ap,\n\t\t\tdelay,\n\t\t\tdelay,',
      `ap,
       func() int { if counter==3 && i==1 { return marks[0] }; return delay }(),
       delay,`)
  }
  if(horn){
    // Keep the previous horn independent from the new skill's heal timer.
    // No refreshing the old expiry. A queued hit may finish only before
    // the new hitmark AND before the previous horn's natural end.
    change('internal/characters/vodyanitsa/vodyanitsa.go','skillSrc int','skillSrc int\n    hornSrc int')
    const file='internal/characters/vodyanitsa/skill.go'
    change(file,'c.skillSrc = src',`c.skillSrc = src
    c.Core.Tasks.Add(func() { c.hornSrc = src }, skillHitmark)`)
    change(file,`func (c *char) skillAttackTask(src int) {
	if !c.StatusIsActive(skillKey) {
		return
	}

	if c.skillSrc != src {`,`func (c *char) skillAttackTask(src int) {
	if !c.StatusIsActive(skillKey) || c.Core.F >= src + skillDur + c.c2SkillDurBonus() {
		return
	}

	if c.hornSrc != src || c.skillSrc != src && c.Core.F >= c.skillSrc + skillHitmark {`)
  }
  const dest=join(folder,process.platform==='win32'?'probe.exe':'probe')
  compile(root,folder,traceOverlay(root,folder,overlay),'observe',dest)
  return dest
}

const video=observations()
const honor=readFileSync(new URL('../examples/validation/recording/honor.tsv',import.meta.url),'utf8')
  .trim().split('\n').slice(1).map(line=>line.split('\t').map(Number))
function applications(rows,logs){
  return honor.map(([ordinal,t,units])=>{
    const hit=rows.find(r=>r.ordinal===ordinal)
    if(hit?.id!=='anastasya'||hit.t!==t||hit.element!=='冰')throw Error('普攻标注错位 '+ordinal)
    const frame=hit.frame
    const damage=logs.find(l=>l.frame===frame&&l.char_index===2&&l.event==='damage'&&/^Normal [134]$/.test(l.msg))
    const applied=damage?Number(logs.some(l=>l.frame===frame&&l.char_index===2&&l.msg==='application'&&l.logs.abil===damage.msg)):null
    return {ordinal,t,units,frame,applied}
  })
}
function inspect(binary:string,script:string):Record<string,any>{
  const {hits,events}=runSample(1,binary,script)
  const rows=align(video,hits)
  const key=[23.64,23.73,26.25,29.16,29.61,47.43,53.64,54.24,56.85,73.29]
  const trace=traceVideo({config:script,duration:73.29,seed:1},binary)
  return {
    honor:applications(rows,trace.logs),
    matched:rows.filter(r=>r.status==='matched').length,
    missing:rows.filter(r=>r.status==='missing').map(r=>r.t),
    extra:rows.filter(r=>r.status==='extra').map(r=>[r.frame,r.skill,r.raw]),
    nearby:rows.filter(r=>key.includes(r.t)).map(({ordinal,t,observed,frame,skill,raw,normal,critical,layers})=>
      ({ordinal,t,observed,frame,skill,raw,normal,critical,layers})),
    late:trace.logs.filter(l=>l.event==='damage'&&l.frame>73.29*60&&l.char_index===1).map(l=>[l.frame,l.msg]),
    pulses:events.pulses.filter(([f])=>f>=2900),
    switchIn:events.actions.find(([f,index,code])=>f>1390&&index===0&&code==='swap')?.[0],
    shatter:events.shatter,
    aura:events.aura.filter(a=>a.frame>=1300&&a.frame<=1760||a.frame>=2800&&a.frame<=3260),
    anchor:hits.filter(h=>h.ability==='Skill (Coordinated)').map(h=>h.frame)
  }
}

export function probe(){
  return withPreviousObserver(runProbes)
}
function runProbes(standard){
  const results:Record<string,any>={}
  const launch={normal:true,dual:true,dance:true,horn:true,field:true,swap:true,contact:true}
  const variants={
    strict:[standard,configs.team],
    clock:[standard,configs.calibrated],
    revised:[standard,configs.revised],
    laterSkill:[standard,configs.team.replace('wait(2504 ','wait(2508 ')],
    fasterDance:[{dance:true},configs.calibrated],
    finishHorn:[{horn:true},configs.team],
    longerField:[{field:true},configs.revised],
    earlierAnchor:[{cd:true},configs.team],
    fourthNormal:[{normal:true},configs.team],
    bothAuras:[{normal:true,dual:true},configs.team],
    combined:[{normal:true,dual:true,dance:true,horn:true,field:true},configs.revised],
    timingHypothesis:[launch,configs.revised],
    // Sensitivity only. These inputs are within the recording's resolution.
    oneFrame:[{...launch,fifth:true},configs.revised.replace('wait(2989 ','wait(2990 ').replace('wait(3104 ','wait(3103 ')]
  } as Record<string,[any,string]>
  const folder=mkdtempSync(join(tmpdir(),'teyvat-contact-check-'))
  try{
    for(const [name,[mode,script]] of Object.entries(variants)){
      const bin=mode===standard?standard:buildProbe(folder,mode)
      const result=inspect(bin,script)
      console.log(name,result.matched,result.missing,result.extra.map(x=>x[0]))
      if(name==='timingHypothesis'||name==='oneFrame'){
        const {mean,p10,p90,critical,completeCount,samples,rows}=batch(160,bin,script)
        result.trial={mean,p10,p90,critical,completeCount,samples}
        result.hits=rows.map(({ordinal,frame,skill,raw,normal,critical,avg,avgCount,c6Mean,c6Count})=>
          ({ordinal,frame,skill,raw,normal,critical,avg,avgCount,c6Mean,c6Count}))
      }
      results[name]=result
    }
    return results
  }finally{rmSync(folder,{recursive:true,force:true})}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  writeFileSync(new URL('../examples/validation/recording/checks.json',import.meta.url),JSON.stringify(probe(),null,2)+'\n')
}

import {execFileSync} from 'node:child_process'
import {readdirSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {
  GCSIM_VERSION as version,
  TRACE_GO_FILES,
  canonicalizePath,
  ensureGcsimSource,
  expectedStandardPatchesHash,
  expectedStandardStampKey,
  getEngineCacheRoot,
  getTraceCacheDir,
  readGoVersion,
  resolveGoBuildEnv,
  sha256File,
} from './build-sources.ts'
import {patchFieldClock,patchExpiry} from './roster/field-clock.ts'
import {fixPolestar} from './roster/calibration.ts'
import {patchApplicationTimer} from './roster/application.ts'
import {patchEnergy} from './roster/energy.ts'
import {observeReactionTerms} from './trace/reaction-terms.ts'
import {observeHitSources} from './trace/hit-sources.ts'

const source=fileURLToPath(new URL('trace',import.meta.url))
const suffix=process.platform==='win32'?'.exe':''
const adapter=join(source,'../roster/run.go')
export const traceGoFiles=TRACE_GO_FILES
const goFiles=traceGoFiles

export function standardBinaries(engineRootOverride?:string){
  try{
    const cache=getTraceCacheDir(engineRootOverride)
    const runner=join(cache,'run'+suffix),observer=join(cache,'observe'+suffix)
    const built=JSON.parse(readFileSync(join(cache,'build.json'),'utf8'))
    if(built.key===expectedStandardStampKey()&&built.runner===sha256File(runner)&&built.observer===sha256File(observer))
      return {runner,observer}
  }catch{}
  return null
}
export function traceBinary(engineRootOverride?:string){
  return standardBinaries(engineRootOverride)?.observer??null
}
function build(engineRootOverride?:string){
  if(traceBinary(engineRootOverride))return
  const engineRoot=getEngineCacheRoot(engineRootOverride)
  const cache=getTraceCacheDir(engineRoot)
  const runner=join(cache,'run'+suffix),observer=join(cache,'observe'+suffix)
  const stamp=join(cache,'build.json')
  mkdirSync(cache,{recursive:true})
  const {sourceDir}=ensureGcsimSource(engineRoot,{preferTraceDir:true})
  const replace={[join(sourceDir,'cmd/run/main.go')]:adapter}
  const overlay=overlayWriter(sourceDir,cache,replace,'local_')
  patchEnergy(overlay)
  patchApplicationTimer(overlay,sourceDir)
  fixPolestar(overlay)
  patchExpiry(overlay)
  patchFieldClock(overlay)
  compile(sourceDir,cache,replace,'run',runner,engineRoot)
  compile(sourceDir,cache,traceOverlay(sourceDir,cache,replace),'observe',observer,engineRoot)
  writeFileSync(stamp,JSON.stringify({
    key:expectedStandardStampKey(),
    sourceVersion:version,
    patchesHash:expectedStandardPatchesHash(),
    goVersion:readGoVersion(),
    platform:process.platform,
    arch:process.arch,
    runner:sha256File(runner),
    observer:sha256File(observer)
  }))
}
function overlayWriter(root,cache,replace,prefix=''){
  return (path,changes)=>{
    const input=join(root,path),output=join(cache,prefix+path.replaceAll('/','_'))
    let s=readFileSync(replace[input]??input,'utf8')
    for(const [a,b] of changes){
      if(s.split(a).length!==2)throw Error('无法定位 gcsim 源码 '+path+' '+a.slice(0,80))
      s=s.replace(a,b)
    }
    writeFileSync(output,s)
    replace[input]=output
  }
}
function observeReactions(overlay,fork,engineRoot,replace){
  // Both pinned engines add stellar/lunar base damage in the character's
  // own callback. Mirror the actual increment, including any prior overlays.
  const increment='atk.Info.BaseDmgBonus += bonus'
  const stats={'c.TotalAtk()':'atk','c.MaxHP()':'hp','c.TotalDef(false)':'def','c.Stat(attributes.EM)':'em',em:'em'}
  for(const file of readdirSync(join(engineRoot,'internal/characters'),{recursive:true,encoding:'utf8'})){
    if(!file.endsWith('.go') || file.endsWith('_test.go'))continue
    const path='internal/characters/'+file.replaceAll('\\','/'),input=join(engineRoot,path)
    const src=readFileSync(replace[input]??input,'utf8')
    if(!src.includes(increment))continue
    // Read the coefficients from the pinned source, not a second table.
    // The observer returns the exact operand to the original min expression.
    let inputs=0
    const observed=src.replace(/bonus := min\(([^*/\n]+)(?:\/([\d.]+))?\*([\d.e+-]+), ([\d.]+)\)/g,
      (formula,stat,per='1',rate,cap)=>{
        if(!stats[stat])throw Error('未知基础加成属性 '+path+' '+stat)
        inputs++
        return formula.replace(stat,`atk.Info.TraceBaseStat(c.Index(), "${stats[stat]}", ${stat}, ${per}, ${rate}, ${cap})`)
      })
    if(inputs!==src.split(increment).length-1)throw Error('无法定位基础加成公式 '+path)
    overlay(path,[[src,()=>observed.replaceAll(increment,increment+'\n\t\tatk.Info.TraceBaseMods[c.Index()] += bonus')]])
  }
  // The only tag-wide amount callbacks in the pinned engines with debug
  // output. Keep normal hits untouched and panel reads out of the log.
  for(const [path,log] of [
    ['pkg/simulation/setup.go','core.Log.NewEvent("Adding ascendant gleam react bonus", glog.LogPreDamageMod, char.Index()).Write("amt", buff)'],
    ['internal/characters/columbina/burst.go','c.Core.Log.NewEventBuildMsg(glog.LogCharacterEvent, char.Index(), "Adding columbina burst react bonus")'],
    ['internal/characters/ifa/asc.go','c.Core.Log.NewEvent("ifa a1 stacks", glog.LogCharacterEvent, char.Index()).\n\t\t\t\t\tWrite("stacks", ns)']
  ])overlay(path,[[log,'if !ai.TracePreview { '+log+' }']])

  // Capture nonzero sources on the real call. Re-evaluating modifiers can
  // consume limited-use effects or read a different state later in the frame.
  const method='func (c *CharWrapper) ReactBonus(atk info.AttackInfo) float64 {'
  overlay('pkg/core/player/character/mods.go',[
    [method,method+`
    return c.TraceReactBonus(atk, nil)
}
func (c *CharWrapper) TraceReactBonus(atk info.AttackInfo, sources map[string]float64) float64 {`],
    ['val := m.Amount(atk)',`val := m.Amount(atk)
      if sources != nil && val != 0 { sources[m.ModKey] += val }`]
  ])
  const calcLog='e.Core.Log.NewEvent(\n\t\t\tatk.Info.Abil,\n\t\t\tglog.LogCalc,\n\t\t\tatk.Info.ActorIndex,\n\t\t)'
  const directLog='st := attributes.EleToDmgP(atk.Info.Element)\n\t\t'+calcLog+'.'
  overlay('pkg/enemy/damage.go',[
    ['var reactBonus float64','var sources map[string]float64\n\tvar reactBonus float64'],
    ['reactBonus = e.Core.Player.ByIndex(atk.Info.ActorIndex).ReactBonus(atk.Info)',`sources = make(map[string]float64)
    reactBonus = e.Core.Player.ByIndex(atk.Info.ActorIndex).TraceReactBonus(atk.Info, sources)`],
    ['if e.Core.Flags.LogDebug {\n\t\t'+calcLog,`if e.Core.Flags.LogDebug {
    calc := ${calcLog}
    if sources != nil { calc.Write("reaction_mods", sources) }
    calc`],
    ['reactBonus := e.Core.Player.ByIndex(atk.Info.ActorIndex).ReactBonus(atk.Info)',`sources := make(map[string]float64)
    reactBonus := e.Core.Player.ByIndex(atk.Info.ActorIndex).TraceReactBonus(atk.Info, sources)`],
    ['mult := 1.0','var traceStacks *int\n\tmult := 1.0'],
    ['mult = reactable.StellarconductMult[stacks]','traceStacks = &stacks\n\t\tmult = reactable.StellarconductMult[stacks]'],
    [directLog,directLog+`Write("reaction_coefficient", mult).
      Write("polestar_stacks", traceStacks).
      Write("reaction_mods", sources).
      Write("base_damage_mods", atk.Info.TraceBaseMods).
      Write("base_damage_inputs", atk.Info.TraceBaseInputs).`]
  ])

  // The shared hit itself has no single owner's bonuses. Contributors get
  // sorted by damage, so retrieve the original sources by party index.
  const linnea='internal/characters/linnea/cons.go'
  const shared=fork?['pkg/reactable/lunarcharged.go','pkg/reactable/lunarcrystallize.go','pkg/reactable/stellarswirl.go',linnea]:['pkg/core/attack.go']
  overlay('pkg/core/combat/reaction.go',[
    ['func CalcSpecialReactionDmg(lvl int','func CalcSpecialReactionDmg(trace *info.TraceContribution, lvl int'],
    ['return (reactionMultiplier*(1+((6*em)/(2000+em))+reactBonus)*CalcReactionBaseDmg(lvl)',`trace.Level = lvl
    trace.Base = CalcReactionBaseDmg(lvl)
    trace.Coefficient = reactionMultiplier
    trace.EMBonus = (6*em)/(2000+em)
    trace.ReactBonus = reactBonus
    trace.BaseBonus = atk.BaseDmgBonus
    trace.Elevation = atk.Elevation
    trace.Flat = atk.FlatDmg
    trace.BaseMods = atk.TraceBaseMods
    trace.BaseInputs = atk.TraceBaseInputs
    return (reactionMultiplier*(1+trace.EMBonus+reactBonus)*trace.Base`]
  ])
  for(const path of shared){
    // This multiplier applies after the flat addition and elevation. The
    // contributor ranking weight remains a separate, later multiplication.
    const outer=!fork?'ai.Mult':path.endsWith('stellarswirl.go')?'mult':'1.0'
    // KQM handles Linnea's additional lunar crystallize in a separate
    // callback with fewer log fields than a normal shared attack.
    const flat=path.endsWith('lunarcharged.go') || path===linnea?'Write("flat_dmg", terms[contr.charInd].Flat).':''
    if(path===linnea)overlay(path,[
      ['contributions := []','var traceMembers [info.MaxChars]bool\n\tcontributions := []'],
      ['ai.ActorIndex = charInd','traceMembers[charInd] = true\n\t\tai.ActorIndex = charInd'],
      ['Write("mult", lcrContributorMult[i]).',`Write("mult", lcrContributorMult[i]).
        Write("contrib_map", traceMembers).
        Write("react_bonus", terms[contr.charInd].ReactBonus).
        Write("base_damage_bonus", terms[contr.charInd].BaseBonus).
        Write("elevation", terms[contr.charInd].Elevation).`]
    ])
    overlay(path,[
      ['contributions := []','var terms [info.MaxChars]info.TraceContribution\n\tcontributions := []'],
      ['em := ae.Snapshot.Stats[attributes.EM]',`terms[charInd].Sources = make(map[string]float64)
      em := ae.Snapshot.Stats[attributes.EM]`],
      ['char.ReactBonus(ae.Info)','char.TraceReactBonus(ae.Info, terms[charInd].Sources)'],
      ['combat.CalcSpecialReactionDmg(char.Base.Level','combat.CalcSpecialReactionDmg(&terms[charInd], char.Base.Level'],
      ['Write("crit", &contr.isCrit).',`Write("crit", &contr.isCrit).
        Write("reaction_mods", terms[contr.charInd].Sources).
        Write("base_damage_mods", terms[contr.charInd].BaseMods).
        Write("base_damage_inputs", terms[contr.charInd].BaseInputs).
        Write("char_lvl", terms[contr.charInd].Level).
        Write("reaction_base", terms[contr.charInd].Base).
        Write("reaction_coefficient", terms[contr.charInd].Coefficient).
        Write("em_bonus", terms[contr.charInd].EMBonus).
        Write("special_multiplier", ${outer}).${flat}`]
    ])
  }
}
export function traceOverlay(engineRootDir,cacheDir,base={}) {
  const fork=!resolve(engineRootDir).endsWith('gcsim-'+version.slice(1))
  const replace={...base,...Object.fromEntries(Object.entries(goFiles).map(([dst,src])=>[join(engineRootDir,dst),join(source,src)]))}
  const overlay=overlayWriter(engineRootDir,cacheDir,replace)
  overlay('pkg/simulation/run.go',[
    ['s.C.F++','if ObserveFrame != nil { ObserveFrame(s.C) }\n\ts.C.F++'],
    ['err := s.C.Player.Exec(q.Action, q.Char, q.Param)',
     'if q.Action == action.ActionBurst { s.C.Player.ByIndex(s.C.Player.Active()).TraceBurst(true) }\n\terr := s.C.Player.Exec(q.Action, q.Char, q.Param)']
  ])
  overlay('pkg/conditional/character.go',[
    ['ok, _ := char.ActionReady(act, nil)','if act == action.ActionBurst { char.TraceBurst(false) }\n\t\tok, _ := char.ActionReady(act, nil)']
  ])
  // Preserve the generation frame across travel, including Electro resonance.
  overlay('pkg/core/player/character/character.go',[
    ['type Particle struct {','type Particle struct {\n\tTraceProduced *int']
  ])
  overlay('pkg/core/energy.go',[
    ['p := character.Particle{',`produced := c.F
    c.Log.NewEvent("particle queued", glog.LogEnergyEvent, -1).Write("source", src).Write("count", num).Write("ele", ele).Write("delay", delay)
    p := character.Particle{TraceProduced: &produced,`]
  ])
  overlay('pkg/enemy/attack.go',[
    [fork?'dmg, crit = e.attack(atk, evt, grpMult)':'dmg, crit := e.attack(atk, evt, grpMult)',`atk.TraceReactions = nil
    if atk.Info.TraceSpinStart > 0 { evt.Write("combo",atk.Info.TraceSpinStart) }
    evt.Write("aura_before",e.loggedAuras()).Write("attempted_dur",atk.Info.Durability)
    dmg, crit ${fork?'=':':='} e.attack(atk, evt, grpMult)
    evt.Write("reacted", atk.Reacted).Write("triggers",atk.TraceReactions)
    // React() consumes auras immediately. A non-reacting application is
    // queued until applyDamage. Capture each at its own resolution point.
    traceQueued := !atk.Reacted && atk.Info.Durability > 0 && atk.Info.Element != attributes.Physical
    if !traceQueued { evt.Write("aura_after",e.loggedAuras()) }`],
    ['actualDmg := e.applyDamage(atk, dmg)',`if traceQueued { evt.Write("aura_apply_before",e.loggedAuras()) }
    actualDmg := e.applyDamage(atk, dmg)
    if traceQueued { evt.Write("aura_after",e.loggedAuras()) }`],
    ['\n\t\tcheckBurningICD()','\n\t\tcheckBurningICD()\n\t\tevt.Write("applied_dur", atk.Info.Durability)'],
    ['e.Core.Log.NewEvent("particle hp threshold triggered"',`produced := e.Core.F
    e.Core.Log.NewEvent("particle queued", glog.LogEnergyEvent, -1).Write("source", "hp_drop").Write("count", count).Write("ele", element).Write("delay", 100)
    e.Core.Log.NewEvent("particle hp threshold triggered"`],
    ['Source: "hp_drop",','TraceProduced: &produced, Source: "hp_drop",']
  ])
  overlay('pkg/core/info/combat.go',[
    ['type AttackInfo struct {','type AttackInfo struct {\n\tTraceSpinStart int `json:"-"`\n\tTracePreview bool `json:"-"`\n\tTraceBaseMods [MaxChars]float64 `json:"-"`\n\tTraceBaseInputs [MaxChars]*TraceBaseInput `json:"-"`'],
    ['type AttackEvent struct {','type AttackEvent struct {\n\tTraceReactions []string `json:"-"`']
  ])
  observeReactions(overlay,fork,engineRootDir,replace)
  observeReactionTerms(overlay,fork,engineRootDir,replace)
  observeHitSources(overlay,fork,engineRootDir,replace)
  overlay('internal/characters/mavuika/charge.go',['Cyclic','Final'].map(kind=>{
    const name='"Flamestrider Charged Attack ('+kind+')",'
    return [name,name+'\n\t\tTraceSpinStart: c.caState.StartFrame,']
  }))
  overlay('pkg/stats/reaction/reaction.go',[
    ['func init() {','var TraceReactions = eventToReaction\n\nfunc init() {']
  ])
  overlay('pkg/core/player/character/energy.go',[
    ['var amt, er, r float64','produced := *c.f\n\tif p.TraceProduced != nil { produced = *p.TraceProduced }\n\tvar amt, er, r float64'],
    ['Write("source", p.Source).','Write("source", p.Source).Write("produced", produced).']
  ])
  overlay('internal/characters/mavuika/burst.go',[
    ['gainFightingSpirit(val float64) {','gainFightingSpirit(val float64, src string, actor int) {\n\tbefore := c.fightingSpirit'],
    ['c.gainFightingSpirit(amount)','c.gainFightingSpirit(amount, "nightsoul", args[0].(int))'],
    ['c.gainFightingSpirit(1.5)','c.gainFightingSpirit(1.5, "normal", ae.Info.ActorIndex)'],
    ['c.c1OnFightingSpirit()',`c.Core.Log.NewEvent("fighting spirit gained", glog.LogCharacterEvent, c.Index()).
      Write("source", src).Write("actor", actor).Write("pre", before).Write("post", c.fightingSpirit).Write("added", val*c.c1FightingSpiritEff())
    c.c1OnFightingSpirit()`]
  ])
  // LogAdd retains the first event as the lifetime record. Return the
  // separate refresh log for target annotation without changing the lifetime.
  if (fork) {
    overlay('pkg/enemy/attack.go',[['func (e *Enemy) applyDamage',`func (e *Enemy) loggedAuras() []string { return e.ActiveAuraString() }
func (e *Enemy) applyDamage`]])
    overlay('pkg/modifier/modifier.go',[
      ['overwrote bool, oldEvt glog.Event) {','overwrote bool, oldEvt glog.Event) glog.Event {'],
      ['var evt glog.Event\n\tif overwrote {\n\t\tlogger.NewEventBuildMsg(', 'var evt, refreshed glog.Event\n\tif overwrote {\n\t\trefreshed = logger.NewEventBuildMsg('],
      ['mod.SetEvent(evt)\n}', 'mod.SetEvent(evt)\n\tif refreshed != nil { return refreshed }\n\treturn evt\n}']
    ])
    const path='pkg/enemy/mods.go'
    const go=readFileSync(join(engineRootDir,path),'utf8')
    overlay(path,[[go,go.replace(/modifier\.LogAdd\(.*\)/g,m=>'e.TraceTarget(&mod, '+m+')')]])
  } else {
  overlay('pkg/modifier/modifier.go',[
    ['overwrote bool, oldEvt glog.Event) {','overwrote bool, oldEvt glog.Event) glog.Event {'],
    ['mod.SetEvent(evt)\n\t\treturn\n','mod.SetEvent(evt)\n\t\treturn nil\n'],
    ['if overwrote {\n\t\tlogger.NewEventBuildMsg(', 'var refreshed glog.Event\n\tif overwrote {\n\t\trefreshed = logger.NewEventBuildMsg('],
    ['mod.SetEvent(evt)\n}', 'mod.SetEvent(evt)\n\tif refreshed != nil { return refreshed }\n\treturn evt\n}']
  ])
  overlay('pkg/enemy/mods.go',['old','m'].map(v=>{
    const a='modifier.LogAdd(prefix, -1, '+v+', e.Core.Log, overwrote, oldEvt)'
    return [a,'e.TraceTarget('+v+', '+a+')']
  }))
  }
  return replace
}
export function compile(srcRoot,dir,replace,command,dest,engineRoot=getEngineCacheRoot()) {
  const canonicalSrcRoot=canonicalizePath(srcRoot)
  const overlayPath=join(dir,command+'-overlay.json')
  writeFileSync(overlayPath,JSON.stringify({Replace:replace}))
  const preferred=canonicalSrcRoot.includes('kqmsim-')?'kqm':'trace'
  execFileSync('go',['build','-mod=readonly','-trimpath','-overlay',overlayPath,'-o',dest+'.tmp','./cmd/'+command],{
    cwd:canonicalSrcRoot,stdio:'inherit',env:resolveGoBuildEnv(engineRoot,preferred)})
  renameSync(dest+'.tmp',dest)
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  build()
  console.log('标准模拟器和逐帧记录器已就绪 · gcsim '+version)
}

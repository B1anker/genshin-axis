import {existsSync,readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {compile,traceOverlay} from './trace.ts'
import {
  GCSIM_VERSION as version,
  KQM_REVISION,
  ensureGcsimSource,
  ensureKqmSource,
  expectedKqmPatchesHash,
  expectedKqmStampKey,
  getEngineCacheRoot,
  getKqmCacheDir,
  getKqmSourceRoot,
  readGoVersion,
  sha256File,
} from './build-sources.ts'
import {patchMitya} from './roster/mitya.ts'
import {patchVesna,patchVodyanitsa} from './roster/vesna.ts'
import {patchDanica} from './roster/danica.ts'
import {patchDanicaFrames} from './roster/danica-frames.ts'
import {patchSpring} from './roster/spring.ts'
import {patchSeal} from './roster/seal.ts'
import {patchPrecision} from './roster/precision.ts'
import {calibrate} from './roster/calibration.ts'
import {patchApplicationTimer} from './roster/application.ts'
import {patchEnergy} from './roster/energy.ts'
import {patchFreeze} from './roster/freeze-fix.ts'
import {patchHonor} from './roster/honor-fix.ts'
import {patchFieldClock,patchExpiry} from './roster/field-clock.ts'
import {patchThreshold} from './roster/threshold.ts'
import {patchKagura} from './roster/kagura.ts'
import {patchIllugaAndLinnea} from './roster/linnea.ts'
import {patchVaresaAndStatLogs} from './roster/varesa.ts'

// KQMSim is the unified combat kernel. It compiles standalone from verified
// pinned source archives without requiring .engine/gcsim or trace/{run,observe}.
export const revision=KQM_REVISION
const source=fileURLToPath(new URL('roster/',import.meta.url))
const suffix=process.platform==='win32'?'.exe':''
function resolveBaseSourceDir(engineRoot=getEngineCacheRoot()){
  const traceExtracted=join(engineRoot,'trace','gcsim-'+version.slice(1))
  if(existsSync(join(traceExtracted,'pkg','catalog','weapon.dm.go')))return traceExtracted
  const sourcesExtracted=join(engineRoot,'sources','gcsim-'+version.slice(1))
  if(existsSync(join(sourcesExtracted,'pkg','catalog','weapon.dm.go')))return sourcesExtracted
  return ensureGcsimSource(engineRoot).sourceDir
}
export function rosterBinaries(engineRootOverride?:string){
  try {
    const cache=getKqmCacheDir(engineRootOverride)
    const runner=join(cache,'run'+suffix),observer=join(cache,'observe'+suffix)
    const built=JSON.parse(readFileSync(join(cache,'build.json'),'utf8'))
    if(built.key===expectedKqmStampKey() && built.runner===sha256File(runner) && built.observer===sha256File(observer))
      return {runner,observer}
  } catch {}
  return null
}

// Keep equipment from existing saves usable. Copy the eight missing weapon
// implementations plus their attributes and exact keys from gcsim v2.52.1.
function includeWeapons(overlay,replace,engineRoot:string,root:string){
  const original=resolveBaseSourceDir(engineRoot)
  const readBase=path=>readFileSync(join(original,path),'utf8')
  const readKqm=path=>readFileSync(join(root,path),'utf8')
  const paths=['catalyst/maelstrom','catalyst/starsealed','catalyst/wintersheavyheart',
    ...['beyondthechrysalis','hereticsmoltenblade','newbough','silverlight','whitelakefrostfeather'].map(k=>'sword/'+k)]
  const catalog=readBase('pkg/catalog/weapon.dm.go')
  const definitions=[],entries=[],imports=[]
  for(const name of paths){
    const folder='internal/weapons/'+name
    const files=readdirSync(join(original,folder)).filter(f=>f.endsWith('.go')&&!f.endsWith('_test.go'))
    for (const file of files) replace[join(root,folder,file)]=join(original,folder,file)
    const id=files.find(f=>f.startsWith('zz_')).slice(3,-6)
    const row=catalog.split(/(?=^\tkeys\.\w+: \{)/m).find(record=>record.includes('"'+id+'"'))
    if (!row) throw Error('武器数据缺失 '+name)
    const key=/keys\.(\w+):/.exec(row)[1]
    definitions.push([key,id])
    entries.push(row)
    imports.push('\t_ "github.com/genshinsim/gcsim/'+folder+'"')
  }
  const insert=(path,anchor,s)=>overlay(path,[[anchor,anchor+'\n'+s.join('\n')]])
  insert('pkg/catalog/weapon.dm.go','var WeaponMap = map[keys.Weapon]*model.WeaponData{',entries)
  insert('pkg/simulation/imports.weapon.dm.go','import (',imports)
  insert('pkg/shortcut/weapon.dm.go','var WeaponNameToKey = map[string]keys.Weapon{',definitions.map(([k,id])=>'    "'+id+'": keys.'+k+','))
  const keys='pkg/core/keys/weapon.dm.go'
  for (const name of ['catalyst/wintersheavyheart','sword/newbough']) {
    overlay('internal/weapons/'+name+'/'+name.split('/')[1]+'.go',[['reactable.RadianceSwirlKey','reactable.SswKey']])
  }
  overlay('internal/weapons/sword/whitelakefrostfeather/whitelakefrostfeather.go',[
    ['event.OnSpecialReactionContrib','event.OnSpecialReactionAttack']])
  const invalid=readKqm(keys).match(/^\tInvalidWeapon\s+\/\/ invalidweapon/m)[0]
  overlay(keys,[
    [invalid,definitions.map(([k])=>'\t'+k+'\n').join('')+invalid],
    ['\t"invalidweapon",',definitions.map(([,id])=>'\t"'+id+'",\n').join('')+'\t"invalidweapon",'],
    ['\tInvalidWeapon,',definitions.map(([k])=>'\t'+k+',\n').join('')+'\tInvalidWeapon,']
  ])
}

async function build(engineRootOverride?:string){
  if (rosterBinaries(engineRootOverride)) return
  const engineRoot=getEngineCacheRoot(engineRootOverride)
  const cache=getKqmCacheDir(engineRoot)
  const root=getKqmSourceRoot(engineRoot)
  const runner=join(cache,'run'+suffix),observer=join(cache,'observe'+suffix)
  const stamp=join(cache,'build.json')
  mkdirSync(cache,{recursive:true})
  ensureGcsimSource(engineRoot)
  ensureKqmSource(engineRoot)
  const replace=combatOverlay(cache,{engineRoot})
  compile(root,cache,replace,'run',runner,engineRoot)
  compile(root,cache,traceOverlay(root,cache,replace),'observe',observer,engineRoot)
  writeFileSync(stamp,JSON.stringify({
    key:expectedKqmStampKey(),
    sourceRevision:revision,
    gcsimSourceVersion:version,
    patchesHash:expectedKqmPatchesHash(),
    goVersion:readGoVersion(),
    platform:process.platform,
    arch:process.arch,
    runner:sha256File(runner),
    observer:sha256File(observer)
  }))
}

// Separate directories for each experimental build. The production runner
// and its observer always receive the same default set of patches.
export function combatOverlay(dir:string,{vortex=patchVodyanitsa,wind,seal=true,danica,calibration=true,energy=true,precision=true,timing=true,linnea=false,engineRoot:engineRootOverride}:Record<string,any>={}){
  const engineRoot=getEngineCacheRoot(engineRootOverride)
  const root=getKqmSourceRoot(engineRoot)
  const baseSourceDir=resolveBaseSourceDir(engineRoot)
  const readBase=path=>readFileSync(join(baseSourceDir,path),'utf8')
  const readKqm=path=>readFileSync(join(root,path),'utf8')
  const replace={[join(root,'cmd/run/main.go')]:join(source,'run.go')}
  function overlay(path,changes){
    const input=join(root,path),output=join(dir,'local_'+path.replaceAll('/','_'))
    let go=readFileSync(replace[input]??input,'utf8')
    for(const [a,b] of changes){
      if(go.split(a).length!==2)throw Error('未找到唯一的源代码位置 '+path+' '+a.slice(0,80))
      go=go.replace(a,()=>b)
    }
    writeFileSync(output,go)
    replace[input]=output
  }
  includeWeapons(overlay,replace,engineRoot,root)
  patchKagura(overlay)
  patchIllugaAndLinnea(overlay,linnea)
  patchVaresaAndStatLogs(overlay)
  if(energy)patchEnergy(overlay)
  if(timing && precision?.applicationTimer!==false)patchApplicationTimer(overlay,root,true)
  patchThreshold(overlay)
  patchSpring(overlay,replace,root)
  // This fork enables a preview mechanic for seven older characters by
  // default. Our 7.3 data has no such unlock, including on Empyrean Sojourn.
  for (const id of ['chongyun','hutao','keqing','shenhe','xianyun','yanfei','yelan']) {
    overlay('internal/characters/'+id+'/'+id+'.go',[['enlightened = 1','enlightened = 0']])
  }
  // 银昼 (data/weapons.json): E/Q only starts the stat bonuses. Triggering
  // a stellar reaction and dealing stellar damage share one 6-frame gate.
  // Special-reaction contributions bypass the direct-hit AttackMod.
  const extension = `char.ExtendStatus(atkpKey, 3*60)
		char.ExtendStatus(cdKey, 3*60)
		w.extensionsLeft -= 1`
  const silver = 'internal/weapons/bow/silverdawn/silverdawn.go'
  const corrected = readKqm(silver)
    .replaceAll(extension,'stellarHit()')
    .replaceAll('if w.extensionsLeft == 0 {','if w.extensionsLeft == 0 && char.StatusIsActive(energyIcdKey) {')
  overlay(silver,[[readKqm(silver),corrected],
    ['ae.Snapshot.Stats[attributes.CR] += cd','ae.Snapshot.Stats[attributes.CD] += cd'],
    ['w.extensionsLeft = 8',`w.extensionsLeft = 8
	}
	stellarHit := func() {
		if w.extensionsLeft > 0 && char.StatusIsActive(atkpKey) && !char.StatusIsActive(extensionKey) {
			char.AddStatus(extensionKey, 6, false)
			${extension}
		}`]
  ])
  patchMitya(overlay)
  patchVesna(overlay)
  vortex(overlay,readBase,readKqm,wind)
  patchDanica(overlay)
  if(danica!==false)patchDanicaFrames(overlay,readKqm,danica===true?{}:danica)
  // Keep the same completeness check on shared lunar damage in both builds.
  overlay('pkg/reactable/lunarcharged.go',[
    ['Write("react", &contr.react).','Write("contrib_map", contribMap).Write("react_bonus", &contr.react).']
  ])
  // Never send an unseal command until that party slot is actually ready.
  // Expose the kit's state, including the off-field lock, to the script.
  overlay('internal/characters/anastasya/anastasya.go',[
    ['func (c *char) Init() error {',`func (c *char) Condition(fields []string) (any,error) {
      switch fields[0] {
      case "sealed":
        return c.Sealed, nil
      case "unseal":
        if c.getBlessing() == honor {
          for _, ch := range c.Core.Player.Chars() {
            if ch.Sealed && c.unsealReady[ch.Index()] { return ch.Index()+1, nil }
          }
        }
        return 0,nil
      }
      return c.Character.Condition(fields)
    }
    func (c *char) Init() error {`]
  ])
  if(seal)patchSeal(overlay,readKqm,seal===true?{}:seal)
  // Both video builds must accept the same replay script. The historical
  // attack implementation ignores the cut and always schedules all hits.
  overlay('internal/characters/anastasya/zz_anastasya.dm.go',[
    ['action.ActionAttack: {"travel"}','action.ActionAttack: {"travel", "cut"}']
  ])
  if(calibration)calibrate(overlay)
  if(calibration && precision && danica!==false && danica?.mechanics!==false)
    patchPrecision(overlay,precision===true?{}:precision)
  if(timing && calibration && precision){
    patchExpiry(overlay)
    patchFieldClock(overlay,true)
    if(seal)patchHonor(overlay,precision===true?{}:precision)
    if(danica!==false && danica?.mechanics!==false && precision?.coord!==false)patchFreeze(overlay)
  }
  return replace
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await build()
  console.log('扩展角色模拟器和逐帧记录器已就绪 · KQMSim '+revision.slice(0,7))
}

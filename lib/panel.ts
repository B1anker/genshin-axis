import {prepare} from './config.ts'
import {simulate} from './engine.ts'
import {resolveEngineIdForTeam,selectRuntimeForTeam,type RuntimeOptions} from './engine-runtime.ts'
import {modifierName} from './modifier-names.ts'
import {talentLevels} from './talents.ts'

// Slot order from gcsim v2.52.1 pkg/core/attributes/stats.go. The snapshot
// already folds HP%, ATK% and DEF% into the three totals (simulation/details.go).
const slots = [null,'def%','def','hp','hp%','atk','atk%','er','em','cr','cd','heal',
  'pyro%','hydro%','cryo%','electro%','anemo%','geo%','dendro%','phys%','atkspd%','dmg%',
  null,'base_hp','base_atk','base_def']
const entries = values => Object.fromEntries(slots.flatMap((key,i) => key ? [[key,values[i]]] : []))
const nonzero = (obj: Record<string, number>) => Object.fromEntries(Object.entries(obj).filter(([,v])=>Math.abs(v)>1e-7))

function modifiers(log, c, team) {
  const result=[]
  // Only accepted StatMods with numeric contributions, never a proc scheduled
  // for later or an AttackMod that depends on an opponent / type of attack.
  for(const [key,lines] of Object.entries(log ?? {})){
    if(!Array.isArray(lines) || lines[0]!=='status: added')continue
    const stats={}
    for(const text of lines.slice(2)){
      const [name,raw]=text.split(': ')
      const value=Number(raw)
      if(slots.includes(name) && Number.isFinite(value) && value!==0)stats[name]=value
    }
    if(Object.keys(stats).length)result.push({key,label:modifierName(key,c,team),stats})
  }
  return result
}

export async function initialPanel(input: any, signal?: AbortSignal, runtimeOpts?: RuntimeOptions) {
  const prelimEngineId =
    Array.isArray(input?.team) && input.team.length === 4
      ? resolveEngineIdForTeam(input.team, runtimeOpts)
      : 'standard'
  const {team,base}=prepare(input, prelimEngineId)
  const runtime=selectRuntimeForTeam(team, runtimeOpts)
  // This request has no rotation. Use the first party slot as the initial
  // active character throughout. The one wait is solely a valid CLI script.
  const sample=await simulate(base+'active '+team[0].id+';\nwait(1);\n',true,signal,false,undefined,runtime)
  const characters=team.map((c,i)=>{
    const detail=sample.character_details[i]
    if(detail?.name!==c.id || detail.snapshot?.length!==slots.length || !detail.snapshot.every(Number.isFinite))
      throw Error('未能读取'+c.name+'的开场属性')
    const log=sample.logs.filter(e=>e.frame===0 && e.char_index===i)
    const pre=log.find(e=>e.event==='character' && e.msg==='stat calc done for '+c.id)?.logs.final_stats
    const statsCheck=log.find(e=>e.event==='snapshot' && e.msg==='stats-check')?.logs
    const start=log.find(e=>e.event==='character' && e.msg==='starting hp set')?.logs.starting_hp
    const stats=entries(detail.snapshot)
    const sources=[]
    if(pre?.length===slots.length && detail.stats?.length===slots.length) {
      // Base stats already contain the raw artifact rolls, remove those
      // before displaying character / ascension / weapon contributions.
      const intrinsic=pre.map((v,j)=>v-detail.stats[j])
      sources.push({key:'intrinsic',label:'角色、突破与武器基础属性',stats:nonzero(entries(intrinsic))})
      const rolls=nonzero(entries(detail.stats))
      if(Object.keys(rolls).length)sources.push({key:'rolls',label:'圣遗物主副词条',stats:rolls})
    }
    sources.push(...modifiers(statsCheck,c,team))
    return {id:c.id,stats,currentHP:start??stats.hp*c.hp/100,levels:talentLevels(team,i),sources}
  })
  return {
    active:team[0].id,
    characters,
    engine:runtime.engine,
    version:runtime.version,
    engineId:runtime.engineId,
    engineMode:runtime.mode,
    buildId:runtime.buildId
  }
}

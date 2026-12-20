import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { promisify } from 'node:util'
import { version } from '../scripts/setup.ts'
import { standardBinaries } from '../scripts/trace.ts'
import { rosterBinaries,revision } from '../scripts/kqm.ts'
import { usesExtension } from '../public/roster.ts'
import catalog from '../public/catalog.json' with {type:'json'}
import { prepare } from './config.ts'
import { plans, refinements } from './planner.ts'
import { partyShield } from './shields.ts'
import { startFlags } from '../public/settings.ts'
import { parseSample } from './sample.ts'
import { replay } from './replay.ts'
import { effectWindows,sealMeter } from './effects.ts'
import { energyReport } from './energy.ts'
import { annotateHits } from './aura.ts'
import { rotationFeedback } from './rotation-feedback.ts'
import { timingVariants,shortlist,adaptiveVariants,shortlistAdaptive } from './optimizer.ts'
import { recoveryLog } from './adaptive.ts'

const run=promisify(execFile)
const standard=standardBinaries()
const extended=rosterBinaries()
// simulate() also accepts generated configs without a separate team array.
// Keep panel, ranking and replay routing on the same predicate as the UI.
function needsExtension(config) {
  const team=new Map()
  for (const [,id,kind,gear] of config.matchAll(/^([a-z0-9]+) (?:char |add (weapon|set)="([a-z0-9]+)")/gm)) {
    if(!kind)team.set(id,{id,sets:[]})
    else if(team.has(id)){
      if(kind==='weapon')team.get(id).weapon=gear
      else team.get(id).sets.push(gear)
    }
  }
  return usesExtension([...team.values()],catalog)
}
export async function simulate(config: string, sample=false, signal?: AbortSignal, record=false, firstSeed?: number) {
  const fork=needsExtension(config)
  const engine=fork?extended:standard
  if(!engine)throw Error((fork?'扩展角色':'标准')+'引擎未安装或版本已变更，请运行 bun run setup 并重启服务。')
  const dir=await mkdtemp(join(tmpdir(),'teyvat-'))
  try {
    await writeFile(join(dir,'team.txt'),config)
    const args=sample?['sample']:firstSeed==null?[]:['batch',String(firstSeed)]
    await run(engine.runner,args,{cwd:dir,timeout:18000,signal,windowsHide:true})
    const result=JSON.parse(await readFile(join(dir,'out.json'),'utf8'))
    if(sample && record)result.replay=await replay(result,dir,signal,engine.observer)
    return result
  } catch(e) {
    if(signal?.aborted) throw signal.reason
    if(e.killed) throw Error('手法计算超时')
    const msg=(e.stderr || e.stdout || '').trim().split('\n').slice(0,2).join(' ')
    throw Error(msg.slice(0,260) || '引擎未返回结果，请检查配置')
  } finally {
    await rm(dir,{force:true,recursive:true})
  }
}

const sources = (stat: any) => Object.fromEntries(Object.entries(stat?.sources??{}).map(([key,x]: [string, any])=>[key,x.mean]))
export function summary(result) {
  const s=result.statistics
  const characters = result.character_details.map(({name,snapshot},i)=>({
    id:name, dps:s.character_dps[i].mean, field:s.field_time[i].mean,
    sources:sources(s.source_dps[i]), reactions:sources(s.source_reactions[i]),
    actions:sources(s.character_actions[i]), energy:s.end_stats[i]?.ending_energy?.mean,
    snapshot
  }))
  return {characters,dps:s.dps.mean,sd:s.dps.sd,total:s.total_damage.mean,
    q1:s.dps.q1,q3:s.dps.q3, warnings:s.warnings||{},incomplete:result.incomplete_characters||[],
    damage:s.damage_buckets.buckets.map(b=>b.mean),bucketFrames:s.damage_buckets.bucket_size,
    duration:s.duration.mean,iterations:s.iterations}
}

function readTimeline(raw,team,details) {
  // Only the verified observer records individual reaction modifiers. replay()
  // discards its logs when even one action, hit or crit fails to match.
  const logs=details && !raw.replay?.warning ? raw.replay?.logs??raw.logs : raw.logs
  const sample: any=parseSample({seed:raw.seed,logs},details ? team : undefined)
  annotateHits(sample.hits,raw.replay)
  sample.energy=energyReport(raw.replay,team,sample.actions)
  sample.recovery=recoveryLog(raw.logs,team)
  return sample
}

async function observe(config,team,signal) {
  const raw=await simulate(config,true,signal,true)
  const sample=readTimeline(raw,team,false)
  return {...rotationFeedback(sample,team,raw.replay),traced:!!sample.energy && sample.hits.some(h=>h.aura)}
}

export async function search(input: any, signal?: AbortSignal, onProgress?: (ev: any) => void) {
  const {team,base}=prepare(input)
  const started=Date.now()
  const firstSeed=randomInt(1,2**31)
  const deep=input.deep===true
  // Purge consumes the same resource as Protect and cancels the C2 shield.
  // Keep the sole shield provider in support unless the user chose a driver.
  const empty=startFlags(input)
  const reserveGuard=!input.driver && team.some(c=>c.id==='danica') &&
    !team.some((c,i)=>{
      const shield=partyShield(c)
      return c.id!=='danica' && shield && (shield.burst!=='create' || !empty[i])
    })
  const raw=plans(team,deep).filter(p=>input.driver ? p.driver===input.driver :
    !reserveGuard || p.driver!=='danica')
  // Equal scripts should never get a second shot at the top by chance.
  const seen=new Set()
  function unique(p){
    if(seen.has(p.script))return false
    seen.add(p.script)
    return true
  }
  const pool=raw.filter(unique)
  const successful=[],failed=[]
  let bestSoFar=null
  const emit=(stage,label,done,total)=>{
    onProgress?.({stage,label,done,total,bestDps:bestSoFar,elapsedMs:Date.now()-started})
  }
  // Bound process and core usage. Compare the entire horizon with equal trial counts.
  async function evaluate(stage,label) {
    const total=pool.length
    if(!total)return
    let done=0
    emit(stage,label,0,total)
    async function worker() {
      while(pool.length) {
        signal?.throwIfAborted()
        const p=pool.shift()
        try {
          const data=summary(await simulate(base+p.script+'\n',false,signal,false,firstSeed))
          if (data.duration!==input.duration || data.iterations!==input.iterations || !Number.isFinite(data.dps))
            throw Error('未执行完整时长或次数')
          if (data.characters.some((c,i)=>c.id!==team[i].id)) throw Error('角色顺序不一致')
          successful.push({...p,...data})
          if(bestSoFar===null || data.dps>bestSoFar)bestSoFar=data.dps
        } catch(e) {
          if (signal?.aborted) throw signal.reason
          failed.push({driver:p.driver,title:p.title,error:e.message})
        } finally {
          done++
          emit(stage,label,done,total)
        }
      }
    }
    await Promise.all([worker(),worker(),worker()])
    successful.sort((a,b)=>b.dps-a.dps || Number(a.kind==='adaptive')-Number(b.kind==='adaptive') || a.script.localeCompare(b.script))
  }
  await evaluate('initial',deep?'首轮评估（全部队友顺序）':'首轮评估')
  if (!successful.length) throw Error('所有候选均未完成。'+(failed[0]?.error??''))
  const initial=successful[0]
  const firstPass=initial.dps
  const initialCount=successful.length
  if(deep){
    pool.push(...refinements(successful).filter(unique))
    await evaluate('refine','连段与技能深化')
  }

  // Optimize one measured leader per driver, including the off-field
  // damage dealers in that script. Use replays only to propose changes.
  // The parent and every child compete on the same unmodified base.
  const beforeTiming=successful.length
  const leaders=[...Map.groupBy(successful,p=>p.driver).values()].map(group=>group[0])
  const budgets=new Map()
  let traced=0
  emit('observe','逐帧诊断元素底与能量缺口',0,leaders.length)
  for(const [rank,parent] of leaders.entries()) {
    signal?.throwIfAborted()
    let feedback
    try {
      feedback=await observe(base+parent.script+'\n',team,signal)
      if (feedback.traced) traced++
    } catch(e) {
      if(signal?.aborted) throw signal.reason
      // A failed diagnostic must not disqualify an already measured plan.
      feedback={energy:[],aura:[],reactions:[],generators:[]}
    }
    emit('observe','逐帧诊断元素底与能量缺口',rank+1,leaders.length)
    const reserved=deep?Math.min(10,adaptiveVariants(parent,team,input.delay).length):0
    const budget=deep ? 22-reserved : rank===0 ? 14 : 5
    const edits=timingVariants(parent,team,feedback).filter(p=>!seen.has(p.script))
    const selected=shortlist(edits,budget).filter(unique)
    budgets.set(parent.driver,deep?22-selected.length:rank===0?10:5)
    pool.push(...selected)
  }
  await evaluate('timing','反应与循环时机优化')
  // Rank complete conditional policies. Never choose by burst count, by a
  // lucky replay or by the best action sequence for each individual seed.
  const beforeAdaptive=successful.length
  for(const [driver,group] of Map.groupBy(successful,p=>p.driver)){
    const variants=adaptiveVariants(group[0],team,input.delay).filter(p=>!seen.has(p.script))
    pool.push(...shortlistAdaptive(variants,budgets.get(driver)).filter(unique))
  }
  await evaluate('adaptive','动态补能与切人接球优化')
  const refined=successful.length-initialCount
  const [{adjust,...best},second]=successful
  // This is a separate realization, not an average action timeline.
  emit('sample','生成入选手法逐帧时间轴',0,1)
  const config=base+best.script+'\n'
  const rawSample=await simulate(config,true,signal,true)
  const sample=readTimeline(rawSample,team,true)
  emit('sample','生成入选手法逐帧时间轴',1,1)
  const {logs,statMods,decisions,...trace}=rawSample.replay
  sample.trace=trace
  const archon=team.findIndex(c=>c.id==='anastasya')
  if(archon>=0) trace.seal=sealMeter(logs??rawSample.logs,archon)
  sample.effects.push(...effectWindows({...rawSample,active:trace.active,logs:logs??rawSample.logs,statMods},team,input.duration*60))
  sample.effects.sort((a,b)=>a.start-b.start)
  const close=!!second && best.dps-second.dps < 2*Math.hypot(best.sd,second.sd)/Math.sqrt(input.iterations)
  const ranking=successful.map(({driver,title,order,dps,sd,kind})=>({driver,title,order,dps,sd,kind}))
  const optimization={initialCount,firstSeed,reserveGuard,adaptive:successful.length-beforeAdaptive,
    timed:successful.length-beforeTiming, traced,leaders:leaders.length,
    initial:{driver:initial.driver,title:initial.title,sd:initial.sd,
      characters:initial.characters.map(({id,actions,reactions})=>({id,actions,reactions}))}}
  const fork=usesExtension(team)
  const engine=fork?'KQMSim '+revision.slice(0,7)+' · 本地扩展':'gcsim '+version+' · 本地充能修正'
  return {version:fork?revision:version,engine,best,ranking,failed,config,sample,close,firstPass,refined,optimization}
}

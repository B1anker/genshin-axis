// bun run impact. Rebuilds experiment binaries in .engine/kqm/impact only.
// It never changes browser saves, the production binaries or their overlay.
import {writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {scenarios} from './impact/scenarios.ts'
import {measureConfig,seed} from './impact/run.ts'
import {revision} from './kqm.ts'

const n=160
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length
const round=x=>Number(x.toFixed(3))
const stats=(rows:Record<string,any>[])=>Object.fromEntries([...new Set(rows.flatMap(r=>Object.keys(r)))]
  .filter(k=>!['seed','frames','last'].includes(k)).map(k=>[k,round(mean(rows.map(r=>r[k]??0)))]))
const tests={
  ice:['before','repeatTriumph','seal','ice','after'],
  danica:['before','frames','anchor','after','faster','slower','sameFrame'],
  wind:['before','single','multiple','after'],
  royal:['before','noUpgrade','after'],
  mixed:['before','after']
}
// All frame stress tests use current mechanics. Never expose experimental
// GCSL or tuning flags through the simulation API.
const params={faster:'frame_scale=90',slower:'frame_scale=110',sameFrame:'n3_gap=0'}
const data=new Map()
const file=new URL('../examples/mechanics.json',import.meta.url)
const records=scenarios.map(({config,...row})=>({...row,
  configSha256:createHash('sha256').update(config).digest('hex'),results:{},comparisons:[]}))
const jobs=[...new Set(Object.values(tests).flat())]
for(const variant of jobs){
  const rows=new Map()
  data.set(variant,rows)
  const experiments=scenarios.filter(s=>tests[s.key.split('-')[0]].includes(variant))
  // Worker concurrency is bounded separately from the Go build.
  async function run(){
    while(experiments.length){
      const {key,config}=experiments.shift()
      const arg=params[variant]
      const cfg=arg?config.replace(/(danica char .*?params=\[)/,'$1'+arg+','):config
      if(arg&&cfg===config)throw Error('无法指定测试参数')
      const result=await measureConfig(arg?'after':variant,cfg,n)
      rows.set(key,result)
      const summary=stats(result)
      records.find(r=>r.key===key).results[variant]=summary
      console.log(key,variant,Math.round(summary.dps))
    }
  }
  await Promise.all([run(),run(),run()])
}
for(const r of records){
  function compare(base,test){
    const a=data.get(base).get(r.key),b=data.get(test).get(r.key)
    const delta=b.map((x,i)=>x.dps-a[i].dps)
    const d=mean(delta)
    const sem=Math.sqrt(delta.reduce((s,x)=>s+(x-d)**2,0)/(n*(n-1)))
    r.comparisons.push({base,test,dps:round(d),percent:round(d*100/mean(a.map(x=>x.dps))),
      ci95Dps:[round(d-1.975*sem),round(d+1.975*sem)]})
  }
  compare('before','after')
  if(r.key.startsWith('ice-')) {
    compare('before','seal')
    if(r.cons.anastasya===6)compare('repeatTriumph','seal')
    compare('seal','ice')
  }
  if(r.key.startsWith('wind-')) compare('single','multiple')
  if(r.key.startsWith('royal-')) compare('noUpgrade','after')
  if(r.key.startsWith('danica-')) {
    compare('before','frames')
    compare('frames','anchor')
    for(const what of Object.keys(params))compare('after',what)
  }
}
writeFileSync(file,JSON.stringify({revision,seed,n,policy:'集中爆发',records},null,2)+'\n')


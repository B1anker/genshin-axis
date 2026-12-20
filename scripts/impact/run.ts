import {compile,traceOverlay} from '../trace.ts'
import {combatOverlay} from '../kqm.ts'
import {getKqmCacheDir,getKqmSourceRoot} from '../build-sources.ts'
import {patchVodyanitsa as legacy} from './legacy-vortex.ts'
import {mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {execFile} from 'node:child_process'
import {join} from 'node:path'
import {promisify} from 'node:util'

const measure=fileURLToPath(new URL('./measure.go',import.meta.url))
const previous={vortex:legacy,seal:false,danica:false}
// Only used from the local benchmark. These toggles are never accepted from
// a browser or inserted into a user's saved character build.
const variants={
  before:previous,
  repeatTriumph:{...previous,seal:{doom:false,oneTriumph:false}},
  seal:{...previous,seal:{doom:false}},
  ice:{...previous,seal:true},
  frames:{...previous,danica:{mechanics:false}},
  anchor:{...previous,danica:true},
  single:{...previous,vortex:undefined,wind:{radius:1000,upgrade:false}},
  multiple:{...previous,vortex:undefined,wind:{upgrade:false}},
  // Hold current seal and Danica rules fixed to isolate the A4 upgrade.
  noUpgrade:{wind:{upgrade:false}},
  after:{},
  video:{},
  preEnergy:{energy:false}
}
const built=new Map()
function binary(name,trace=false){
  const cache=getKqmCacheDir()
  const root=getKqmSourceRoot()
  const program=trace?'observe':'measure'
  const key=cache+':'+name+'/'+program
  if (!built.has(key)) {
    if(!Object.hasOwn(variants,name))throw Error('unknown test '+name)
    const dir=join(cache,'impact',name)
    mkdirSync(dir,{recursive:true})
    const exe=join(dir,program+(process.platform==='win32'?'.exe':''))
    const overlay=combatOverlay(dir,{...variants[name],precision:false,calibration:name==='video'||name==='preEnergy'})
    if(trace)compile(root,dir,traceOverlay(root,dir,overlay),'observe',exe)
    else {
      overlay[join(root,'cmd/run/main.go')]=measure
      compile(root,dir,overlay,'run',exe)
    }
    built.set(key,exe)
  }
  return built.get(key)
}
export const observerBinary=name=>binary(name,true)
export const seed=730001
const run=promisify(execFile)
export async function measureConfig(name,config,n,{startFrame=0,seconds=0,firstSeed=seed}={}){
  if(!Number.isInteger(startFrame)||startFrame<0||!Number.isFinite(seconds)||seconds<0)
    throw Error('统计区间无效')
  const task=run(binary(name),[],{maxBuffer:16000000,timeout:180000})
  task.child.stdin.end(JSON.stringify({config,seed:firstSeed,n,startFrame,seconds}))
  const {stdout}=await task
  const rows=stdout.trim().split('\n').map(s=>JSON.parse(s))
  const frames=Number(config.match(/\bduration\s*=\s*(\d+)/)?.[1])*60
  if (rows.length!==n || rows.some((r,i)=>r.seed!==firstSeed+i || r.frames!==frames || !Number.isFinite(r.dps) || (!seconds&&!startFrame&&!r.last)))
    throw Error('未完成指定种子和时长 '+name)
  return rows
}


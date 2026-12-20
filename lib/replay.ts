import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

const execute=promisify(execFile)

// A panel only belongs to the timeline if the replay matches the independent
// uninstrumented run. Compare in log order, including simultaneous hits.
export function matchesReplay(original,replay){
  const relevant=e=>e.event==='action'||e.event==='damage'
  const a=original.logs.filter(relevant),b=replay.logs.filter(relevant)
  return a.length===b.length && a.every((x,i)=>{
    const y=b[i]
    if(x.frame!==y.frame || x.event!==y.event || x.char_index!==y.char_index || x.msg!==y.msg)return false
    for(const k of ['action','abil','target','source_frame','crit','ele','attack-tag']){
      if(x.logs?.[k]!==y.logs?.[k])return false
    }
    const u=x.logs?.damage,v=y.logs?.damage
    return u===v || (Number.isFinite(u)&&Number.isFinite(v)&&Math.abs(u-v)<1e-6)
  })
}

export async function replay(sample,dir,signal,recorder){
  if(!recorder) return {warning:'逐帧记录器未安装，请运行 bun run trace 并重启服务。'}
  try {
    await execute(recorder,[String(sample.seed)],{cwd:dir,timeout:18000,windowsHide:true,signal})
    const data=JSON.parse(await readFile(join(dir,'trace.json'),'utf8'))
    if(!matchesReplay(sample,data))return {warning:'同种子回放与原始命中不一致，已隐藏本轮逐帧面板。'}
    if(data.players.length!==4 || !data.players.every(row=>row[0]?.frame===0) || !data.frames)
      return {warning:'未记录完整的四人面板。'}
    return data
  }catch(e){
    if(signal?.aborted)throw signal.reason
    return {warning:'本轮逐帧记录未完成，请重新模拟。'}
  }
}

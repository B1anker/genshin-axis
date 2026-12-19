import {after} from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {combatOverlay,revision} from '../scripts/kqm.mjs'
import {compile,traceOverlay} from '../scripts/trace.mjs'

// The archived video and energy fixtures predate the hit-level corrections.
// Each test worker builds its own observer without touching production binaries.
let dir,binary
after(()=>{if(dir)rmSync(dir,{recursive:true,force:true})})
export function historicalObserver(){
  if(binary)return binary
  const root=fileURLToPath(new URL('../.engine/kqm/kqmsim-'+revision,import.meta.url))
  dir??=mkdtempSync(join(tmpdir(),'teyvat-historical-'))
  const path=join(dir,process.platform==='win32'?'observe.exe':'observe')
  const overlay=combatOverlay(dir,{precision:false})
  compile(root,dir,traceOverlay(root,dir,overlay),'observe',path)
  binary=path
  return binary
}

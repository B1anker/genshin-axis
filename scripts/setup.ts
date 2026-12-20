import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, chmodSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { platform, arch } from 'node:process'
import { verifyRuntime } from '../lib/engine-runtime.ts'
import { getEngineCacheRoot } from './build-sources.ts'

const hashes = {
  darwin_arm64: '87c71a668385045bbc82018226a1cd2e41793341c9add2bbf1cbef88f8607b47',
  darwin_amd64: 'a0cf2ae74cc80f6ef8027fe38c90ffb7699ea582096786de109fdddb5bccec0b',
  linux_arm64: '227e3442c798b3141ca8dccf6c35a229fb24922a14a842e326b098279d7c0fb3',
  linux_amd64: '4791935c078e2db61735dac835305438af15258a82465a23b115faa073cd6025',
  'windows_arm64.exe': 'f21b4130a33809037e0e6406391e23721c77ad6f4b8b1238f04a8e4d44970d5d',
  'windows_amd64.exe': '527c42d45b77d367e90916748138a5f742a96b3261296fd796833b6e55a4c44d'
}
export const version = 'v2.52.1'
const os = platform === 'win32' ? 'windows' : platform
const ext = platform === 'win32' ? '.exe' : ''
const asset = os+'_'+(arch === 'x64' ? 'amd64' : arch)+ext
export const getGcsimExecutable = (engineRoot?: string) => join(getEngineCacheRoot(engineRoot), 'gcsim' + ext)
export const executable = getGcsimExecutable()
function ok(path) {
  return existsSync(path) && createHash('sha256').update(readFileSync(path)).digest('hex') === hashes[asset]
}
export function verify() {
  verifyRuntime()
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!hashes[asset]) throw Error('gcsim 暂不支持 '+asset)
  const cache = getEngineCacheRoot()
  const targetExe = getGcsimExecutable(cache)
  mkdirSync(cache,{recursive:true})
  if (!ok(targetExe)) {
    const tmp = targetExe+'.download'
    const url='https://github.com/genshinsim/gcsim/releases/download/'+version+'/gcsim_'+asset
    execFileSync('curl',['--fail','--location','--retry','2','--proto','=https',url,'-o',tmp],{stdio:'inherit'})
    if (!ok(tmp)) throw Error('下载的程序校验失败')
    chmodSync(tmp,0o755)
    renameSync(tmp,targetExe)
  }
  console.log('gcsim '+version+' · SHA-256 校验通过')
}

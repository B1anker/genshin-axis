import { execFileSync } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  axisExecutable,
  engineDir,
  fingerprint,
  hashFile,
  moduleDir,
  sourceHash,
  verifyRuntime,
} from '../lib/node/axis.ts'

const env = { ...process.env, GOWORK: 'off', GOFLAGS: '' }
const goVersion = execFileSync('go', ['version'], { cwd: moduleDir, env, encoding: 'utf8' }).trim()
const version = fingerprint(goVersion)
const target = axisExecutable()
const output = target + '.' + process.pid + '.tmp'
mkdirSync(engineDir(), { recursive: true })
execFileSync(
  'go',
  [
    'build',
    '-buildvcs=false',
    '-mod=readonly',
    '-trimpath',
    '-ldflags',
    '-X main.version=' + version,
    '-o',
    output,
    './cmd/axis',
  ],
  { cwd: moduleDir, env, stdio: 'inherit' },
)
const stamp = {
  version,
  goVersion,
  platform: process.platform,
  arch: process.arch,
  source: sourceHash(),
  binary: hashFile(output),
}
const path = join(engineDir(), 'build.json')
const temp = path + '.' + process.pid + '.tmp'
writeFileSync(temp, JSON.stringify(stamp) + '\n')
renameSync(output, target)
renameSync(temp, path)
console.log('Genshin Axis', verifyRuntime().buildId)

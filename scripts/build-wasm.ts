import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { engineDir, fingerprint, hashFile, moduleDir, sourceHash } from '../lib/node/axis.ts'

const env = { ...process.env, GOWORK: 'off', GOFLAGS: '', GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0' }
const go = (...args: string[]) => execFileSync('go', args, { cwd: moduleDir, env, encoding: 'utf8' }).trim()
const goVersion = go('env', 'GOVERSION')
const version = fingerprint(goVersion, 'js', 'wasm')
const dir = engineDir()
mkdirSync(dir, { recursive: true })
const temp = (name: string) => join(dir, name + '.' + process.pid + '.tmp')
const binary = temp('axis.wasm')
const glue = temp('wasm_exec.js')
const compressed = temp('axis.wasm.br')

execFileSync(
  'go',
  [
    'build',
    '-buildvcs=false',
    '-mod=readonly',
    '-trimpath',
    '-ldflags',
    '-s -w -X main.version=' + version,
    '-o',
    binary,
    './cmd/axis',
  ],
  { cwd: moduleDir, env, stdio: 'inherit' },
)
// Always ship the JS runtime of the compiler that built this module.
copyFileSync(join(go('env', 'GOROOT'), 'lib', 'wasm', 'wasm_exec.js'), glue)
const bytes = readFileSync(binary)
const br = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
writeFileSync(compressed, br)
const stamp = {
  goVersion,
  version,
  source: sourceHash(),
  binary: hashFile(binary),
  glue: hashFile(glue),
  compressed: hashFile(compressed),
}
writeFileSync(temp('wasm.json'), JSON.stringify(stamp) + '\n')
for (const name of ['axis.wasm', 'axis.wasm.br', 'wasm_exec.js', 'wasm.json']) {
  renameSync(temp(name), join(dir, name))
}
console.log('Genshin Axis WASM', stamp.binary, bytes.length, 'bytes, Brotli', br.length, 'bytes')

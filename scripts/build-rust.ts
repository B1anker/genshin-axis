// Phase 0 Rust prototype build: native CLI and, when the wasm target is
// installed, the browser module. Artifacts land in .engine alongside Axis.
import { execFileSync } from 'node:child_process'
import { rustSourceHash } from './rust-build.ts'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { engineDir, hashFile } from '../lib/node/axis.ts'

const root = join(import.meta.dir, '..')
const rustDir = join(root, 'rust')
const dir = engineDir()
mkdirSync(dir, { recursive: true })

const env = { ...process.env }
const version = 'rust-prototype'

// `start:wasm:rust` passes --require-wasm: install the target if needed and
// fail early instead of skipping the WASM artifact and crashing the server.
const requireWasm = process.argv.includes('--require-wasm')
const nativeOnly = process.argv.includes('--native-only')
const hasWasmTarget = () => {
  if (nativeOnly) return false
  try {
    return execFileSync('rustup', ['target', 'list', '--installed'], { encoding: 'utf8' }).includes(
      'wasm32-unknown-unknown',
    )
  } catch {
    return false
  }
}
let wasmTarget = hasWasmTarget()
if (!wasmTarget && requireWasm) {
  console.log('$ rustup target add wasm32-unknown-unknown')
  try {
    execFileSync('rustup', ['target', 'add', 'wasm32-unknown-unknown'], { stdio: 'inherit' })
  } catch {}
  wasmTarget = hasWasmTarget()
  if (!wasmTarget)
    throw Error('wasm32-unknown-unknown not installed; run `rustup target add wasm32-unknown-unknown` and retry')
}

console.log('$ cargo build --release -p axis-cli')
execFileSync('cargo', ['build', '--release', '-p', 'axis-cli'], { cwd: rustDir, env, stdio: 'inherit' })
const exe = process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust'
const built = join(rustDir, 'target', 'release', exe)
const target = join(dir, exe)
copyFileSync(built, target)
const stamp = {
  version,
  platform: process.platform,
  arch: process.arch,
  source: rustSourceHash(),
  binary: hashFile(target),
}
writeFileSync(join(dir, 'rust-build.json'), JSON.stringify(stamp) + '\n')
console.log('Axis Rust prototype', stamp.binary, statSync(target).size, 'bytes')

if (!wasmTarget) {
  console.log('wasm32-unknown-unknown not installed; skipped axis-rust.wasm')
} else {
  console.log('$ cargo build --release --target wasm32-unknown-unknown -p axis-wasm')
  execFileSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'axis-wasm'], {
    cwd: rustDir,
    env,
    stdio: 'inherit',
  })
  const wasmSrc = join(rustDir, 'target', 'wasm32-unknown-unknown', 'release', 'axis_wasm.wasm')
  const wasm = join(dir, 'axis-rust.wasm')
  copyFileSync(wasmSrc, wasm)
  const bytes = readFileSync(wasm)
  const br6 = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
  const br11 = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
  writeFileSync(join(dir, 'axis-rust.wasm.br'), br6)
  if (!existsSync(wasm)) throw Error('missing wasm')
  const wasmStamp = {
    version,
    platform: process.platform,
    source: stamp.source,
    binary: hashFile(wasm),
    compressed: hashFile(join(dir, 'axis-rust.wasm.br')),
  }
  writeFileSync(join(dir, 'rust-wasm.json'), JSON.stringify(wasmStamp) + '\n')
  console.log(
    'Axis Rust WASM',
    wasmStamp.binary,
    bytes.length,
    'bytes, Brotli 6',
    br6.length,
    'bytes, Brotli 11',
    br11.length,
    'bytes',
  )
}

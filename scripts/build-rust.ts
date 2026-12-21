// Phase 0 Rust prototype build: native CLI and, when the wasm target is
// installed, the browser module. Artifacts land in .engine alongside Axis.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { engineDir } from '../lib/axis.ts'

const root = join(import.meta.dir, '..')
const rustDir = join(root, 'rust')
const dir = engineDir()
mkdirSync(dir, { recursive: true })

function hashFile(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function sourceHash() {
  const hash = createHash('sha256')
  const files: string[] = []
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (['target', 'dist'].includes(entry.name)) continue
      const full = join(d, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (
        /\.(rs|toml|json)$/.test(entry.name) &&
        !full.includes('axis-data/data/') &&
        !full.endsWith('Cargo.lock')
      ) {
        files.push(full)
      }
    }
  }
  walk(rustDir)
  for (const file of files.sort()) {
    hash
      .update(file.slice(rustDir.length + 1))
      .update('\0')
      .update(hashFile(file))
  }
  return hash.digest('hex')
}

const env = { ...process.env }
const version = 'rust-prototype'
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
  source: sourceHash(),
  binary: hashFile(target),
}
writeFileSync(join(dir, 'rust-build.json'), JSON.stringify(stamp) + '\n')
console.log('Axis Rust prototype', stamp.binary, statSync(target).size, 'bytes')

let wasmTarget = false
try {
  wasmTarget = execFileSync('rustup', ['target', 'list', '--installed'], { encoding: 'utf8' }).includes(
    'wasm32-unknown-unknown',
  )
} catch {}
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

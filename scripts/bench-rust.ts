// Phase 0 measurements: native batch/replay wall time and WASM sizes/speed.
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'

const root = resolve(import.meta.dir, '..')
const input = join(root, 'docs/engine/inputs/01.txt')
const dir = engineDir()
const rust = join(dir, process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
const go = axisExecutable()
for (const bin of [go, rust])
  if (!existsSync(bin)) throw Error(`missing ${bin}; run bun run build:engine and bun run build:rust`)

function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}
function timeNative(bin: string, mode: string) {
  const times: number[] = []
  for (let i = 0; i < 5; i++) {
    const work = mkdtempSync(join(tmpdir(), 'axis-bench-'))
    try {
      copyFileSync(input, join(work, 'team.txt'))
      const t0 = performance.now()
      execFileSync(bin, [mode, '1'], { cwd: work, timeout: 120000 })
      if (i > 0) times.push(performance.now() - t0)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }
  return median(times)
}
function sizeLine(path: string) {
  if (!existsSync(path)) return null
  const b = readFileSync(path)
  const br6 = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }).length
  const br11 = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
  return { raw: statSync(path).size, br6, br11 }
}
function nodeBench(kind: string, mode: string) {
  try {
    const out = execFileSync(process.execPath, [join(root, 'scripts/bench-wasm.mjs'), kind, input, mode, '1'], {
      encoding: 'utf8',
      timeout: 180000,
    })
    return JSON.parse(out.trim().split('\n').pop()!)
  } catch (e: any) {
    return {
      error: String(e.stderr || e.message)
        .trim()
        .slice(0, 200),
    }
  }
}

const result: any = { input: 'docs/engine/inputs/01.txt', iterations: 160 }
result.native = {
  goBatchMs: timeNative(go, 'batch'),
  rustBatchMs: timeNative(rust, 'batch'),
  goReplayMs: timeNative(go, 'replay'),
  rustReplayMs: timeNative(rust, 'replay'),
}
result.wasmSizes = {
  go: sizeLine(join(dir, 'axis.wasm')),
  rust: sizeLine(join(dir, 'axis-rust.wasm')),
}
result.wasmSpeed = {
  goBatch: nodeBench('go', 'batch'),
  rustBatch: nodeBench('rust', 'batch'),
  goReplay: nodeBench('go', 'replay'),
  rustReplay: nodeBench('rust', 'replay'),
}
writeFileSync(join(dir, 'rust-bench.json'), JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(result, null, 2))

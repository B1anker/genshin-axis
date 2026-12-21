// Node benchmark for the prototype Rust WASM and the existing Go WASM.
// Usage: node scripts/bench-wasm.mjs rust|go docs/engine/inputs/01.txt [batch|replay] [seed]
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import vm from 'node:vm'

const root = join(import.meta.dir, '..')
const engine = join(root, '.engine')
const kind = process.argv[2] || 'rust'
const input = process.argv[3] || join(root, 'docs/engine/inputs/01.txt')
const mode = process.argv[4] || 'batch'
const seed = process.argv[5] || '1'
const cfg = readFileSync(input, 'utf8')
const enc = new TextEncoder()
const dec = new TextDecoder()

let call
if (kind === 'rust') {
  const bytes = readFileSync(join(engine, 'axis-rust.wasm'))
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const ex = instance.exports
  call = (m, c, s) => {
    const mb = enc.encode(m)
    const cb = enc.encode(c)
    const mp = ex.axis_alloc(mb.length)
    const cp = ex.axis_alloc(cb.length)
    new Uint8Array(ex.memory.buffer, mp, mb.length).set(mb)
    new Uint8Array(ex.memory.buffer, cp, cb.length).set(cb)
    const code = ex.axis_run(mp, mb.length, cp, cb.length, BigInt(s))
    const ptr = ex.axis_result_ptr()
    const len = ex.axis_result_len()
    const out = dec.decode(new Uint8Array(ex.memory.buffer, ptr, len))
    ex.axis_free(mp, mb.length)
    ex.axis_free(cp, cb.length)
    ex.axis_result_free()
    if (code !== 0) throw Error(out)
    return out
  }
} else {
  globalThis.require = createRequire(import.meta.url)
  ;(0, eval)(readFileSync(join(engine, 'wasm_exec.js'), 'utf8'))
  const go = new globalThis.Go()
  const bytes = readFileSync(join(engine, 'axis.wasm'))
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject)
  go.run(instance)
  while (!globalThis.axisRun) await new Promise((r) => setTimeout(r, 5))
  call = (m, c, s) => {
    const out = m === 'version' ? globalThis.axisRun('version') : globalThis.axisRun(m, c, s)
    const parsed = JSON.parse(out)
    if (parsed.error) throw Error(parsed.error)
    return out
  }
}

call('version', '', seed)
const times = []
let stats
for (let i = 0; i < 4; i++) {
  const t0 = performance.now()
  const out = call(mode, cfg, seed)
  const parsed = JSON.parse(out)
  const ms = performance.now() - t0
  if (i > 0) times.push(ms)
  if (mode === 'batch') stats = { mean: parsed.statistics?.dps?.mean, sd: parsed.statistics?.dps?.sd }
  else stats = { dps: parsed.dps, total_damage: parsed.total_damage, frames: parsed.frames }
}
times.sort((a, b) => a - b)
console.log(JSON.stringify({ kind, mode, medianMs: times[Math.floor(times.length / 2)], times, stats }))
process.exit(0)

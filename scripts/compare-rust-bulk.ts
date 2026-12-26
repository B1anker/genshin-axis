// Replay many fixtures on Go Axis and the Rust engine side by side and diff the traces.
// --check-rust validates native Rust against WASM and reports Go differences separately.
// Usage: bun scripts/compare-rust-bulk.ts [--seeds 1,2] [--jobs 4] [--no-meta] <file|dir>...
// Prints one line per failing fixture and exits 1 when any differs. For the full gate on one
// fixture (panel, batch, formula audit) use compare-rust.ts.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { cpus } from 'node:os'
import { basename, join } from 'node:path'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import { parseSeeds, replay, replayField } from './rust-replay.ts'

import { checkRust, rustWasm } from './rust-validation.ts'
const args = process.argv.slice(2)
const take = (name: string) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 && args.splice(i, 1).length > 0
}
const seeds = parseSeeds(take('--seeds') ?? '1')
const jobs = Number(take('--jobs') ?? cpus().length)
const wasm = flag('--check-rust') ? rustWasm() : null
const meta = !flag('--no-meta')
const files = args.flatMap((p) =>
  statSync(p).isDirectory()
    ? readdirSync(p)
        .filter((f) => f.endsWith('.txt'))
        .map((f) => join(p, f))
    : [p],
)
const goBin = axisExecutable()
if (!files.length || !Number.isSafeInteger(jobs) || jobs <= 0) throw Error('Expected fixtures and positive --jobs')
const rustExe = process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust'
const rustBin = process.env.AXIS_RUST_BIN ?? join(engineDir(), rustExe)
if (!existsSync(rustBin)) throw new Error(`missing ${rustBin}; run bun run build:rust`)

const near = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-7 || Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b))
function diff(a: any, b: any, path: string): string | undefined {
  if (typeof a === 'number' && typeof b === 'number') return near(a, b) ? undefined : `${path}: ${a} != ${b}`
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const d = diff(a[i], b[i], `${path}[${i}]`)
      if (d) return d
    }
    return a.length === b.length ? undefined : `${path}: length ${a.length} != ${b.length}`
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a) || !(k in b)) return `${path}.${k}: only in ${k in a ? 'Go' : 'Rust'}`
      const d = diff(a[k], b[k], `${path}.${k}`)
      if (d) return d
    }
    return undefined
  }
  return a === b ? undefined : `${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`
}

const logs = (t: any, event: string) =>
  (t.logs ?? [])
    .filter((e: any) => e.event === event)
    .map((e: any) => ({ frame: e.frame, char: e.char_index, msg: e.msg, ...e.logs }))
const damage = (t: any) =>
  logs(t, 'damage')
    .filter((r: any) => r.target > 0)
    .map(({ frame, char, msg, target, ele, amp, cata, crit, damage }: any) => ({
      at: `${frame} ${char} ${msg}`,
      target,
      ele,
      amp,
      cata,
      crit,
      damage,
    }))

function check(go: any, ru: any): string | undefined {
  const hits = damage(go)
  const d =
    diff(hits, damage(ru), 'hits') ??
    diff(logs(go, 'energy'), logs(ru, 'energy'), 'energy') ??
    diff(logs(go, 'cooldown'), logs(ru, 'cooldown'), 'cooldown')
  if (d) return d
  const keys = ['frames', 'initial_character', 'character_details', 'target_details', 'active', 'total_damage', 'dps']
  if (meta) keys.push('auras', 'enemies', 'decisions', 'statMods', 'players', 'bursts')
  for (const k of keys) {
    const m = diff(replayField(go, k), replayField(ru, k), k)
    if (m) return m
  }
}

let goDiffs = 0
let failed = 0
let next = 0
const work = files.flatMap((file) => seeds.map((seed) => ({ file, seed })))
await Promise.all(
  Array.from({ length: jobs }, async () => {
    while (next < work.length) {
      const { file, seed } = work[next++]
      const config = readFileSync(file, 'utf8')
      const go = await replay(goBin, config, seed)
      const ru = await replay(rustBin, config, seed)
      const d =
        go.kind !== 'ok'
          ? `Go ${go.kind}: ${go.reason}`
          : ru.kind !== 'ok'
            ? `Rust ${ru.kind}: ${ru.reason}`
            : check(go.trace, ru.trace)
      if (wasm && go.kind === 'ok' && ru.kind === 'ok') {
        try {
          checkRust(wasm, config, seed, ru, check)
        } catch (error) {
          failed++
          console.log(`FAIL ${basename(file)} seed ${seed}: ${error.message}`)
        }
        if (d) {
          goDiffs++
          console.error(`GO DIFF ${basename(file)} seed ${seed}: ${d.slice(0, 400)}`)
        }
      } else if (d) {
        failed++
        console.log(`FAIL ${basename(file, '.txt')} seed ${seed}: ${d.slice(0, 400)}`)
      }
    }
  }),
)
if (wasm) console.error(`Go differences: ${goDiffs}/${work.length}`)
console.log(`${work.length - failed}/${work.length} ${wasm ? 'Rust replays validated' : 'replays match'}`)
process.exit(failed ? 1 : 0)

// Replay many fixtures on Go Axis and the Rust engine side by side and diff the traces.
// Usage: bun scripts/compare-rust-bulk.ts [--seeds 1,2] [--jobs 4] [--no-meta] <file|dir>...
// Prints one line per failing fixture and exits 1 when any differs. For the full gate on one
// fixture (panel, batch, formula audit) use compare-rust.ts.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { axisExecutable, engineDir } from '../lib/axis.ts'

const exec = promisify(execFile)
const args = process.argv.slice(2)
const take = (name: string) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 && args.splice(i, 1).length > 0
}
const seeds = (take('--seeds') ?? '1').split(',').map(Number)
const jobs = Number(take('--jobs') ?? cpus().length)
const meta = !flag('--no-meta')
const files = args.flatMap((p) =>
  statSync(p).isDirectory()
    ? readdirSync(p)
        .filter((f) => f.endsWith('.txt'))
        .map((f) => join(p, f))
    : [p],
)
const goBin = axisExecutable()
const rustBin = process.env.AXIS_RUST_BIN ?? join(engineDir(), 'axis-rust')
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

async function replay(bin: string, config: string, seed: number) {
  const dir = await mkdtemp(join(tmpdir(), 'axis-bulk-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    await exec(bin, ['replay', String(seed)], { cwd: dir, timeout: 120000, maxBuffer: 64 * 1024 * 1024 })
    return JSON.parse(await readFile(join(dir, 'trace.json'), 'utf8'))
  } catch (e: any) {
    return {
      error: String(e.stderr || e.stdout || e.message)
        .trim()
        .split('\n')
        .slice(-3)
        .join(' | '),
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function check(go: any, ru: any): string | undefined {
  if (go.error || ru.error) return go.error ? `Go: ${go.error}` : `Rust: ${ru.error}`
  const hits = damage(go)
  const d =
    diff(hits, damage(ru), 'hits') ??
    diff(logs(go, 'energy'), logs(ru, 'energy'), 'energy') ??
    diff(logs(go, 'cooldown'), logs(ru, 'cooldown'), 'cooldown')
  if (d) return d
  const keys = ['frames', 'initial_character', 'character_details', 'target_details', 'active', 'total_damage', 'dps']
  if (meta) keys.push('auras', 'enemies', 'decisions', 'statMods', 'players', 'bursts')
  for (const k of keys) {
    const m = diff(go[k], ru[k], k)
    if (m) return m
  }
}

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
      const d = check(go, ru)
      if (d) {
        failed++
        console.log(`FAIL ${basename(file, '.txt')} seed ${seed}: ${d.slice(0, 400)}`)
      }
    }
  }),
)
console.log(`${work.length - failed}/${work.length} replays match`)
process.exit(failed ? 1 : 0)

// Default: strict Go comparison. With --check-rust, native/WASM parity and
// independent formula checks gate the run. Report every differing Go stream.
// Compares panel, replay traces/damage logs and batch summaries for fixed seeds.
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import { effectWindows } from '../lib/effects.ts'
import { rustWasm, sample, validatedSample } from './rust-validation.ts'
import { parsePartyFromConfig } from './compare-engines.ts'
import { compareHitLogs, parseSeeds, replayField } from './rust-replay.ts'

const exec = promisify(execFile)
const root = resolve(import.meta.dir, '..')
const args = process.argv.slice(2)
const inputPath = args.includes('--input') ? args[args.indexOf('--input') + 1] : join(root, 'docs/engine/inputs/01.txt')
const seeds = parseSeeds(args.includes('--seeds') ? args[args.indexOf('--seeds') + 1] : '1,2,3,42,160')
const wasm = args.includes('--check-rust') ? rustWasm() : null
const skipBatch = args.includes('--skip-batch')
const skipReplayMetadata = args.includes('--skip-replay-metadata')
const allow = args.includes('--max-rel') ? Number(args[args.indexOf('--max-rel') + 1]) : 1e-9
const goBin = axisExecutable()
const rustBin = process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust'
// --rust-bin points the gate at a specific build (e.g. a separate cargo target dir)
const rustPath = args.includes('--rust-bin')
  ? resolve(args[args.indexOf('--rust-bin') + 1])
  : (process.env.AXIS_RUST_BIN ?? join(engineDir(), rustBin))
const config = await readFile(inputPath, 'utf8')
const effectTeam = args.includes('--check-effects') ? parsePartyFromConfig(config) : null
if (effectTeam && !effectTeam.length) throw Error('Cannot check timeline effects without party metadata')
const maxFailures: string[] = []

class Mismatch extends Error {}
function closer(a: number, b: number) {
  const diff = Math.abs(a - b)
  return diff <= 1e-7 || diff <= allow * Math.max(1, Math.abs(a), Math.abs(b))
}
let maxDiff = 0
function compare(label: string, a: any, b: any, path = '') {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isInteger(a) && Number.isInteger(b) && !label.startsWith('logs')) {
      if (a !== b) throw new Mismatch(`${path}: ${a} != ${b}`)
      return
    }
    if (!closer(a, b)) throw new Mismatch(`${path}: ${a} != ${b}`)
    const d = Math.abs(a - b)
    if (d > maxDiff) maxDiff = d
    return
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) throw new Mismatch(`${path}: length ${a.length} != ${b.length}`)
    for (let i = 0; i < a.length; i++) compare(label, a[i], b[i], `${path}[${i}]`)
    return
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of keys) {
      if (!(k in a) || !(k in b)) throw new Mismatch(`${path}.${k}: missing on one side`)
      compare(label, a[k], b[k], `${path}.${k}`)
    }
    return
  }
  if (a !== b) throw new Mismatch(`${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`)
}

async function run(
  bin: string,
  mode: string,
  seed?: number,
  outputFile = mode === 'replay' ? 'trace.json' : 'out.json',
) {
  const dir = await mkdtemp(join(tmpdir(), 'axis-rust-diff-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    const cli = mode === 'version' ? ['version'] : seed == null ? [mode] : [mode, String(seed)]
    const { stdout } = await exec(bin, cli, { cwd: dir, timeout: 120000, maxBuffer: 16 * 1024 * 1024 })
    if (mode === 'version') return JSON.parse(stdout)
    return JSON.parse(await readFile(join(dir, outputFile), 'utf8'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// Run the exact same projections for both references. Only a numerical
// or structural Go mismatch can be advisory, never a failed execution.
function references(go: any, mode: string, seed = 1) {
  const refs = [{ result: go, advisory: !!wasm }]
  if (wasm) refs.push({ result: wasm(mode, config, BigInt(seed)), advisory: false })
  return refs.map(({ result, advisory }) => ({
    result,
    advisory,
    check(label: string, a: any, b: any, path: string) {
      try {
        compare(label, a, b, path)
      } catch (error) {
        if (!advisory || !(error instanceof Mismatch)) throw error
        console.error(`GO DIFF ${inputPath} ${error.message}`)
      }
    },
  }))
}

function cooldownRows(trace: any) {
  return (trace.logs ?? [])
    .filter((e: any) => e.event === 'cooldown')
    .map((e: any) => ({ frame: e.frame, char_index: e.char_index, msg: e.msg, logs: e.logs }))
}

function energyRows(trace: any) {
  return (trace.logs ?? [])
    .filter((e: any) => e.event === 'energy')
    .map((e: any) => ({ frame: e.frame, char_index: e.char_index, msg: e.msg, ...e.logs }))
}

function timelineEffects(trace: any) {
  // Go may enumerate simultaneous resistance debuffs in any order. Retain the
  // full interval, source, recipient, target, description and duplicate rows.
  return effectWindows(trace, effectTeam, trace.frames).sort(
    (a, b) =>
      a.start - b.start ||
      a.key.localeCompare(b.key) ||
      a.source - b.source ||
      a.recipient - b.recipient ||
      a.target - b.target ||
      a.end - b.end,
  )
}

function damageRows(trace: any) {
  return (trace.logs ?? [])
    .filter(
      (e: any) =>
        e.event === 'damage' &&
        e.logs?.target > 0 &&
        !('damage_pre_shield' in e.logs) &&
        Number.isFinite(e.logs.damage),
    )
    .map((e: any) => ({
      frame: e.frame,
      source_frame: e.logs.source_frame,
      char_index: e.char_index,
      msg: e.msg,
      target: e.logs.target,
      ele: e.logs.ele,
      amp: e.logs.amp ?? '',
      crit: !!e.logs.crit,
      actual_damage: e.logs.actual_damage,
    }))
}

for (const [label, fn] of [
  [
    'version',
    async () => {
      const go = await run(goBin, 'version')
      const ru = await run(rustPath, 'version')
      for (const { result, check } of references(go, 'version'))
        check('version', result.capabilities, ru.capabilities, 'version.capabilities')
      if (!ru.version) throw new Mismatch('version missing')
    },
  ],
  [
    'panel',
    async () => {
      const go = await run(goBin, 'panel')
      const ru = await run(rustPath, 'panel')
      for (const { result, check } of references(go, 'panel')) {
        check('panel', result.character_details, ru.character_details, 'panel.character_details')
        check('panel', result.target_details, ru.target_details, 'panel.target_details')
      }
    },
  ],
] as const) {
  try {
    await fn()
    console.log('PASS', label)
  } catch (e: any) {
    maxFailures.push(`${label}: ${e.message}`)
    console.log('FAIL', label, e.message)
  }
}

for (const seed of seeds) {
  try {
    const go = await run(goBin, 'replay', seed)
    const ru = await run(rustPath, 'replay', seed)
    if (String(ru.seed) !== String(seed)) throw new Mismatch(`expected seed ${seed}, got ${ru.seed}`)
    const rh = damageRows(ru)
    if (!rh.length) throw new Mismatch('Rust replay has no damage logs')
    const rsample = validatedSample(ru)
    const replayKeys = [
      'frames',
      'initial_character',
      'character_details',
      'target_details',
      'active',
      'total_damage',
      'dps',
    ]
    if (!skipReplayMetadata) {
      replayKeys.push('auras', 'enemies', 'decisions', 'statMods', 'players', 'bursts')
    }
    const windows = effectTeam ? timelineEffects(ru) : null
    for (const { result, check, advisory } of references(go, 'replay', seed)) {
      if (String(result.seed) !== String(seed)) throw new Mismatch(`expected seed ${seed}, got ${result.seed}`)
      if (wasm && !advisory) {
        const mismatch = compareHitLogs(ru, result)
        if (mismatch) throw new Mismatch(mismatch)
      }
      const hits = damageRows(result)
      if (!hits.length) throw new Mismatch('reference has no damage logs')
      check('logs', hits, rh, `replay[${seed}].hits`)
      for (const key of replayKeys)
        check('replay', replayField(result, key), replayField(ru, key), `replay[${seed}].${key}`)
      const observed = wasm && !advisory ? validatedSample(result) : sample(result)
      check('sample', observed.actions, rsample.actions, `replay[${seed}].sample.actions`)
      check('sample', observed.hits, rsample.hits, `replay[${seed}].sample.hits`)
      if (windows) check('effects', timelineEffects(result), windows, `replay[${seed}].effectWindows`)
      check('logs', energyRows(result), energyRows(ru), `replay[${seed}].energyLogs`)
      check('logs', cooldownRows(result), cooldownRows(ru), `replay[${seed}].cooldownLogs`)
    }
    if (windows) console.log(`PASS effects seed ${seed}: ${windows.length} windows`)
    console.log(
      `PASS replay seed ${seed}: ${rh.length} hits, total ${ru.total_damage.toFixed(6)}, sample/formula/energy OK`,
    )
  } catch (e: any) {
    maxFailures.push(`replay ${seed}: ${e.message}`)
    console.log(`FAIL replay seed ${seed}: ${e.message}`)
  }
}

if (!skipBatch) {
  try {
    const go = await run(goBin, 'batch', 1)
    const ru = await run(rustPath, 'batch', 1)
    const keys = [
      'iterations',
      'duration',
      'total_damage',
      'dps',
      'character_dps',
      'field_time',
      'source_dps',
      'source_damage_instances',
      'source_reactions',
      'character_actions',
      'total_source_energy',
      'end_stats',
      'failed_actions',
      'warnings',
      'damage_buckets',
    ]
    for (const { result, check } of references(go, 'batch')) {
      for (const key of keys) check('batch', result.statistics[key], ru.statistics[key], `batch.statistics.${key}`)
      check('batch', result.character_details, ru.character_details, 'batch.character_details')
      check('batch', result.target_details, ru.target_details, 'batch.target_details')
    }
    console.log(
      `PASS batch (${ru.statistics.iterations} iterations): mean DPS ${ru.statistics.dps.mean.toFixed(6)} sd ${ru.statistics.dps.sd.toFixed(6)}`,
    )
  } catch (e: any) {
    maxFailures.push(`batch: ${e.message}`)
    console.log('FAIL batch:', e.message)
  }
}

console.log(`max numeric difference: ${maxDiff}`)
if (maxFailures.length) {
  console.error(`${maxFailures.length} comparison(s) failed for ${inputPath}\n${maxFailures.slice(0, 5).join('\n')}`)
  process.exit(1)
}
console.log(wasm ? 'Rust native/WASM validation passed for' : 'Rust prototype matches Go Axis for', inputPath)

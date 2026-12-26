// Rust validation is independent of Go parity. Compare the two shipping
// targets, reconcile damage applied to enemies and recalculate each hit.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineDir, hashFile } from '../lib/node/axis.ts'
import { verifiedRust } from './rust-build.ts'
import { parseSample } from '../lib/sample.ts'
import { damageFormula } from '../shared/combat/hit-formula.ts'
import { compareCombat, compareHitLogs, replayError, type Replay } from './rust-replay.ts'

export function bindRust(instance: WebAssembly.Instance) {
  const ex = instance.exports as any
  const enc = new TextEncoder()
  const dec = new TextDecoder()
  return (mode: string, cfg = '', seed = 1n) => {
    const mb = enc.encode(mode)
    const cb = enc.encode(cfg)
    const mp = ex.axis_alloc(mb.length)
    const cp = ex.axis_alloc(cb.length)
    new Uint8Array(ex.memory.buffer, mp, mb.length).set(mb)
    new Uint8Array(ex.memory.buffer, cp, cb.length).set(cb)
    const code = ex.axis_run(mp, mb.length, cp, cb.length, seed)
    const out = dec.decode(new Uint8Array(ex.memory.buffer, ex.axis_result_ptr(), ex.axis_result_len()))
    ex.axis_free(mp, mb.length)
    ex.axis_free(cp, cb.length)
    ex.axis_result_free()
    if (code !== 0) throw Object.assign(new Error(out), { code })
    return JSON.parse(out)
  }
}

export function rustWasm() {
  const dir = engineDir()
  const path = join(dir, 'axis-rust.wasm')
  const stamp = JSON.parse(readFileSync(join(dir, 'rust-wasm.json'), 'utf8'))
  const native = verifiedRust(dir)
  if (!stamp.source || stamp.source !== native.source || hashFile(path) !== stamp.binary)
    throw Error('Rust WASM build mismatch. Run bun run build:rust')
  return bindRust(new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path)), {}))
}

function teamFromDetails(trace: any) {
  return (trace.character_details ?? []).map((c: any) => ({
    id: c.name,
    name: c.name,
    element: c.element,
    level: c.level,
    maxLevel: c.max_level,
    cons: c.cons ?? 0,
    weapon: c.weapon?.name ?? c.weapon?.key ?? c.weapon,
    refine: c.weapon?.refine,
    weaponLevel: c.weapon?.level,
    sets: Object.keys(c.sets ?? {}),
  }))
}

export function sample(trace: any) {
  return parseSample(trace, teamFromDetails(trace))
}

export function validatedSample(trace: any) {
  if (
    !Array.isArray(trace.logs) ||
    !trace.logs.length ||
    !Number.isFinite(trace.frames) ||
    trace.frames <= 0 ||
    !Number.isFinite(trace.dps) ||
    !Array.isArray(trace.active)
  )
    throw Error('invalid replay')
  let total = 0,
    hits = 0
  for (const e of trace.logs) {
    if (e.event !== 'damage' || !(e.logs?.target > 0)) continue
    if (!Number.isFinite(e.logs.damage) || e.logs.damage < 0) throw Error('invalid hit damage at frame ' + e.frame)
    if (!('damage_pre_shield' in e.logs)) hits++
    const actual = e.logs.actual_damage
    if (!Number.isFinite(actual) || actual < 0) throw Error('invalid enemy damage at frame ' + e.frame)
    total += actual
  }
  if (!Number.isFinite(trace.total_damage) || Math.abs(total - trace.total_damage) > 1e-6)
    throw Error('enemy damage sum ' + total + ' != ' + trace.total_damage)
  if (Math.abs((trace.total_damage * 60) / trace.frames - trace.dps) > 1e-6) throw Error('invalid dps')
  const names = teamFromDetails(trace).map((c) => c.name)
  const result = sample(trace)
  if (result.hits.length !== hits || (!hits && total > 0)) throw Error('missing damage logs')
  for (const [i, hit] of result.hits.entries()) {
    const formula = damageFormula(hit, names)
    if (formula.status !== 'match' || !Number.isFinite(formula.delta) || Math.abs(formula.delta) >= 1e-6)
      throw Error(
        `formula[${i}] ${hit.ability}: ${formula.status}, delta ${formula.delta}, ${formula.limits.join(' ')}`,
      )
  }
  return result
}

// Rejecting a valid input, accepting an invalid one, or changing the reason
// must still fail even when both CLIs agree.
export function checkRust(
  wasm: ReturnType<typeof bindRust>,
  config: string,
  seed: number,
  native: Replay,
  compare = compareCombat,
) {
  let trace
  try {
    trace = wasm('replay', config, BigInt(seed))
  } catch (e) {
    const result = replayError(e.message, e.code)
    if (native.kind === 'rejected' && result.kind === 'rejected' && native.reason === result.reason) return
    throw Error('WASM replay failed: ' + e.message)
  }
  if (native.kind !== 'ok') throw Error('native Rust ' + native.kind + ': ' + native.reason)
  if (String(trace.seed) !== String(seed)) throw Error('wrong WASM seed')
  const mismatch = compare(native.trace, trace) ?? compareHitLogs(native.trace, trace)
  if (mismatch) throw Error('native Rust vs WASM: ' + mismatch)
  validatedSample(native.trace)
  validatedSample(trace)
}

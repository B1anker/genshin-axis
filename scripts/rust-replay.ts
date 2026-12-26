import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export function parseSeeds(input: string) {
  return input.split(',').map((token) => {
    if (!/^\d+$/.test(token) || !Number.isSafeInteger(Number(token))) throw Error(`Invalid replay seed: ${token}`)
    return Number(token)
  })
}

// Go iterates artifact and resonance maps in unspecified order at initialization.
// Compare each character's frame-zero intervals by key, retaining every field and
// preserving the exact order of later buffs, actions and hits.
export function replayField(trace: any, key: string) {
  const value = trace[key]
  if (key !== 'statMods' || !Array.isArray(value)) return value
  const rows = value.slice()
  for (let i = 0; i < rows.length && rows[i].start === 0; ) {
    let end = i + 1
    while (end < rows.length && rows[end].start === 0 && rows[end].index === rows[i].index) end++
    const group = rows.slice(i, end).sort((a, b) => a.key.localeCompare(b.key))
    rows.splice(i, group.length, ...group)
    i = end
  }
  return rows
}

export type Replay = { kind: 'ok'; trace: any } | { kind: 'rejected' | 'error' | 'crash'; reason: string }

// Only documented action preconditions are expected in randomly generated rotations.
// Go includes the actor in the wrapper, Rust only in the underlying error.
const actionRejections = [
  /^\w+: (?:need to use attack right before charge|unsupported action \w+|action \w+ not implemented)$/,
  /^player must use low_plunge or high_plunge while airborne$/,
  /^kinich: Cannot use Scalespiker Cannon with \d+ Nightsoul points, should be 20$/,
  /^(?:xianyun jump|(?:ifa|chasca) jump in nightsoul blessing) not implemented$/,
  /^cannot jump during skill$/,
  /^cannot use dash in lauma spirit envoy state$/,
  /^xilonen cannot charge in nightsoul blessing$/,
  /^charged attack called in skill state$/,
  /^charge called when not in melee stance$/,
]

export function replayError(raw: string, code: number): Replay {
  const reason = raw.replace(/^error encountered on \w+ executing /, 'encountered error executing ')
  const detail = reason.replace(/^encountered error executing \w+: /, '')
  if (code === 1 && actionRejections.some((pattern) => pattern.test(detail))) return { kind: 'rejected', reason }
  return { kind: 'error', reason: raw }
}

export async function replay(bin: string, config: string, seed: number): Promise<Replay> {
  const dir = await mkdtemp(join(tmpdir(), 'axis-replay-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    await exec(bin, ['replay', String(seed)], { cwd: dir, timeout: 60000, maxBuffer: 64 * 1024 * 1024 })
    const trace = JSON.parse(await readFile(join(dir, 'trace.json'), 'utf8'))
    if (
      String(trace?.seed) !== String(seed) ||
      !Array.isArray(trace.logs) ||
      !Array.isArray(trace.active) ||
      !Number.isFinite(trace.frames) ||
      trace.frames <= 0 ||
      !Number.isFinite(trace.total_damage) ||
      !Number.isFinite(trace.dps)
    ) {
      return { kind: 'error', reason: 'invalid replay or wrong seed' }
    }
    return { kind: 'ok', trace }
  } catch (e: any) {
    const raw = String(e.stderr || e.stdout || e.message).trim() || e.message
    if (e.killed) return { kind: 'error', reason: `replay killed or timed out: ${raw}` }
    if (e.signal || /panic|runtime\/debug\.Stack|fatal error|stack overflow/i.test(raw)) {
      return { kind: 'crash', reason: e.signal ? `${e.signal}: ${raw}` : raw }
    }
    return replayError(raw, e.code)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const near = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-6 || Math.abs(a - b) <= 1e-8 * Math.max(Math.abs(a), Math.abs(b))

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
      if (!(k in a) || !(k in b)) return `${path}.${k}: missing on ${k in a ? 'right' : 'left'}`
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

export function compareCombat(go: any, ru: any): string | undefined {
  const d =
    diff(damage(go), damage(ru), 'hits') ??
    diff(logs(go, 'energy'), logs(ru, 'energy'), 'energy') ??
    diff(logs(go, 'cooldown'), logs(ru, 'cooldown'), 'cooldown')
  if (d) return d
  for (const k of ['frames', 'total_damage', 'dps', 'active']) {
    const m = diff(go[k], ru[k], k)
    if (m) return m
  }
}

// Compare every raw damage and calculation field, including source frame,
// hit identity, pre-crit inputs and applied damage, in emission order.
export function compareHitLogs(native: any, wasm: any) {
  const hits = (trace: any) => trace.logs.filter((e) => e.event === 'damage' || e.event === 'calc')
  return diff(hits(native), hits(wasm), 'hitLogs')
}

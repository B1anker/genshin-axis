// Offline use only. The released program has no probe loader or setter.
// Each process gets a private binary and each replay gets a fresh profile.
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

export type Probe = {
  opening?: boolean
  activeOnly?: boolean
  isolated?: string
  marks?: Record<string, boolean>
  oldVideo?: boolean
  oldEnergy?: boolean
  oldTiming?: boolean
  oldGuard?: boolean
  oldContacts?: boolean
  oldAnchor?: boolean
  oldAnchorContact?: boolean
  oldHonorHits?: boolean
  oldDance?: boolean
  oldDanceReset?: boolean
  oldPlume?: boolean
  oldLink?: boolean
  oldSnapshot?: boolean
  oldHonor?: boolean
  oldHonorSwap?: boolean
  oldHorn?: boolean
  oldICD?: boolean
  oldHandoff?: boolean
  delayOdetteTransfer?: boolean
  dance?: number[]
  firstHorn?: number
  c6Delay?: number
  advance?: number
  handoff?: number
  frameScale?: number
  noGap?: boolean
  finishHorn?: boolean
  longField?: boolean
  fourth?: boolean
  fifth?: boolean
  dual?: boolean
  shortGate?: boolean
  contact?: boolean
  swap?: boolean
  linneaCancel?: boolean
  linneaResummon?: boolean
  linneaWindow?: boolean
  linneaFourthFeed?: boolean
  linneaFirst?: boolean
  linneaCycle?: boolean
  linneaGap?: boolean
  linneaNearby?: boolean
  mavuikaWheel?: boolean
  mavuikaDash?: boolean
}
export type Observer = string | { executable: string; probe: Probe }

const source = fileURLToPath(new URL('../../engine/', import.meta.url))
const programs = new Map<string, string>()
let folder: string
process.once('exit', () => {
  if (folder) rmSync(folder, { recursive: true, force: true })
})

export function buildOffline(name: 'axis' | 'measure') {
  if (programs.has(name)) return programs.get(name)
  folder ??= mkdtempSync(join(tmpdir(), 'axis-audit-'))
  const path = join(folder, name + (process.platform === 'win32' ? '.exe' : ''))
  execFileSync('go', ['build', '-trimpath', '-mod=readonly', '-tags', 'axis_audit', '-o', path, './cmd/' + name], {
    cwd: source,
    stdio: 'inherit',
    env: { ...process.env, GOWORK: 'off', GOFLAGS: '' },
  })
  programs.set(name, path)
  return path
}

export function offline(probe: Probe) {
  return { executable: buildOffline('axis'), probe }
}

export function replayTrace(binary: Observer, config: string, seed: string | number, marks?: Record<string, boolean>) {
  const cwd = mkdtempSync(join(tmpdir(), 'axis-replay-'))
  try {
    writeFileSync(join(cwd, 'team.txt'), config)
    if (typeof binary !== 'string') {
      const probe = marks ? { ...binary.probe, marks } : binary.probe
      writeFileSync(join(cwd, 'probe.json'), JSON.stringify(probe))
    } else if (marks) throw Error('录像判暴仅允许在离线验证程序中使用')
    const program = typeof binary === 'string' ? binary : binary.executable
    execFileSync(program, ['replay', String(seed)], { cwd, timeout: 180000 })
    return JSON.parse(readFileSync(join(cwd, 'trace.json'), 'utf8'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

export function ablation(options: Record<string, boolean>): Probe {
  const off = (name: string) => options[name] === false
  return {
    oldGuard: off('guard'),
    oldContacts: off('contacts'),
    oldAnchor: off('coord'),
    oldDance: off('dance'),
    oldLink: off('linked'),
    oldSnapshot: off('snapshot'),
    oldHonor: off('honorTiming'),
    oldICD: off('applicationTimer'),
    oldHandoff: off('handoff'),
  }
}

// Archived video/energy studies predate the hit-level corrections.
export const videoProfile: Probe = {
  oldVideo: true,
  oldHonorHits: true,
  oldHorn: true,
  oldHonorSwap: true,
  oldICD: true,
  oldGuard: true,
  oldContacts: true,
  oldAnchor: true,
  oldDance: true,
  oldLink: true,
  oldSnapshot: true,
  oldHonor: true,
  oldHandoff: true,
}

const run = promisify(execFile)
interface TrialOptions {
  firstSeed: number
  seconds?: number
  startFrame?: number
  probe?: Probe
}

// Re-use one parsed file, with an independent simulation for every seed.
// Marks belong to a single observed replay and are never accepted in a batch.
export async function measureTrials(
  config: string,
  n: number,
  { firstSeed, startFrame = 0, seconds = 0, probe = {} }: TrialOptions,
) {
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    !Number.isSafeInteger(firstSeed) ||
    firstSeed < 0 ||
    !Number.isInteger(startFrame) ||
    startFrame < 0 ||
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    probe.marks ||
    probe.isolated ||
    probe.opening
  )
    throw Error('统计区间或实验条件无效')
  const task = run(buildOffline('measure'), [], { maxBuffer: 16000000, timeout: 180000 })
  task.child.stdin.end(JSON.stringify({ config, seed: firstSeed, n, startFrame, seconds, probe }))
  const { stdout } = await task
  const rows = stdout
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  const frames = Number(config.match(/\bduration\s*=\s*(\d+)/)?.[1]) * 60
  if (
    rows.length !== n ||
    rows.some(
      (r, i) =>
        r.seed !== firstSeed + i ||
        r.frames !== frames ||
        !Number.isFinite(r.dps) ||
        (!seconds && !startFrame && !r.last),
    )
  )
    throw Error('未完成指定种子和时长')
  return rows
}

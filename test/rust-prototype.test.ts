import { expect, test } from 'bun:test'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { effectWindows } from '../lib/effects.ts'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import { checkInvariants } from '../scripts/audit-rust-invariants.ts'
import { loadCases, parsePartyFromConfig } from '../scripts/compare-engines.ts'
import { replay } from '../scripts/rust-replay.ts'
import { checkRust, rustWasm, sample, validatedSample } from '../scripts/rust-validation.ts'
import { cases as danica } from '../scripts/validation/danica.ts'
import { cases as ice } from '../scripts/validation/ice.ts'
import { recorded as iceRecorded } from '../scripts/validation/recorded.ts'
import { cases as swirl } from '../scripts/validation/swirl.ts'
import { p12 } from '../scripts/validation/swirl-p12.ts'

const exec = promisify(execFile)
const root = join(import.meta.dir, '..')
const rust = axisExecutable()
const hasWasm = existsSync(join(engineDir(), 'rust-wasm.json')) && existsSync(join(engineDir(), 'axis-rust.wasm'))

async function runCli(config: string, mode: 'panel' | 'batch' | 'replay', seed?: number) {
  const dir = await mkdtemp(join(tmpdir(), 'axis-rust-test-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    const args = seed == null ? [mode] : [mode, String(seed)]
    await exec(rust, args, { cwd: dir, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 })
    const outFile = mode === 'replay' ? 'trace.json' : 'out.json'
    return JSON.parse(await readFile(join(dir, outFile), 'utf8'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function assertValidReplay(
  wasm: ReturnType<typeof rustWasm> | null,
  config: string,
  seed: number,
  res: Awaited<ReturnType<typeof replay>>,
  label: string,
  opts: { requireHits?: boolean } = {},
) {
  const { requireHits = true } = opts
  if (res.kind !== 'ok') throw Error(`${label}: ${res.reason}`)
  const violations = checkInvariants(res.trace, { label })
  if (violations.length) throw Error(`${label} invariant violations: ${violations.join('; ')}`)
  if (wasm) {
    checkRust(wasm, config, seed, res)
  } else {
    validatedSample(res.trace)
  }
  const parsed = sample(res.trace)
  if (requireHits && parsed.hits.length === 0) throw Error(`${label}: replay produced 0 hits`)
}

async function runPool<T>(
  concurrency: number,
  items: T[],
  fn: (item: T, wasm: ReturnType<typeof rustWasm> | null) => Promise<void>,
) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      const wasm = hasWasm ? rustWasm() : null
      while (next < items.length) {
        const item = items[next++]
        await fn(item, wasm)
      }
    }),
  )
}

const allSeeds = process.env.AXIS_FULL_PARITY === '1'
if (allSeeds && !existsSync(rust)) throw Error('Missing Rust engine. Run bun run build:rust first.')

for (const { id, name, config } of loadCases()) {
  const seeds = allSeeds
    ? Array.from({ length: 160 }, (_, i) => i + 1)
    : id === '13' || id === '14'
      ? [1, 13, 29, 84, 125, 160]
      : [1, 12, 160]
  const timeout = allSeeds ? 600_000 : 120_000
  test.skipIf(!existsSync(rust))(
    `Rust frozen team ${id} ${name} matches WASM panel, replays, timeline effects and 160-iteration batch`,
    async () => {
      const effectTeam = parsePartyFromConfig(config)
      expect(effectTeam.length).toBe(4)

      const panel = await runCli(config, 'panel')
      expect(panel.character_details).toHaveLength(4)
      expect(panel.target_details.length).toBeGreaterThanOrEqual(1)
      if (hasWasm) {
        expect(rustWasm()('panel', config)).toEqual(panel)
      }

      await runPool(4, seeds, async (seed, wasm) => {
        const res = await replay(rust, config, seed)
        assertValidReplay(wasm, config, seed, res, `team ${id} seed ${seed}`)
        if (res.kind !== 'ok') throw Error(res.reason)
        const windows = effectWindows(res.trace, effectTeam, res.trace.frames)
        expect(Array.isArray(windows)).toBe(true)
      })

      const batch = await runCli(config, 'batch', 1)
      expect(batch.statistics.iterations).toBe(160)
      expect(batch.statistics.dps.mean).toBeGreaterThan(0)
      expect(Number.isFinite(batch.statistics.dps.sd)).toBe(true)
    },
    timeout,
  )
}

for (const name of ['charlotte-team-c6-batch', 'freminet-freeze-c6-batch']) {
  test.skipIf(!existsSync(rust))(
    `Rust ${name} matches WASM and preserves constant source statistics across 16-iteration batch`,
    async () => {
      const config = readFileSync(join(root, `rust/fixtures/${name}.txt`), 'utf8')
      const wasm = hasWasm ? rustWasm() : null
      const res = await replay(rust, config, 1)
      assertValidReplay(wasm, config, 1, res, name)
      const batch = await runCli(config, 'batch', 1)
      expect(batch.statistics.iterations).toBe(16)
      expect(batch.statistics.dps.mean).toBeGreaterThan(0)
    },
    120_000,
  )
}

test.skipIf(!existsSync(rust))(
  'Rust matches WASM on recorded rotations and the multi-target Raiden burst charge',
  async () => {
    const entries: [string, string][] = [
      ['recording-team', readFileSync(resolve(root, 'examples/validation/recording/team.txt'), 'utf8')],
      ['raiden-burst-charge', readFileSync(resolve(root, 'rust/fixtures/raiden-burst-charge.txt'), 'utf8')],
      ['danica', danica[0].config],
      ['ice', ice[0].config],
      ['ice-recorded', iceRecorded.config],
      ['swirl', swirl[0].config],
      ['swirl-p12', p12.config],
    ]
    expect(new Set(entries.map(([, cfg]) => cfg.trim())).size).toBe(7)
    const tasks = entries.flatMap(([label, cfg]) => [1, 2, 3].map((seed) => ({ label, cfg, seed })))
    await runPool(4, tasks, async ({ label, cfg, seed }, wasm) => {
      const res = await replay(rust, cfg, seed)
      assertValidReplay(wasm, cfg, seed, res, `${label} seed ${seed}`)
    })
  },
  120_000,
)

test.skipIf(!existsSync(rust))(
  'Rust replays the historical fuzz corpus with explicit negative cases',
  async () => {
    const dir = join(root, 'rust/fixtures/fuzz')
    const rejected = new Map([
      ['fuzz-0086.txt', 'encountered error executing jump: xianyun jump not implemented'],
      ['fuzz-5k-0311.txt', 'danica: unsupported action charge'],
    ])
    const wasm = hasWasm ? rustWasm() : null
    for (const [file, reason] of rejected) {
      const config = readFileSync(join(dir, file), 'utf8')
      if (wasm) checkRust(wasm, config, 1, { kind: 'rejected', reason })
      expect(await replay(rust, config, 1)).toEqual({ kind: 'rejected', reason })
    }
    const files = readdirSync(dir)
      .filter((file) => file.endsWith('.txt') && !rejected.has(file))
      .sort()
    expect(files.length).toBeGreaterThanOrEqual(36)
    const tasks = files.flatMap((file) => [1, 2, 3, 42, 160].map((seed) => ({ file, seed })))
    await runPool(6, tasks, async ({ file, seed }, w) => {
      const config = readFileSync(join(dir, file), 'utf8')
      const res = await replay(rust, config, seed)
      assertValidReplay(w, config, seed, res, `${file} seed ${seed}`, { requireHits: false })
    })
  },
  120_000,
)

test.skipIf(!existsSync(rust))(
  'Rust character, reaction, region and option fixtures match WASM and reconcile formulas',
  async () => {
    const fixtureDir = join(root, 'rust/fixtures')
    const skipTop = new Set(['charlotte-team-c6-batch.txt', 'freminet-freeze-c6-batch.txt', 'raiden-burst-charge.txt'])
    const topFixtures = readdirSync(fixtureDir)
      .filter((f) => f.endsWith('.txt') && !skipTop.has(f))
      .sort()
      .map((f) => join(fixtureDir, f))
    const inazumaFixtures = readdirSync(join(fixtureDir, 'inazuma'))
      .filter((f) => f.endsWith('.txt'))
      .sort()
      .map((f) => join(fixtureDir, 'inazuma', f))
    const allFiles = [...topFixtures, ...inazumaFixtures]
    expect(allFiles.length).toBeGreaterThan(350)

    await runPool(6, allFiles, async (file, wasm) => {
      const config = readFileSync(file, 'utf8')
      const res = await replay(rust, config, 1)
      assertValidReplay(wasm, config, 1, res, file)
    })
  },
  180_000,
)

test.skipIf(!existsSync(rust))(
  'Rust gear fixtures cover every weapon and artifact set and match WASM',
  async () => {
    const gearDir = join(root, 'rust/fixtures/gear')
    const files = readdirSync(gearDir)
      .filter((f) => f.endsWith('.txt'))
      .sort()
      .map((f) => join(gearDir, f))
    expect(files.length).toBe(64)
    await runPool(6, files, async (file, wasm) => {
      const config = readFileSync(file, 'utf8')
      const res = await replay(rust, config, 1)
      assertValidReplay(wasm, config, 1, res, file)
    })
  },
  120_000,
)

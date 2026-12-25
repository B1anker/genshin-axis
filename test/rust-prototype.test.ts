import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { axisExecutable } from '../lib/node/axis.ts'
import { loadCases } from '../scripts/compare-engines.ts'
import { replay } from '../scripts/rust-replay.ts'
import { cases as danica } from '../scripts/validation/danica.ts'
import { cases as ice } from '../scripts/validation/ice.ts'
import { recorded as iceRecorded } from '../scripts/validation/recorded.ts'
import { cases as swirl } from '../scripts/validation/swirl.ts'
import { p12 } from '../scripts/validation/swirl-p12.ts'

const root = join(import.meta.dir, '..')
const rust = join(
  process.env.TEYVAT_ENGINE_DIR ?? join(root, '.engine'),
  process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust',
)

function compare(args: string[], timeout = 120_000) {
  const out = execFileSync('bun', ['scripts/compare-rust.ts', ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout,
  })
  if (!out.includes('Rust prototype matches Go Axis')) throw Error(out)
  return out
}

for (const name of [
  'charlotte-c0',
  'charlotte-charge-c0',
  'charlotte-hold-c0',
  'charlotte-freeze-c0',
  'charlotte-c1',
  'charlotte-c2',
  'charlotte-c3',
  'charlotte-c4',
  'charlotte-c5',
  'charlotte-c6',
  'charlotte-team-c6',
  'charlotte-multi-c6',
  'charlotte-xingqiu-c0',
  'chevreuse-solo-c0',
  'chevreuse-solo-c6',
  'chevreuse-overload-c0',
  'chevreuse-overload-c1',
  'chevreuse-overload-c2',
  'chevreuse-overload-c3',
  'chevreuse-overload-c4',
  'chevreuse-overload-c5',
  'chevreuse-overload-c6',
  'chevreuse-multi-c6',
  'chevreuse-mixed-c6',
  'chevreuse-xingqiu-c6',
  'chevreuse-no-asc-c1',
  'chevreuse-dendro-c0',
  'chevreuse-dash-c0',
  'chevreuse-team-dash-c0',
  'charlotte-xianyun-c0',
  'charlotte-xianyun-c2',
  'charlotte-xianyun-c6',
  'charlotte-xianyun-eight',
  'charlotte-xianyun-multi',
  'lynette-solo-c0',
  'lynette-solo-c1',
  'lynette-solo-c2',
  'lynette-solo-c3',
  'lynette-solo-c4',
  'lynette-solo-c5',
  'lynette-solo-c6',
  'lynette-unascended-c0',
  'lynette-hold-c6',
  'lynette-double-skill-c6',
  'lynette-guoba-c6',
  'lynette-pyro-c6',
  'lynette-hydro-c6',
  'lynette-cryo-c6',
  'lynette-electro-c6',
  'lynette-xingqiu-c6',
  'lynette-plunge-c0',
  'lynette-plunge-c6',
  'gaming-c0',
  'gaming-c1',
  'gaming-c2',
  'gaming-c3',
  'gaming-c4',
  'gaming-c5',
  'gaming-c6',
  'gaming-lowhp-c6',
  'gaming-charlotte-c6',
  'gaming-xianyun-c6',
  'gaming-vape-c6',
  'navia-solo-c0',
  'navia-solo-c1',
  'navia-solo-c2',
  'navia-solo-c3',
  'navia-solo-c4',
  'navia-solo-c5',
  'navia-solo-c6',
  'navia-crystallize-c0',
  'navia-crystallize-c1',
  'navia-crystallize-c2',
  'navia-crystallize-c3',
  'navia-crystallize-c4',
  'navia-crystallize-c5',
  'navia-crystallize-c6',
  'navia-excess-c6',
  'navia-multi-c6',
  'navia-xianyun-c6',
  'lyney-c0',
  'lyney-c1',
  'lyney-c2',
  'lyney-c3',
  'lyney-c4',
  'lyney-c5',
  'lyney-c6',
  'lyney-lowhp-c6',
  'lyney-normal-c6',
  'lyney-burst-c6',
  'lyney-multi-c6',
  'lyney-team-c6',
  'lyney-vape-c6',
  'furina-ousia-c0',
  'furina-ousia-c1',
  'furina-ousia-c2',
  'furina-ousia-c3',
  'furina-ousia-c4',
  'furina-ousia-c5',
  'furina-ousia-c6',
  'furina-team-c0',
  'furina-team-c1',
  'furina-team-c2',
  'furina-team-c3',
  'furina-team-c4',
  'furina-team-c5',
  'furina-team-c6',
  'furina-pneuma-c6',
  'furina-switch-c6',
  'furina-multi-c6',
  'furina-plunge-c6',
  'neuvillette-c0',
  'neuvillette-c1',
  'neuvillette-c2',
  'neuvillette-c3',
  'neuvillette-c4',
  'neuvillette-c5',
  'neuvillette-c6',
  'neuvillette-team-c0',
  'neuvillette-team-c1',
  'neuvillette-team-c2',
  'neuvillette-team-c3',
  'neuvillette-team-c4',
  'neuvillette-team-c5',
  'neuvillette-team-c6',
  'neuvillette-short-c6',
  'neuvillette-multi-c6',
  'emilie-solo-c0',
  'emilie-solo-c1',
  'emilie-solo-c2',
  'emilie-solo-c3',
  'emilie-solo-c4',
  'emilie-solo-c5',
  'emilie-solo-c6',
  'emilie-burning-c0',
  'emilie-burning-c1',
  'emilie-burning-c2',
  'emilie-burning-c3',
  'emilie-burning-c4',
  'emilie-burning-c5',
  'emilie-burning-c6',
  'emilie-lowasc-c0',
  'emilie-multi-c6',
  'emilie-plunge-c6',
  'neuvillette-lowasc-c0',
  'escoffier-c0',
  'escoffier-c1',
  'escoffier-c2',
  'escoffier-c3',
  'escoffier-c4',
  'escoffier-c5',
  'escoffier-c6',
  'escoffier-team-c0',
  'escoffier-team-c1',
  'escoffier-team-c2',
  'escoffier-team-c3',
  'escoffier-team-c4',
  'escoffier-team-c5',
  'escoffier-team-c6',
  'escoffier-lowasc-c0',
  'escoffier-multi-c6',
  'escoffier-plunge-c6',
  'escoffier-zero-travel-c6',
  'wriothesley-plunge-c6',
  'sigewinne-c0',
  'sigewinne-c1',
  'sigewinne-c2',
  'sigewinne-c3',
  'sigewinne-c4',
  'sigewinne-c5',
  'sigewinne-c6',
  'sigewinne-team-c0',
  'sigewinne-team-c1',
  'sigewinne-team-c2',
  'sigewinne-team-c3',
  'sigewinne-team-c4',
  'sigewinne-team-c5',
  'sigewinne-team-c6',
  'aetherhydro-c0',
  'aetherhydro-c1',
  'aetherhydro-c2',
  'aetherhydro-c3',
  'aetherhydro-c4',
  'aetherhydro-c5',
  'aetherhydro-c6',
  'aetherhydro-hold-c0',
  'aetherhydro-hold-c1',
  'aetherhydro-hold-c2',
  'aetherhydro-hold-c3',
  'aetherhydro-hold-c4',
  'aetherhydro-hold-c5',
  'aetherhydro-hold-c6',
  'luminehydro-c0',
  'luminehydro-c1',
  'luminehydro-c2',
  'luminehydro-c3',
  'luminehydro-c4',
  'luminehydro-c5',
  'luminehydro-c6',
  'luminehydro-hold-c0',
  'luminehydro-hold-c1',
  'luminehydro-hold-c2',
  'luminehydro-hold-c3',
  'luminehydro-hold-c4',
  'luminehydro-hold-c5',
  'luminehydro-hold-c6',
  'aetherhydro-droplets-c6',
  'aetherhydro-neuvillette-c6',
  'aetherhydro-fullhold-c6',
  'aetherhydro-short-c6',
  'aetherhydro-story-off-c6',
  'aetherhydro-droplet-cap-c6',
  'wriothesley-mitya-c0',
  'wriothesley-mitya-c1',
  'wriothesley-mitya-c2',
  'wriothesley-mitya-c3',
  'wriothesley-mitya-c4',
  'wriothesley-mitya-c5',
  'wriothesley-mitya-c6',
  'wriothesley-c0',
  'wriothesley-c1',
  'wriothesley-c2',
  'wriothesley-c3',
  'wriothesley-c4',
  'wriothesley-c5',
  'wriothesley-c6',
  'wriothesley-team-c0',
  'wriothesley-team-c1',
  'wriothesley-team-c2',
  'wriothesley-team-c3',
  'wriothesley-team-c4',
  'wriothesley-team-c5',
  'wriothesley-team-c6',
  'sigewinne-neuvillette-c6',
  'sigewinne-lowasc-c0',
  'wriothesley-lowasc-c0',
  'sigewinne-offfield-c6',
  'sigewinne-aim-c0',
  'sigewinne-hold1-c6',
  'sigewinne-hold2-c6',
  'wriothesley-lowhp-c6',
  'clorinde-reset-c6',
  'clorinde-c0',
  'clorinde-c1',
  'clorinde-c2',
  'clorinde-c3',
  'clorinde-c4',
  'clorinde-c5',
  'clorinde-c6',
  'clorinde-team-c0',
  'clorinde-team-c1',
  'clorinde-team-c2',
  'clorinde-team-c3',
  'clorinde-team-c4',
  'clorinde-team-c5',
  'clorinde-team-c6',
  'arlecchino-c0',
  'arlecchino-c1',
  'arlecchino-c2',
  'arlecchino-c3',
  'arlecchino-c4',
  'arlecchino-c5',
  'arlecchino-c6',
  'arlecchino-team-c0',
  'arlecchino-team-c1',
  'arlecchino-team-c2',
  'arlecchino-team-c3',
  'arlecchino-team-c4',
  'arlecchino-team-c5',
  'arlecchino-team-c6',
  'arlecchino-multi-c6',
  'arlecchino-plunge-c6',
  'arlecchino-early-c6',
  'freminet-c0',
  'freminet-c1',
  'freminet-c2',
  'freminet-c3',
  'freminet-c4',
  'freminet-c5',
  'freminet-c6',
  'freminet-freeze-c6',
  'freminet-xianyun-c0',
  'freminet-xianyun-c6',
  'freminet-xianyun-eight',
  'freminet-xianyun-multi',
]) {
  test.skipIf(!existsSync(rust))(
    `Rust ${name} matches Go on the fixed rotation`,
    () => {
      const out = compare(['--input', `rust/fixtures/${name}.txt`, '--seeds', '1,160', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

// Verify the frozen input hashes before running both engines. The batch covers
// 160 seeds, but a mean can hide a single wrong hit, so also replay known failures.
const allSeeds = process.env.AXIS_FULL_PARITY === '1'
if (allSeeds && !existsSync(rust)) throw Error('Missing Rust engine for full parity. Run bun run build:rust first.')
for (const { id, name } of loadCases()) {
  const seeds = allSeeds
    ? Array.from({ length: 160 }, (_, i) => i + 1).join(',')
    : id === '13' || id === '14'
      ? '1,13,29,84,125,160'
      : '1,12,160'
  const timeout = allSeeds ? 600_000 : 120_000
  test.skipIf(!existsSync(rust))(
    `Rust frozen team ${id} ${name} matches Go panel, replays and batch`,
    () => {
      const out = compare(['--input', `docs/engine/inputs/${id}.txt`, '--seeds', seeds, '--check-effects'], timeout)
      expect(out.match(/^PASS effects seed /gm)).toHaveLength(seeds.split(',').length)
      if (!out.includes('PASS batch (160 iterations)')) throw Error(out)
    },
    timeout,
  )
}

for (const name of ['charlotte-team-c6-batch', 'freminet-freeze-c6-batch']) {
  test.skipIf(!existsSync(rust))(
    `Rust ${name} matches Go including constant source statistics`,
    () => {
      expect(compare(['--input', `rust/fixtures/${name}.txt`, '--seeds', '1'])).toContain('PASS batch (16 iterations)')
    },
    120_000,
  )
}

function compareFixtures(files: string[], seeds: number[]) {
  const total = files.length * seeds.length
  const out = execFileSync(
    'bun',
    ['scripts/compare-rust-bulk.ts', '--seeds', seeds.join(','), '--jobs', '3', ...files],
    { cwd: root, encoding: 'utf8', timeout: 120_000 },
  )
  expect(out.trim()).toBe(`${total}/${total} replays match`)
}

// Reuse the recording inputs directly so parity and field diagnostics cannot
// silently drift to different rotations. Raiden's multi-character fuzz case
// complements the isolated hitbox assertion in combat-regressions.ts.
test.skipIf(!existsSync(rust))(
  'Rust matches Go on recorded rotations and the multi-target Raiden burst charge',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-recording-parity-'))
    try {
      const inputs = { danica: danica[0], ice: ice[0], 'ice-recorded': iceRecorded, swirl: swirl[0], 'swirl-p12': p12 }
      const files = ['examples/validation/recording/team.txt', 'rust/fixtures/raiden-burst-charge.txt']
      for (const [name, { config }] of Object.entries(inputs)) {
        const file = join(dir, name + '.txt')
        writeFileSync(file, config)
        files.push(file)
      }
      expect(new Set(files.map((file) => readFileSync(resolve(root, file), 'utf8').trim())).size).toBe(7)
      compareFixtures(files, [1, 2, 3])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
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
    for (const [file, reason] of rejected) {
      const config = readFileSync(join(dir, file), 'utf8')
      for (const bin of [axisExecutable(), rust]) {
        expect(await replay(bin, config, 1)).toEqual({ kind: 'rejected', reason })
      }
    }
    const files = readdirSync(dir)
      .filter((file) => file.endsWith('.txt') && !rejected.has(file))
      .map((file) => join(dir, file))
    expect(files.length).toBeGreaterThanOrEqual(36)
    compareFixtures(files, [1, 2, 3, 42, 160])
  },
  120_000,
)

const reactionFixtures = ['kaeya', 'sucrose', 'ningguang', 'collei']

test.skipIf(!existsSync(rust))(
  'Rust crystallize pickup matches Go',
  () => {
    compare(['--input', 'rust/fixtures/crystallize-pickup.txt', '--seeds', '1,160', '--skip-batch'])
  },
  120_000,
)

for (const name of reactionFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust reaction fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/reactions-${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const natlanFixtures = ['ororon-iansan', 'mualani', 'kinich', 'ifa', 'chasca', 'varesa']

for (const name of natlanFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Natlan fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/natlan-${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const nodKraiFixtures = ['batch1', 'batch2', 'batch3']

for (const name of nodKraiFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Nod-Krai fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/nodkrai-${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

test.skipIf(!existsSync(rust))(
  'Rust stellar fixture stellar-core matches Go replay logs, sample, formula and energy',
  () => {
    const out = compare(['--input', 'rust/fixtures/stellar-core.txt', '--seeds', '1', '--skip-batch'])
    if (!out.includes('sample/formula/energy OK')) throw Error(out)
  },
  120_000,
)

const snezhnayaFixtures = existsSync(join(root, 'rust/fixtures'))
  ? readdirSync(join(root, 'rust/fixtures'))
      .filter((f) => f.startsWith('snez-') && f.endsWith('.txt'))
      .map((f) => f.slice(0, -4))
      .sort()
  : []

for (const name of snezhnayaFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Snezhnaya fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const legacyInazumaFixtures = [
  'aratakiitto',
  'chiori',
  'gorou',
  'kaedeharakazuha',
  'kamisatoayaka',
  'kamisatoayato',
  'kirara',
  'kujousara',
  'kukishinobu',
  'sangonomiyakokomi',
  'sayu',
  'shikanoinheizou',
  'thoma',
  'yoimiya',
]

for (const name of legacyInazumaFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Inazuma fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare([
        '--input',
        `rust/fixtures/inazuma/${name}.txt`,
        '--seeds',
        '1',
        '--skip-batch',
        '--skip-replay-metadata',
      ])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const inazumaFixtures = ['yaemiko', 'yumemizukimizuki']

for (const name of inazumaFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Inazuma fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/inazuma/${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )

  test.skipIf(!existsSync(rust))(
    `Rust stellar fixture stellar-${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/stellar-${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const sumeruFixtures = existsSync(join(root, 'rust/fixtures'))
  ? readdirSync(join(root, 'rust/fixtures'))
      .filter((f) => f.startsWith('sumeru-') && f.endsWith('.txt'))
      .map((f) => f.slice(0, -4))
      .sort()
  : []

for (const name of sumeruFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Sumeru fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const mondstadtFixtures = existsSync(join(root, 'rust/fixtures'))
  ? readdirSync(join(root, 'rust/fixtures'))
      .filter((f) => f.startsWith('mondstadt-') && f.endsWith('.txt'))
      .map((f) => f.slice(0, -4))
      .sort()
  : []

for (const name of mondstadtFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Mondstadt fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

const finalRosterFixtures = existsSync(join(root, 'rust/fixtures'))
  ? readdirSync(join(root, 'rust/fixtures'))
      .filter((f) => /^(?:aloy|tartaglia|skirk|nicole)-.*\.txt$/.test(f))
      .map((f) => f.slice(0, -4))
      .sort()
  : []

for (const name of finalRosterFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust final-roster fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

test.skipIf(!existsSync(rust))(
  'Rust script functions, random substats and target type= match Go',
  () => {
    const out = compare(['--input', 'rust/fixtures/script-and-options.txt', '--seeds', '1', '--skip-batch'])
    if (!out.includes('sample/formula/energy OK')) throw Error(out)
  },
  120_000,
)

test.skipIf(!existsSync(rust))(
  'Rust monster curves, resists, hp_drops and energy/hurt modes match Go',
  () => {
    for (const fixture of [
      'rust/fixtures/monster-types.txt',
      'rust/fixtures/energy-hurt-once.txt',
      'rust/fixtures/hurt-nonphysical-every.txt',
    ]) {
      const out = compare(['--input', fixture, '--seeds', '1,2', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(`${fixture}:\n${out}`)
    }
  },
  120_000,
)

test.skipIf(!existsSync(rust))(
  'Rust gear fixtures cover every weapon and artifact set and match Go',
  () => {
    const out = execFileSync('bun', ['scripts/compare-rust-bulk.ts', 'rust/fixtures/gear'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120_000,
    })
    if (!/^64\/64 replays match$/m.test(out)) throw Error(out)
  },
  120_000,
)

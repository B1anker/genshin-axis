import { test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const rust = join(root, '.engine', process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')

function compare(args: string[]) {
  const out = execFileSync('bun', ['scripts/compare-rust.ts', ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
  })
  if (!out.includes('Rust prototype matches Go Axis')) throw Error(out)
  return out
}

test.skipIf(!existsSync(rust))(
  'Rust phase 0 prototype matches Go Axis on the prototype team',
  () => {
    const out = compare(['--seeds', '1,160'])
    if (!out.includes('sample/formula/energy OK')) throw Error(out)
  },
  120_000,
)

const reactionFixtures = ['kaeya', 'sucrose', 'ningguang', 'collei']

// One Mondstadt kit per fixture (rust/fixtures/mond-<name>.txt), each matched against Go.
const mondstadtFixtures = [
  'albedo',
  'amber',
  'barbara',
  'dahlia',
  'diluc',
  'diona',
  'durin',
  'eula',
  'fischl',
  'jean',
  'klee',
  'lisa',
  'lohen',
  'mika',
  'mona',
  'noelle',
  'prune',
  'razor',
  'rosaria',
  'varka',
  'venti',
]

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

test.skipIf(!existsSync(rust))(
  'Rust Natlan team 04 (mavuika/xilonen/bennett/citlali) matches Go Axis',
  () => {
    const out = compare(['--input', 'docs/engine/inputs/04.txt', '--seeds', '1,160'])
    if (!out.includes('sample/formula/energy OK')) throw Error(out)
  },
  120_000,
)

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

for (const name of mondstadtFixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust Mondstadt fixture ${name} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/mond-${name}.txt`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

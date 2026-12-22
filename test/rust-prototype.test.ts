import { test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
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

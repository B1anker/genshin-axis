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

const inazumaFixtures = [
  'aratakiitto',
  'chiori',
  'gorou',
  'kaedeharakazuha',
  'kamisatoayaka',
  'kamisatoayato',
  'kirara',
  'kujousara',
  'kukishinobu',
  'raidenshogun',
  'sangonomiyakokomi',
  'sayu',
  'shikanoinheizou',
  'thoma',
  'yaemiko',
  'yoimiya',
  'yumemizukimizuki',
]

for (const name of inazumaFixtures) {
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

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

test.skipIf(!existsSync(rust))(
  'Rust Natlan team 04 (mavuika/xilonen/bennett/citlali) matches Go Axis',
  () => {
    const out = compare(['--input', 'docs/engine/inputs/04.txt', '--seeds', '1,160'])
    if (!out.includes('sample/formula/energy OK')) throw Error(out)
  },
  120_000,
)

// Every file under rust/fixtures is a Go/Rust differential gate (reactions, mond, natlan, nodkrai...).
const fixturesDir = join(root, 'rust', 'fixtures')
const fixtures = existsSync(fixturesDir)
  ? readdirSync(fixturesDir)
      .filter((f) => f.endsWith('.txt'))
      .sort()
  : []

for (const file of fixtures) {
  test.skipIf(!existsSync(rust))(
    `Rust fixture ${file} matches Go replay logs, sample, formula and energy`,
    () => {
      const out = compare(['--input', `rust/fixtures/${file}`, '--seeds', '1', '--skip-batch'])
      if (!out.includes('sample/formula/energy OK')) throw Error(out)
    },
    120_000,
  )
}

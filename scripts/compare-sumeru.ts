// Differential gate for every Sumeru fixture under rust/fixtures/sumeru-*.txt.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const dir = join(root, 'rust/fixtures')
const only = process.argv.slice(2)
const names = readdirSync(dir)
  .filter((f) => /^sumeru-.*\.txt$/.test(f))
  .map((f) => f.replace(/^sumeru-|\.txt$/g, ''))
  .filter((n) => !only.length || only.includes(n))
  .sort()

if (!names.length) {
  console.error('No Sumeru fixtures found')
  process.exit(1)
}

let failed = 0
for (const name of names) {
  try {
    const out = execFileSync(
      'bun',
      ['scripts/compare-rust.ts', '--input', `rust/fixtures/sumeru-${name}.txt`, '--seeds', '1', '--skip-batch'],
      { cwd: root, encoding: 'utf8', timeout: 120_000 },
    )
    const summary = out.trim().split('\n').filter(Boolean).slice(-2).join(' | ')
    console.log(`PASS ${name}: ${summary}`)
  } catch (e: any) {
    failed++
    const out = `${e.stdout ?? ''}${e.stderr ?? ''}`.trim()
    console.log(`FAIL ${name}:\n${out}`)
  }
}
console.log(`\n${names.length - failed}/${names.length} Sumeru fixtures match Go Axis`)
process.exit(failed ? 1 : 0)

import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

function runPython(args: string[]) {
  try {
    return execFileSync('python3', args, { cwd: root, encoding: 'utf8' })
  } catch {
    return execFileSync('python', args, { cwd: root, encoding: 'utf8' })
  }
}

test('rust catalog.json aligns with standalone data/ generator', () => {
  const out = runPython(['rust/axis-data/gen_catalog.py', '--check'])
  expect(out).toContain('OK: 136 chars, 255 weapons, 18 curves match data/')
}, 30_000)

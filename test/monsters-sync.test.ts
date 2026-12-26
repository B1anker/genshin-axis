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

test('rust monsters.json aligns with standalone data/monsters.json generator', () => {
  const out = runPython(['rust/axis-data/gen_monsters.py', '--check'])
  expect(out).toContain('OK: 468 monsters, 3 curves, 468 aliases match data/monsters.json')
}, 30_000)

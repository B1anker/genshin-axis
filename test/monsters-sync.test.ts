import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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

test('rust monsters.json stays in sync with Go catalog', () => {
  const generated = execFileSync('go', ['run', '../rust/axis-data/gen_monsters.go'], {
    cwd: join(root, 'engine'),
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  })
  const committed = readFileSync(join(root, 'rust/axis-data/data/monsters.json'), 'utf8')
  expect(generated.trim()).toBe(committed.trim())
}, 60_000)

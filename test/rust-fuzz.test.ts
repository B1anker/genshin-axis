import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareCombat, parseSeeds, replayField } from '../scripts/rust-replay.ts'

test('randomized parity catches a changed target or hit order even when total damage matches', () => {
  const hit = (target: number) => ({
    event: 'damage',
    frame: 10,
    char_index: 0,
    msg: 'hit',
    logs: { target, damage: 5 },
  })
  const trace = (...targets: number[]) => ({ total_damage: 10, logs: targets.map(hit) })
  expect(compareCombat(trace(1, 2), trace(1, 2))).toBeUndefined()
  expect(compareCombat(trace(1, 2), trace(1, 1))).toContain('hits[1].target')
  expect(compareCombat(trace(1, 2), trace(2, 1))).toContain('hits[0].target')
})

test('seed lists must contain only explicit integer seeds', () => {
  expect(parseSeeds('0,1,160')).toEqual([0, 1, 160])
  for (const invalid of ['', '1,', '-1', '1.5', 'a', '9007199254740992']) {
    expect(() => parseSeeds(invalid)).toThrow()
  }
})

test('only initialization order within one character is ignored for stat modifiers', () => {
  const read = (...statMods: any[]) => replayField({ statMods }, 'statMods')
  const a = { index: 0, key: 'a', start: 0, end: 20 }
  const b = { ...a, key: 'b' }
  const later = { ...a, start: 1 }
  const other = { ...b, start: 1 }
  expect(read(b, a, later, other)).toEqual([a, b, later, other])
  expect(read(a, b, other, later)).not.toEqual(read(a, b, later, other))
  expect(read(a, b, b)).not.toEqual(read(a, b))
  expect(read(a, { ...b, end: 30 })).not.toEqual(read(a, b))
  expect(read({ ...b, index: 1 }, a)).not.toEqual(read(a, { ...b, index: 1 }))
})

test.skipIf(process.platform === 'win32')(
  'fuzz distinguishes clean runs, expected rejections, errors and crashes',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'axis-fuzz-test-'))
    const out = join(dir, 'cases')
    const run = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [
          join(import.meta.dir, '../scripts/fuzz-rust.ts'),
          '--out',
          args.includes('--legacy-inputs') ? join(dir, 'legacy') : out,
          '--jobs',
          '2',
          ...args,
        ],
        {
          env: { ...process.env, TEYVAT_ENGINE_DIR: dir, AXIS_RUST_BIN: join(dir, 'axis-rust') },
          encoding: 'utf8',
        },
      )
    try {
      // Executable fixture uses the combat seed to select the outcome of each trial.
      writeFileSync(
        join(dir, 'axis-rust'),
        `#!/bin/sh
case "$2" in
  2) echo "danica: unsupported action charge" >&2; exit 1 ;;
  3) printf '{"seed":"%s","logs":[{"event":"damage","frame":1,"char_index":0,"msg":"bad","logs":{"damage":-5,"target":1}}],"active":[],"frames":60,"total_damage":0,"dps":0}' "$2" > trace.json; exit 0 ;;
  4) echo "unexpected error" >&2; exit 1 ;;
  5) echo "simulation panic occured" >&2; exit 1 ;;
  6) echo "{}" > trace.json; exit 0 ;;
esac
printf '{"seed":"%s","logs":[],"active":[],"frames":60,"total_damage":0,"dps":0}' "$2" > trace.json
`,
        { mode: 0o755 },
      )

      const result = run('--count', '6')
      expect(result.status).toBe(1)
      expect(result.stdout).toContain('1/6 clean, 1 rejected, 0 mismatches, 3 errors, 1 crashes')
      expect(readdirSync(out)).toHaveLength(4)

      // Recreate historical input generation without perturbing other RNG draws.
      const legacy = join(dir, 'legacy')
      expect(run('--count', '6', '--legacy-inputs').status).toBe(1)
      const inputs = readdirSync(out).map((file) => {
        const current = readFileSync(join(out, file), 'utf8')
        const original = readFileSync(join(legacy, file), 'utf8')
        expect(current.replace(/,start_energy=\d+/g, '')).toEqual(original)
        return current
      })
      expect(inputs.join('')).toContain('start_energy=0')
      const saved = join(out, 'fuzz-20261222-4-seed-5.txt')
      expect(readFileSync(saved, 'utf8')).toContain('options iteration=1')
      writeFileSync(saved, 'preserve me')
      expect(run('--count', '6').status).toBe(1)
      expect(readFileSync(saved, 'utf8')).toBe('preserve me')
      expect(run('--count', '2', '--replay-seed', '1').status).toBe(0)
      expect(run('--count', '2', '--replay-seed', '2').status).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { axisExecutable } from '../lib/node/axis.ts'
import { parseSample } from '../lib/sample.ts'
import { damageFormula } from '../shared/combat/hit-formula.ts'

// The test-only oracle seeds the status normally granted by Xianyun's burst
// without changing production input parsing or bypassing the airborne check.
const rustOracle = process.env.AXIS_PLUNGE_RUST_ORACLE
const enabled = !!rustOracle && existsSync(rustOracle)
const root = join(import.meta.dir, '..')
const rustEngine = axisExecutable()

function runOracle(char: string, action: string, seed: number, boosted: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'axis-plunge-'))
  try {
    const source = readFileSync(join(root, `rust/fixtures/${char}-c0.txt`), 'utf8')
    const config = `${source.slice(0, source.indexOf(`active ${char};`))}active ${char};\n${action}\n`
    const file = join(dir, 'team.txt')
    writeFileSync(file, config)
    const rust = spawnSync(rustOracle!, [file, `${seed}`, boosted ? 'boosted' : 'grounded'], {
      cwd: root,
      encoding: 'utf8',
    })
    if (rust.status !== 0) return { rust }
    return { rust, rustResult: JSON.parse(rust.stdout) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

for (const char of ['charlotte', 'freminet']) {
  test.skipIf(!existsSync(rustEngine))(
    `${char} cannot plunge after Xianyun's eight charges expire`,
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'axis-plunge-expiry-'))
      try {
        const fixture = readFileSync(join(root, `rust/fixtures/${char}-xianyun-eight.txt`), 'utf8')
        const config = `${fixture.slice(0, fixture.indexOf('while 1'))}${char} jump; ${char} high_plunge;\n`
        writeFileSync(join(dir, 'team.txt'), config)
        const result = spawnSync(rustEngine, ['replay', '1'], { cwd: dir, encoding: 'utf8' })
        expect(result.status).not.toBe(0)
        expect(result.stderr).toContain('high_plunge can only be used while airborne')
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    120_000,
  )
  for (const height of ['low', 'high']) {
    for (const collision of [0, 1]) {
      test.skipIf(!enabled)(
        `${char} ${height} plunge collision=${collision} hits and reconciles formula`,
        () => {
          for (const seed of [1, 42]) {
            const action = `${char} jump; ${char} ${height}_plunge[collision=${collision}]; while 1 { ${char} attack; }`
            const result = runOracle(char, action, seed, true)
            expect(result.rust.status, result.rust.stderr).toBe(0)
            const trace = result.rustResult
            const team = trace.character_details.map((c: any) => ({
              id: c.name,
              name: c.name,
              element: c.element,
              level: c.level,
              maxLevel: c.max_level,
              cons: c.cons ?? 0,
              weapon: c.weapon?.name,
              refine: c.weapon?.refine,
              weaponLevel: c.weapon?.level,
              sets: Object.keys(c.sets ?? {}),
            }))
            const sample = parseSample(trace, team)
            expect(sample.hits.length).toBeGreaterThan(0)
            for (const hit of sample.hits)
              expect(
                Math.abs(
                  damageFormula(
                    hit,
                    team.map((c: any) => c.name),
                  ).delta,
                ),
              ).toBeLessThan(1e-6)
            const damageLogs = trace.logs.filter((e: any) => e.event === 'damage')
            expect(damageLogs.some((hit: any) => hit.msg === `${height === 'high' ? 'High' : 'Low'} Plunge`)).toBe(true)
            expect(damageLogs.some((hit: any) => hit.msg === 'Plunge Collision')).toBe(collision === 1)
          }
        },
        120_000,
      )
    }
  }
  for (const [description, action, boosted] of [
    ['grounded plunge', `${char} high_plunge;`, false],
    ['ordinary jump plunge', `${char} jump; ${char} high_plunge;`, false],
    ['non-plunge while airborne', `${char} jump; ${char} attack;`, true],
    ['second plunge after landing', `${char} jump; ${char} high_plunge; ${char} high_plunge;`, true],
  ] as const) {
    test.skipIf(!enabled)(
      `${char} rejects ${description}`,
      () => {
        const result = runOracle(char, action, 1, boosted)
        expect(result.rust.status).not.toBe(0)
        const expected =
          description === 'non-plunge while airborne'
            ? 'player must use low_plunge or high_plunge while airborne'
            : 'high_plunge can only be used while airborne'
        expect(result.rust.stderr).toContain(expected)
      },
      120_000,
    )
  }
}

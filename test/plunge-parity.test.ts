import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSample } from '../lib/sample.ts'
import { damageFormula } from '../shared/combat/hit-formula.ts'

// Both test-only harnesses seed the status normally granted by Xianyun's burst.
// Neither changes production input parsing or bypasses the airborne check.
const goOracle = process.env.AXIS_PLUNGE_GO_ORACLE
const rustOracle = process.env.AXIS_PLUNGE_RUST_ORACLE
const enabled = !!goOracle && !!rustOracle
const root = join(import.meta.dir, '..')
const engineDir = process.env.TEYVAT_ENGINE_DIR ?? join(root, '.engine')
const goEngine = join(engineDir, process.platform === 'win32' ? 'axis.exe' : 'axis')
const rustEngine = join(engineDir, process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')

function compare(a: any, b: any, path = 'root') {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a - b) > 1e-7 && Math.abs(a - b) > 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))) {
      throw Error(`${path}: ${a} != ${b}`)
    }
    return
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    expect(b.length, path).toBe(a.length)
    for (let i = 0; i < a.length; i++) compare(a[i], b[i], `${path}[${i}]`)
    return
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    expect(Object.keys(b).sort(), path).toEqual(Object.keys(a).sort())
    for (const key of Object.keys(a)) compare(a[key], b[key], `${path}.${key}`)
    return
  }
  expect(b, path).toEqual(a)
}

function run(char: string, action: string, seed: number, boosted: boolean) {
  const dir = mkdtempSync(join(tmpdir(), 'axis-plunge-'))
  try {
    const source = readFileSync(join(root, `rust/fixtures/${char}-c0.txt`), 'utf8')
    const config = `${source.slice(0, source.indexOf(`active ${char};`))}active ${char};\n${action}\n`
    const file = join(dir, 'team.txt')
    const output = join(dir, 'go.json')
    writeFileSync(file, config)
    const env = {
      ...process.env,
      AXIS_PLUNGE_CONFIG: file,
      AXIS_PLUNGE_OUTPUT: output,
      AXIS_PLUNGE_SEED: `${seed}`,
      AXIS_PLUNGE_BOOSTED: boosted ? '1' : '0',
    }
    const go = spawnSync(goOracle!, ['-test.run', '^TestPlungeOracle$'], { cwd: root, env, encoding: 'utf8' })
    const rust = spawnSync(rustOracle!, [file, `${seed}`, boosted ? 'boosted' : 'grounded'], {
      cwd: root,
      encoding: 'utf8',
    })
    if (go.status !== 0 || rust.status !== 0) return { go, rust }
    return { go, rust, goResult: JSON.parse(readFileSync(output, 'utf8')), rustResult: JSON.parse(rust.stdout) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function rows(trace: any, kind: string) {
  return trace.logs
    .filter((e: any) => e.event === kind)
    .map((e: any) => {
      if (kind === 'damage')
        return {
          frame: e.frame,
          msg: e.msg,
          actor: e.char_index,
          target: e.logs.target,
          element: e.logs.ele,
          crit: !!e.logs.crit,
          damage: e.logs.actual_damage,
        }
      return { frame: e.frame, msg: e.msg, actor: e.char_index, logs: e.logs }
    })
}

for (const char of ['charlotte', 'freminet']) {
  test.skipIf(!existsSync(goEngine) || !existsSync(rustEngine))(
    `${char} cannot plunge after Xianyun's eight charges expire`,
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'axis-plunge-expiry-'))
      try {
        const fixture = readFileSync(join(root, `rust/fixtures/${char}-xianyun-eight.txt`), 'utf8')
        const config = `${fixture.slice(0, fixture.indexOf('while 1'))}${char} jump; ${char} high_plunge;\n`
        writeFileSync(join(dir, 'team.txt'), config)
        for (const engine of [goEngine, rustEngine]) {
          const result = spawnSync(engine, ['replay', '1'], { cwd: dir, encoding: 'utf8' })
          expect(result.status).not.toBe(0)
          expect(result.stderr).toContain('high_plunge can only be used while airborne')
        }
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    120_000,
  )
  for (const height of ['low', 'high']) {
    for (const collision of [0, 1]) {
      test.skipIf(!enabled)(
        `${char} ${height} plunge collision=${collision} matches Go`,
        () => {
          for (const seed of [1, 42]) {
            const action = `${char} jump; ${char} ${height}_plunge[collision=${collision}]; while 1 { ${char} attack; }`
            const result = run(char, action, seed, true)
            expect(result.go.status, result.go.stdout + result.go.stderr).toBe(0)
            expect(result.rust.status, result.rust.stderr).toBe(0)
            const a = result.goResult
            const b = result.rustResult
            for (const key of [
              'frames',
              'initial_character',
              'character_details',
              'target_details',
              'active',
              'auras',
              'enemies',
              'decisions',
              'statMods',
              'players',
              'bursts',
              'total_damage',
              'dps',
            ])
              compare(a[key], b[key], key)
            for (const kind of ['damage', 'action', 'energy', 'cooldown']) compare(rows(a, kind), rows(b, kind), kind)
            const team = a.character_details.map((c: any) => ({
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
            const gs = parseSample(a, team)
            const rs = parseSample(b, team)
            compare(gs.actions, rs.actions, 'sample.actions')
            compare(gs.hits, rs.hits, 'sample.hits')
            for (const hit of rs.hits)
              expect(
                Math.abs(
                  damageFormula(
                    hit,
                    team.map((c: any) => c.name),
                  ).delta,
                ),
              ).toBeLessThan(1e-6)
            expect(
              rows(a, 'damage').some((hit: any) => hit.msg === `${height === 'high' ? 'High' : 'Low'} Plunge`),
            ).toBe(true)
            expect(rows(a, 'damage').some((hit: any) => hit.msg === 'Plunge Collision')).toBe(collision === 1)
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
      `${char} rejects ${description} like Go`,
      () => {
        const result = run(char, action, 1, boosted)
        expect(result.go.status).not.toBe(0)
        expect(result.rust.status).not.toBe(0)
        const expected =
          description === 'non-plunge while airborne'
            ? 'player must use low_plunge or high_plunge while airborne'
            : 'high_plunge can only be used while airborne'
        expect(result.go.stdout + result.go.stderr).toContain(expected)
        expect(result.rust.stderr).toContain(expected)
      },
      120_000,
    )
  }
}

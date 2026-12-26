// Randomized Rust fuzzer: generates random 4-character teams (C0-C6,
// random ascensions, weapons, artifact sets, single/multi targets, damage_mode,
// and random action scripts) and replays them on Rust Native and Rust WASM,
// checking invariants, Native-vs-WASM parity, and (with --check-rust) damage formulas.
// Usage: bun scripts/fuzz-rust.ts [--count 1000] [--seed 20261222] [--legacy-inputs] [--replay-seed 1] [--jobs 8] [--check-rust] [--out dir]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { checkInvariants } from './audit-rust-invariants.ts'
import { compareCombat, replay, type Replay } from './rust-replay.ts'

import { checkRust, rustWasm } from './rust-validation.ts'
const args = process.argv.slice(2)
const take = (name: string) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const count = Number(take('--count') ?? 1000)
const baseSeed = Number(take('--seed') ?? 20261222)
const jobs = Number(take('--jobs') ?? cpus().length)
const fixedSeed = take('--replay-seed')
// With --check-rust, compare every valid trace to WASM and audit its formula.
const checkFormula = args.includes('--check-rust')
const legacyInputs = args.includes('--legacy-inputs')
const outDir = take('--out') ?? join(engineDir(), 'fuzz')
const maxSave = Number(take('--max-save') ?? 50)

if (
  ![count, baseSeed, jobs, maxSave, Number(fixedSeed ?? 1)].every((n) => Number.isSafeInteger(n) && n >= 0) ||
  !jobs ||
  !count
) {
  throw new Error('Expected non-negative integer arguments and positive --count and --jobs')
}

const rustBin = process.env.AXIS_RUST_BIN ?? axisExecutable()
if (!existsSync(rustBin)) throw new Error(`missing ${rustBin}; run bun run build:rust`)

const wasmPath = join(engineDir(), 'axis-rust.wasm')
const wasmModule = existsSync(wasmPath) ? new WebAssembly.Module(readFileSync(wasmPath)) : null

function makeWasmReplay(mod: WebAssembly.Module) {
  const instance = new WebAssembly.Instance(mod, {})
  const ex = instance.exports as any
  const enc = new TextEncoder()
  const dec = new TextDecoder()
  return (config: string, seed: number): Replay => {
    try {
      const mb = enc.encode('replay')
      const cb = enc.encode(config)
      const mp = ex.axis_alloc(mb.length)
      const cp = ex.axis_alloc(cb.length)
      new Uint8Array(ex.memory.buffer, mp, mb.length).set(mb)
      new Uint8Array(ex.memory.buffer, cp, cb.length).set(cb)
      const code = ex.axis_run(mp, mb.length, cp, cb.length, BigInt(seed))
      const out = dec.decode(new Uint8Array(ex.memory.buffer, ex.axis_result_ptr(), ex.axis_result_len()))
      ex.axis_free(mp, mb.length)
      ex.axis_free(cp, cb.length)
      ex.axis_result_free()
      if (code !== 0) return { kind: 'rejected', reason: out.trim() }
      return { kind: 'ok', trace: JSON.parse(out) }
    } catch (e: any) {
      return { kind: 'crash', reason: String(e?.message ?? e) }
    }
  }
}

// Deterministic mulberry32 PRNG per trial
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const chars = catalog.characters as { id: string; weaponType: string; element: string }[]
const weaponsByType = new Map<string, { id: string; rarity: number }[]>()
for (const w of catalog.weapons as { id: string; weaponType: string; rarity: number }[]) {
  const list = weaponsByType.get(w.weaponType) ?? []
  list.push(w)
  weaponsByType.set(w.weaponType, list)
}
const sets = (catalog.sets as { id: string }[]).map((s) => s.id)
const isTraveler = (id: string) => id.startsWith('aether') || id.startsWith('lumine')

const ASC_LEVELS: [number, number][] = [
  [1, 20],
  [20, 20],
  [20, 40],
  [40, 40],
  [50, 60],
  [60, 70],
  [70, 80],
  [80, 90],
  [90, 90],
]
const ELE_STAT: Record<string, string> = {
  pyro: 'pyro%',
  hydro: 'hydro%',
  cryo: 'cryo%',
  electro: 'electro%',
  anemo: 'anemo%',
  geo: 'geo%',
  dendro: 'dendro%',
}

function genConfig(trial: number): string {
  const seed = baseSeed ^ Math.imul(trial + 1, 0x9e3779b1)
  const rand = mulberry32(seed)
  // Keep the original teams, gear and actions reproducible for each trial.
  const energyRoll = mulberry32(~seed)
  const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)]
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1))

  // Pick 4 unique characters (at most 1 Traveler)
  const team: typeof chars = []
  let hasTraveler = false
  while (team.length < 4) {
    const c = pick(chars)
    if (team.some((x) => x.id === c.id)) continue
    if (isTraveler(c.id)) {
      if (hasTraveler) continue
      hasTraveler = true
    }
    team.push(c)
  }

  const duration = int(12, 22)
  const lines: string[] = []
  lines.push(`options iteration=1 duration=${duration} workers=1 swap_delay=12;`)

  // 1-3 targets, 50% damage_mode (hp or type=hilichurl)
  const targetCount = pick([1, 1, 2, 3])
  const damageMode = rand() < 0.5
  const positions = [
    [0, 0],
    [1.5, 0],
    [-1.5, 1],
  ]
  for (let t = 0; t < targetCount; t++) {
    const [x, y] = positions[t]
    const lvl = pick([90, 95, 100])
    if (damageMode && t === 0 && rand() < 0.25) {
      lines.push(`target lvl=${lvl} type=hilichurl[hp_mult=2.5,particles=1] pos=${x},${y} radius=1;`)
    } else {
      const hp = damageMode ? ` hp=${int(120000, 450000)}` : ''
      lines.push(
        `target lvl=${lvl}${hp} pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=${x},${y} radius=1;`,
      )
    }
  }

  if (rand() < 0.5) {
    lines.push(`energy every interval=${int(60, 120)},${int(130, 200)} amount=${int(2, 6)};`)
  }
  if (rand() < 0.4) {
    lines.push(`hurt every interval=${int(180, 300)},${int(320, 480)} amount=100,800 element=physical;`)
  }

  for (const c of team) {
    const [lvl, maxLvl] = pick(ASC_LEVELS)
    const cons = int(0, 6)
    const t1 = int(1, 10)
    const t2 = int(1, 10)
    const t3 = int(1, 10)
    const startHp = rand() < 0.2 ? int(30, 80) : 100
    const startEnergy =
      legacyInputs || energyRoll() < 0.5 ? '' : `,start_energy=${[0, 0, 20, 45][Math.floor(energyRoll() * 4)]}`
    lines.push(
      `${c.id} char lvl=${lvl}/${maxLvl} cons=${cons} talent=${t1},${t2},${t3} +params=[start_hp%=${startHp}${startEnergy}];`,
    )

    const wPool = weaponsByType.get(c.weaponType)!
    const w = pick(wPool)
    const wMax = w.rarity <= 2 ? 70 : 90
    const refine = int(1, 5)
    lines.push(`${c.id} add weapon="${w.id}" refine=${refine} lvl=${wMax}/${wMax};`)

    const setRoll = rand()
    if (setRoll < 0.65) {
      lines.push(`${c.id} add set="${pick(sets)}" count=4;`)
    } else if (setRoll < 0.9) {
      const s1 = pick(sets)
      let s2 = pick(sets)
      if (s2 === s1) s2 = sets[(sets.indexOf(s1) + 1) % sets.length]
      lines.push(`${c.id} add set="${s1}" count=2;`)
      lines.push(`${c.id} add set="${s2}" count=2;`)
    }

    if (rand() < 0.15) {
      const sand = pick(['atk%', 'hp%', 'def%', 'er', 'em'])
      const goblet = ELE_STAT[c.element] ?? 'atk%'
      const circlet = pick(['cr', 'cd'])
      lines.push(`${c.id} add stats random rarity=5 sand=${sand} goblet=${goblet} circlet=${circlet};`)
    } else {
      const eleKey = ELE_STAT[c.element] ? ` ${ELE_STAT[c.element]}=0.466` : ''
      lines.push(
        `${c.id} add stats hp=4780 atk=311 er=0.518 cr=0.55 cd=1.0 em=120 atk%=0.466 hp%=0.25 def%=0.25${eleKey};`,
      )
    }
  }

  lines.push(`active ${team[0].id};`)

  // Generate 55 random actions across the 4 team members
  let cur = team[0].id
  for (let step = 0; step < 55; step++) {
    if (rand() < 0.35) cur = pick(team).id
    const r = rand()
    if (r < 0.25) {
      lines.push(`if .${cur}.skill.ready { ${cur} skill; }`)
    } else if (r < 0.45) {
      lines.push(`if .${cur}.burst.ready { ${cur} burst; }`)
    } else if (r < 0.72) {
      lines.push(`${cur} attack:${int(1, 3)};`)
    } else if (r < 0.84) {
      lines.push(`if .${cur}.charge.ready { ${cur} attack; ${cur} charge; }`)
    } else if (r < 0.92) {
      lines.push(`if .${cur}.dash.ready { ${cur} dash; }`)
    } else if (r < 0.96) {
      lines.push(`${cur} jump;`)
    } else {
      lines.push(`wait(${int(5, 18)});`)
    }
  }

  return lines.join('\n') + '\n'
}

let next = 0
let done = 0
let clean = 0
let rejected = 0
let mismatches = 0
let validationErrors = 0
let errors = 0
let crashes = 0
let saved = 0
const t0 = performance.now()

await Promise.all(
  Array.from({ length: jobs }, async () => {
    const wasmReplay = wasmModule ? makeWasmReplay(wasmModule) : null
    const wasmCheck = checkFormula ? rustWasm() : null
    while (next < count) {
      const trial = next++
      const config = genConfig(trial)
      const seed = fixedSeed === undefined ? trial + 1 : Number(fixedSeed)
      const ru = await replay(rustBin, config, seed)
      const wa = wasmReplay ? wasmReplay(config, seed) : null
      done++
      let d: string | undefined
      if (ru.kind === 'ok') {
        const violations = checkInvariants(ru.trace, { label: `fuzz #${trial}`, checkDeadActions: true })
        if (violations.length) {
          errors++
          d = violations.join('; ')
        } else if (wa) {
          if (wa.kind !== 'ok') {
            if (wa.kind === 'crash') crashes++
            else mismatches++
            d = `Native ok | WASM ${wa.kind}: ${wa.reason}`
          } else {
            d = compareCombat(wa.trace, ru.trace)
            if (d) mismatches++
            else clean++
          }
        } else {
          clean++
        }
      } else if (ru.kind === 'rejected' && (!wa || (wa.kind === 'rejected' && wa.reason === ru.reason))) {
        rejected++
      } else {
        if (ru.kind === 'crash' || wa?.kind === 'crash') crashes++
        else errors++
        d = `Native ${ru.kind}: ${ru.reason}${wa ? ` | WASM ${wa.kind}: ${wa.kind === 'ok' ? '' : wa.reason}` : ''}`
      }
      let rustFailure = ''
      if (wasmCheck) {
        try {
          checkRust(wasmCheck, config, seed, ru)
        } catch (error: any) {
          validationErrors++
          rustFailure = error.message
        }
      }
      if (d || rustFailure) {
        const teamLine = config
          .split('\n')
          .filter((l) => l.includes(' char '))
          .map((l) => l.split(' ')[0])
          .join(',')
        let fileNote = ''
        if (saved < maxSave) {
          mkdirSync(outDir, { recursive: true })
          const path = join(outDir, `fuzz-${baseSeed}-${trial}-seed-${seed}.txt`)
          try {
            writeFileSync(path, config, { flag: 'wx' })
            saved++
            fileNote = ` -> ${path}`
          } catch (e: any) {
            if (e.code !== 'EEXIST') throw e
            fileNote = ` (preserved existing ${path})`
          }
        }
        const detail = [rustFailure, d].filter(Boolean).join(' | ')
        console.log(`FAIL #${trial} input=${baseSeed} replay=${seed} [${teamLine}]: ${detail.slice(0, 400)}${fileNote}`)
      } else if (done % 100 === 0) {
        const s = ((performance.now() - t0) / 1000).toFixed(1)
        console.log(`... ${done}/${count} (${mismatches + errors + crashes + validationErrors} failed, ${s}s)`)
      }
    }
  }),
)

const elapsed = ((performance.now() - t0) / 1000).toFixed(1)
console.log(
  `\nFUZZ SUMMARY: ${clean}/${count} clean${wasmModule ? ' (Native + WASM parity)' : ''}, ${rejected} rejected, ${mismatches} mismatches, ${errors} errors, ${crashes} crashes. ` +
    `Input seed ${baseSeed}, replay ${fixedSeed ?? 'trial + 1'}, ${saved} saved to ${outDir} in ${elapsed}s`,
)
if (checkFormula) console.log(`Rust native/WASM and formula audit: ${validationErrors} failures`)
process.exit(clean === 0 || mismatches + errors + crashes + validationErrors > 0 ? 1 : 0)

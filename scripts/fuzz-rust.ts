// Randomized differential fuzzer: generates random 4-character teams (C0-C6,
// random ascensions, weapons, artifact sets, single/multi targets, damage_mode,
// and random action scripts) and replays them on Go Axis and Rust side by side.
// Any diverging case is saved as a regression fixture under --out.
// Usage: bun scripts/fuzz-rust.ts [--count 1000] [--seed 20261222] [--jobs 8] [--out rust/fixtures/fuzz]
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { axisExecutable, engineDir } from '../lib/axis.ts'
import catalog from '../public/catalog.json' with { type: 'json' }

const exec = promisify(execFile)
const args = process.argv.slice(2)
const take = (name: string) => {
  const i = args.indexOf(name)
  return i < 0 ? undefined : args.splice(i, 2)[1]
}
const count = Number(take('--count') ?? 1000)
const baseSeed = Number(take('--seed') ?? 20261222)
const jobs = Number(take('--jobs') ?? cpus().length)
const outDir = take('--out') ?? 'rust/fixtures/fuzz'
const maxSave = Number(take('--max-save') ?? 50)

const goBin = axisExecutable()
const rustBin = process.env.AXIS_RUST_BIN ?? join(engineDir(), 'axis-rust')
if (!existsSync(rustBin)) throw new Error(`missing ${rustBin}; run bun run build:rust`)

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
  const rand = mulberry32(baseSeed ^ Math.imul(trial + 1, 0x9e3779b1))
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
    const startEnergy = rand() < 0.5 ? `,start_energy=${pick([0, 0, 20, 45])}` : ''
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

const near = (a: number, b: number) =>
  Math.abs(a - b) <= 1e-6 || Math.abs(a - b) <= 1e-8 * Math.max(Math.abs(a), Math.abs(b))

function diff(a: any, b: any, path: string): string | undefined {
  if (typeof a === 'number' && typeof b === 'number') return near(a, b) ? undefined : `${path}: ${a} != ${b}`
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const d = diff(a[i], b[i], `${path}[${i}]`)
      if (d) return d
    }
    return a.length === b.length ? undefined : `${path}: length ${a.length} != ${b.length}`
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a) || !(k in b)) return `${path}.${k}: only in ${k in a ? 'Go' : 'Rust'}`
      const d = diff(a[k], b[k], `${path}.${k}`)
      if (d) return d
    }
    return undefined
  }
  return a === b ? undefined : `${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`
}

const logs = (t: any, event: string) =>
  (t.logs ?? [])
    .filter((e: any) => e.event === event)
    .map((e: any) => ({ frame: e.frame, char: e.char_index, msg: e.msg, ...e.logs }))
const damage = (t: any) =>
  logs(t, 'damage')
    .filter((r: any) => r.target > 0)
    .map(({ frame, char, msg, target, ele, amp, cata, crit, damage }: any) => ({
      at: `${frame} ${char} ${msg}`,
      target,
      ele,
      amp,
      cata,
      crit,
      damage,
    }))

async function replay(bin: string, config: string, seed: number) {
  const dir = await mkdtemp(join(tmpdir(), 'axis-fuzz-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    await exec(bin, ['replay', String(seed)], { cwd: dir, timeout: 60000, maxBuffer: 64 * 1024 * 1024 })
    return JSON.parse(await readFile(join(dir, 'trace.json'), 'utf8'))
  } catch (e: any) {
    const raw = String(e.stderr || e.stdout || e.message).trim()
    return {
      panic: raw.includes('simulation panic occured') || raw.includes('runtime/debug.Stack'),
      error: raw.split('\n').slice(-3).join(' | '),
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function check(go: any, ru: any): string | undefined {
  if (go.panic && !ru.error) return undefined // Go engine bug (e.g. Dahlia A4 nil slice panic)
  if (go.error && ru.error) return undefined
  if (go.error || ru.error) return go.error ? `Go error only: ${go.error}` : `Rust error only: ${ru.error}`
  const d =
    diff(damage(go), damage(ru), 'hits') ??
    diff(logs(go, 'energy'), logs(ru, 'energy'), 'energy') ??
    diff(logs(go, 'cooldown'), logs(ru, 'cooldown'), 'cooldown')
  if (d) return d
  for (const k of ['frames', 'total_damage', 'dps', 'active']) {
    const m = diff(go[k], ru[k], k)
    if (m) return m
  }
}

let next = 0
let done = 0
let failed = 0
let saved = 0
const t0 = performance.now()

await Promise.all(
  Array.from({ length: jobs }, async () => {
    while (next < count) {
      const trial = next++
      const config = genConfig(trial)
      const [go, ru] = await Promise.all([replay(goBin, config, 1), replay(rustBin, config, 1)])
      const d = check(go, ru)
      done++
      if (d) {
        failed++
        const teamLine = config
          .split('\n')
          .filter((l) => l.includes(' char '))
          .map((l) => l.split(' ')[0])
          .join(',')
        let fileNote = ''
        if (saved < maxSave) {
          mkdirSync(outDir, { recursive: true })
          const path = join(outDir, `fuzz-${String(trial).padStart(4, '0')}.txt`)
          writeFileSync(path, config)
          saved++
          fileNote = ` -> ${path}`
        }
        console.log(`FAIL #${trial} [${teamLine}]: ${d.slice(0, 260)}${fileNote}`)
      } else if (done % 100 === 0) {
        const s = ((performance.now() - t0) / 1000).toFixed(1)
        console.log(`... ${done}/${count} (${failed} failed, ${s}s)`)
      }
    }
  }),
)

const elapsed = ((performance.now() - t0) / 1000).toFixed(1)
console.log(
  `\nFUZZ SUMMARY: ${count - failed}/${count} matched (${failed} failed, ${saved} saved to ${outDir}) in ${elapsed}s`,
)
process.exit(failed ? 1 : 0)

/**
 * Standalone Rust engine invariant & property audit (independent of Go).
 *
 * Designed to catch bugs that differential testing against Go CANNOT catch
 * (i.e. shared Go+Rust bugs inherited during migration, plus Rust-only panics):
 *   1. Ascension gating: at lvl=1/20 (A0), no *-a1* or *-a4* mods/effects may activate.
 *   2. Constellation gating: at cons=0, no *-c1*..*-c6* mods/effects may activate.
 *   3. Low-ascension & C6 stability: run each character at A0/C0, A6/C0 and A6/C6.
 *   4. Numerical & state sanity: no NaN/Inf, no negative damage, HP in [0, max_hp],
 *      energy in [0, max_energy], stamina in [0, 240], finite DPS, non-negative frame counts.
 *   5. Report combat actions performed at zero HP, allowing immediate revivals.
 *   6. Randomized stress sweep: N random 4-char teams (weapons/sets/cons/asc/damage_mode/hurt)
 *      checked against all numerical & state invariants.
 *
 * With --check-rust, Rust native/WASM, invariants and formula checks gate valid traces.
 * Usage:
 *   bun scripts/audit-rust-invariants.ts [--stress 500] [--seed 20261223] [--jobs 8] [--compare-go]
 */
import { join } from 'node:path'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { compareCombat, replay } from './rust-replay.ts'

import { checkRust, rustWasm } from './rust-validation.ts'

const RUST_BIN = process.env.AXIS_RUST_BIN ?? join(engineDir(), 'axis-rust')

const args = process.argv.slice(2)
const compareGo = args.includes('--compare-go')
const wasm = args.includes('--check-rust') ? rustWasm() : null
const opt = (flag: string, def: string) => {
  const i = args.indexOf(flag)
  return i >= 0 && args[i + 1] ? args[i + 1] : def
}
const STRESS_COUNT = Number(opt('--stress', '500'))
const BASE_SEED = Number(opt('--seed', '20261223'))
const JOBS = Number(opt('--jobs', '8'))
if (![STRESS_COUNT, BASE_SEED, JOBS].every((n) => Number.isSafeInteger(n) && n >= 0) || !JOBS) {
  throw new Error('Expected non-negative integer arguments and positive --jobs')
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type CharEntry = { key: string; weaponClass: string; element: string }
const CHARS: CharEntry[] = (catalog.characters as { id: string; weaponType: string; element: string }[])
  .filter((c) => c.element && c.weaponType)
  .map((c) => ({ key: c.id, weaponClass: c.weaponType, element: c.element }))
const WEAPONS_BY_CLASS: Record<string, string[]> = {}
for (const w of catalog.weapons as { id: string; weaponType: string }[]) {
  const cls = w.weaponType.toLowerCase()
  ;(WEAPONS_BY_CLASS[cls] ??= []).push(w.id)
}
const SETS = (catalog.sets as { id: string }[]).map((a) => a.id)

// These setup markers exist even when the passive is locked. Its activation
// is visible as an ICD (Mona, Lauma, Kaveh), EM stacks, or a burst extension.
const setupMarkers = new Set(['mona-c2-hexerei-post-burst-ca', 'lauma-c1', 'kaveh-a4', 'collei-a4-modcheck'])

function checkInvariants(
  trace: any,
  opts: {
    label: string
    a0CharIdx?: number
    c0CharIdx?: number
    a0CharKey?: string
    checkDeadActions?: boolean
  },
): string[] {
  const violations: string[] = []
  const logs: any[] = trace.logs ?? []

  if (!Number.isFinite(trace.total_damage) || trace.total_damage < 0) {
    violations.push(`invalid total_damage=${trace.total_damage}`)
  }
  if (!Number.isFinite(trace.dps) || trace.dps < 0) {
    violations.push(`invalid dps=${trace.dps}`)
  }
  if (!Number.isFinite(trace.frames) || trace.frames <= 0) {
    violations.push(`invalid frames=${trace.frames}`)
  }

  const aLeakRe = /(?:^|[-_])(a1|a4)(?:$|[-_])/i
  const cLeakRe = /(?:^|[-_])(c[1-6])(?:$|[-_])/i
  const seenLeaks = new Set<string>()
  const deadChars = new Set<number>()

  for (const e of logs) {
    const l = e.logs ?? {}
    if (e.event === 'damage') {
      // Valeriy emits a separate pre-hit additive buff log with no target or hit damage.
      if (e.msg === 'Valeriy CA buff proc dmg add' && !('target' in l) && !('damage' in l)) continue
      const dmg = l.damage
      if (typeof dmg !== 'number' || !Number.isFinite(dmg) || dmg < -1e-9) {
        violations.push(`f=${e.frame} damage=${dmg} (${e.msg})`)
      }
      // Check mod keys in damage log for A0/C0 leaks on the target char
      if (opts.a0CharKey) {
        const prefix = opts.a0CharKey.replace(
          /^kamisato|^kaedehara|^sangonomiya|^shikanoin|^arataki|^kuki|^raiden|^yae|^yumemizuki/,
          '',
        )
        for (const k of Object.keys(l)) {
          if (k === 'kaveh-a4' && Array.isArray(l[k]) && l[k].every((s: string) => /^(status|expiry_frame):/.test(s)))
            continue
          if (k.includes(opts.a0CharKey) || (prefix.length >= 4 && k.includes(prefix))) {
            if (opts.a0CharIdx !== undefined && aLeakRe.test(k) && !seenLeaks.has(`a:${k}`)) {
              seenLeaks.add(`a:${k}`)
              violations.push(`A0 leak in damage mod key=${k} (f=${e.frame})`)
            }
            if (opts.c0CharIdx !== undefined && cLeakRe.test(k) && !seenLeaks.has(`c:${k}`)) {
              seenLeaks.add(`c:${k}`)
              violations.push(`C0 leak in damage mod key=${k} (f=${e.frame})`)
            }
          }
        }
      }
    } else if (
      e.event === 'snapshot' &&
      opts.a0CharIdx !== undefined &&
      l['kaveh-a4']?.some((s: string) => s.startsWith('em:'))
    ) {
      violations.push(`A0 leak in Kaveh A4 EM (f=${e.frame})`)
    } else if (e.event === 'status') {
      const key = String(l.key ?? '')
      if (setupMarkers.has(key)) continue
      if (opts.a0CharIdx !== undefined && key === 'collei-burst' && e.ended - e.frame > 378) {
        violations.push(`A0 leak in Collei A4 burst extension (f=${e.frame})`)
      }
      if (opts.a0CharKey && key) {
        const prefix = opts.a0CharKey.replace(
          /^kamisato|^kaedehara|^sangonomiya|^shikanoin|^arataki|^kuki|^raiden|^yae|^yumemizuki/,
          '',
        )
        const matchesChar = key.includes(opts.a0CharKey) || (prefix.length >= 4 && key.includes(prefix))
        if (matchesChar) {
          if (opts.a0CharIdx !== undefined && aLeakRe.test(key) && !seenLeaks.has(`a:${key}`)) {
            seenLeaks.add(`a:${key}`)
            violations.push(`A0 leak in status key=${key} (f=${e.frame})`)
          }
          if (opts.c0CharIdx !== undefined && cLeakRe.test(key) && !seenLeaks.has(`c:${key}`)) {
            seenLeaks.add(`c:${key}`)
            violations.push(`C0 leak in status key=${key} (f=${e.frame})`)
          }
        }
      }
    } else if (e.event === 'energy') {
      const post = l.post_recovery ?? l.post_drain
      const maxE = l.max_energy
      if (typeof post === 'number' && (!Number.isFinite(post) || post < -1e-6)) {
        violations.push(`f=${e.frame} negative energy post=${post}`)
      }
      if (typeof post === 'number' && typeof maxE === 'number' && maxE > 0 && post > maxE + 1e-4) {
        violations.push(`f=${e.frame} energy ${post} > max_energy ${maxE}`)
      }
    } else if (e.event === 'heal') {
      const hp = l.current_hp
      const maxHp = l.max_hp
      const ratio = l.current_hp_ratio
      if (typeof hp === 'number' && hp > 0) {
        deadChars.delete(e.char_index)
      }
      if (typeof hp === 'number' && (!Number.isFinite(hp) || hp < -1e-6)) {
        violations.push(`f=${e.frame} negative hp=${hp}`)
      }
      if (typeof hp === 'number' && typeof maxHp === 'number' && hp > maxHp + 1e-2) {
        violations.push(`f=${e.frame} hp ${hp} > max_hp ${maxHp}`)
      }
      if (typeof ratio === 'number' && (!Number.isFinite(ratio) || ratio < -1e-6 || ratio > 1 + 1e-6)) {
        violations.push(`f=${e.frame} hp_ratio=${ratio} out of [0,1]`)
      }
    } else if (e.event === 'hurt') {
      const hp = l.current_hp
      if (typeof hp === 'number' && hp <= 0) {
        deadChars.add(e.char_index)
      }
    } else if (e.event === 'action' && opts.checkDeadActions) {
      if (deadChars.has(e.char_index) && l.action && String(e.msg).startsWith('executed ')) {
        // Hurt is logged before on-drain callbacks. C6 revivals set HP directly,
        // so an additional heal event is not required for a legitimate action.
        const hp = trace.players?.[e.char_index]?.findLast((p) => p.frame <= e.frame)?.data.hp
        if (hp > 0) deadChars.delete(e.char_index)
        else violations.push(`f=${e.frame} dead char ${e.char_index} ${e.msg}`)
      }
    }
    if (violations.length >= 10) break
  }

  return violations
}

const useCharge = (c: CharEntry) =>
  !['bow', 'claymore'].includes(c.weaponClass.toLowerCase()) && c.key !== 'tartaglia' && c.key !== 'prune'

function actionIfReady(c: CharEntry, action: string) {
  const conditions = [`.${c.key}.${action}.ready`]
  if (action === 'charge') conditions.push(`.${c.key}.normal > 1`)
  if (action === 'charge' && c.key === 'xilonen') conditions.push('.xilonen.nightsoul.state == 0')
  if (action === 'charge' && c.key === 'kamisatoayato') conditions.push('.kamisatoayato.status.soukaikanka == 0')
  if (action === 'skill' && c.key === 'kinich') conditions.push('.kinich.nightsoul.state == 0')
  if (action === 'dash' && c.key === 'lauma') conditions.push('.lauma.status.lauma-spirit-envoy == 0')
  return `if ${conditions.join(' && ')} { ${c.key} ${action}; }`
}

function makeSoloConfig(c: CharEntry, lvl: string, cons: number, talent: string): string {
  const weap = WEAPONS_BY_CLASS[c.weaponClass.toLowerCase()][0]
  const ele = c.element.toLowerCase()
  const helpers = [
    ['barbara', 'thrillingtalesofdragonslayers'],
    ['fischl', 'favoniuswarbow'],
    ['xiangling', 'favoniuslance'],
  ].filter(([k]) => k !== c.key)
  const lines = [
    'options iteration=1 duration=18 workers=1 swap_delay=12;',
    'target lvl=90 resist=0.1 pos=0,0 radius=1;',
    'target lvl=90 resist=0.1 pos=1.5,0 radius=1;',
    'energy every interval=60,90 amount=5;',
    'hurt every interval=120,180 amount=200,400 element=physical;',
    `${c.key} char lvl=${lvl} cons=${cons} talent=${talent};`,
    `${c.key} add weapon="${weap}" refine=1 lvl=90/90;`,
    `${c.key} add stats hp=4780 atk=311 er=0.8 cr=0.55 cd=1.0 em=120 atk%=0.466 hp%=0.25 def%=0.25 ${ele}%=0.466;`,
    ...helpers.flatMap(([k, w]) => [
      `${k} char lvl=90/90 cons=0 talent=6,6,6;`,
      `${k} add weapon="${w}" refine=1 lvl=90/90;`,
      `${k} add stats hp=4780 atk=311 er=0.5;`,
    ]),
    `active ${c.key};`,
    ...helpers.map(([k]) => `if .${k}.skill.ready { ${k} skill; }`),
    `for let i = 0; i < 4; i = i + 1 {`,
    actionIfReady(c, 'skill'),
    actionIfReady(c, 'burst'),
    `  ${c.key} attack:3;`,
    ...(useCharge(c) ? [actionIfReady(c, 'charge')] : []),
    actionIfReady(c, 'dash'),
    `}`,
  ]
  return lines.join('\n')
}

function makeStressConfig(seed: number): string {
  const rng = mulberry32(seed)
  const pick = <T>(a: T[]) => a[Math.floor(rng() * a.length)]
  const pool = [...CHARS]
  const team: (typeof CHARS)[number][] = []
  while (team.length < 4) {
    const idx = Math.floor(rng() * pool.length)
    team.push(pool.splice(idx, 1)[0])
  }
  const dmgMode = rng() < 0.4
  const dur = 12 + Math.floor(rng() * 10)
  // The parser enables damage mode when the target has HP.
  const hp = 150000 + Math.floor(rng() * 250000)
  const lines = [
    `options iteration=1 duration=${dur} damage_mode_duration=${dur} workers=1 swap_delay=12;`,
    `target lvl=95${dmgMode ? ' hp=' + hp : ''} resist=0.1 pos=0,0 radius=1;`,
    'energy every interval=80,140 amount=5;',
    'hurt every interval=120,240 amount=300,1200 element=physical;',
  ]
  const levels = ['1/20', '20/40', '50/60', '70/80', '90/90']
  for (const c of team) {
    const lvl = pick(levels)
    const cons = Math.floor(rng() * 7)
    const weap = pick(WEAPONS_BY_CLASS[c.weaponClass.toLowerCase()])
    const set = pick(SETS)
    const ele = c.element.toLowerCase()
    lines.push(`${c.key} char lvl=${lvl} cons=${cons} talent=6,6,6;`)
    lines.push(`${c.key} add weapon="${weap}" refine=${1 + Math.floor(rng() * 5)} lvl=90/90;`)
    lines.push(`${c.key} add set="${set}" count=4;`)
    lines.push(
      `${c.key} add stats hp=4780 atk=311 er=0.518 cr=0.55 cd=1.0 em=120 atk%=0.466 hp%=0.25 def%=0.25 ${ele}%=0.466;`,
    )
  }
  lines.push(`active ${team[0].key};`)
  for (let i = 0; i < 30; i++) {
    const c = pick(team)
    const act = pick(['skill', 'burst', 'attack:2', 'charge', 'dash'])
    if (act === 'charge' && useCharge(c)) lines.push(`${c.key} attack;`, actionIfReady(c, act))
    else if (act === 'charge' || act === 'attack:2') lines.push(`${c.key} attack:2;`)
    else lines.push(actionIfReady(c, act))
  }
  return lines.join('\n')
}

async function runPool<T>(items: T[], fn: (item: T, idx: number) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: JOBS }, async () => {
      while (true) {
        const i = next++
        if (i >= items.length) return
        await fn(items[i], i)
      }
    }),
  )
}

async function main() {
  const t0 = Date.now()
  console.log(`=== Phase 1: All ${CHARS.length} characters A0/C0, A6/C0 & A6/C6 invariant audit ===`)
  const phase1Issues: string[] = []
  let phase1Ok = 0

  await runPool(CHARS, async (c, idx) => {
    const a0Cfg = makeSoloConfig(c, '1/20', 0, '1,1,1')
    const c0Cfg = makeSoloConfig(c, '90/90', 0, '8,8,8')
    const c6Cfg = makeSoloConfig(c, '90/90', 6, '8,8,8')

    const [a0, c0, c6] = await Promise.all([
      replay(RUST_BIN, a0Cfg, 1000 + idx),
      replay(RUST_BIN, c0Cfg, 2000 + idx),
      replay(RUST_BIN, c6Cfg, 3000 + idx),
    ])

    let ok = true
    for (const [tag, res, cfg, seed, extra] of [
      ['A0/C0', a0, a0Cfg, 1000 + idx, { a0CharIdx: 0, c0CharIdx: 0, a0CharKey: c.key }],
      ['A6/C0', c0, c0Cfg, 2000 + idx, { c0CharIdx: 0, a0CharKey: c.key }],
      ['A6/C6', c6, c6Cfg, 3000 + idx, {}],
    ] as const) {
      if (res.kind !== 'ok') {
        phase1Issues.push(`[${c.key} ${tag}] ${res.kind}: ${res.reason}`)
        ok = false
        continue
      }
      const v = checkInvariants(res.trace, { label: `${c.key} ${tag}`, ...extra })
      if (wasm) {
        try {
          checkRust(wasm, cfg, seed, res)
        } catch (e) {
          v.push(e.message)
        }
      }
      if (v.length > 0) {
        phase1Issues.push(`[${c.key} ${tag}] ${v.join('; ')}`)
        ok = false
      }
    }
    if (ok) phase1Ok++
  })

  console.log(`Phase 1 done: ${phase1Ok}/${CHARS.length} clean (${phase1Issues.length} issues)`)
  for (const s of phase1Issues) console.log(`  ISSUE: ${s}`)

  console.log(`\n=== Phase 2: ${STRESS_COUNT} randomized stress teams ===`)
  const phase2Issues: string[] = []
  let phase2Ok = 0
  let rejected = 0
  let errors = 0
  let crashes = 0
  let goMatches = 0
  let violations = 0

  await runPool(
    Array.from({ length: STRESS_COUNT }, (_, i) => i + 1),
    async (i) => {
      const cfg = makeStressConfig(BASE_SEED + i)
      const [res, go] = await Promise.all([
        replay(RUST_BIN, cfg, i),
        compareGo ? replay(axisExecutable(), cfg, i) : null,
      ])
      const label = `stress #${i} input=${BASE_SEED + i} replay=${i}`
      if (wasm) {
        try {
          checkRust(wasm, cfg, i, res)
        } catch (e) {
          errors++
          phase2Issues.push(`[${label}] ${e.message}`)
          return
        }
      }
      if (res.kind === 'rejected' && (!go || (go.kind === 'rejected' && go.reason === res.reason))) {
        rejected++
        return
      }
      if (res.kind !== 'ok') {
        if (res.kind === 'crash') crashes++
        else errors++
        phase2Issues.push(`[${label}] ${res.kind}: ${res.reason}`)
        return
      }
      const v = checkInvariants(res.trace, { label, checkDeadActions: true })
      if (v.length) violations++
      if (go) {
        const issue = go.kind === 'ok' ? compareCombat(go.trace, res.trace) : `${go.kind}: ${go.reason}`
        if (!issue) goMatches++
        else if (wasm && go.kind === 'ok') console.log(`GO DIFF [${label}] ${issue}`)
        else v.push(`Go comparison: ${issue}`)
      }
      if (v.length > 0) {
        phase2Issues.push(`[${label}] ${v.join('; ')}`)
      } else {
        phase2Ok++
      }
    },
  )

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1)
  console.log(
    `Phase 2 done: ${phase2Ok}/${STRESS_COUNT} clean, ${rejected} rejected, ${errors} errors, ${crashes} crashes, ${violations} invariant violations in ${elapsed}s`,
  )
  if (compareGo) console.log(`Go comparison: ${goMatches} matched, ${STRESS_COUNT - rejected - goMatches} different`)
  for (const s of phase2Issues.slice(0, 30)) console.log(`  ISSUE: ${s}`)
  process.exit(phase1Issues.length || phase2Issues.length || (STRESS_COUNT > 0 && !phase2Ok) ? 1 : 0)
}

await main()

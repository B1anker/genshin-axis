import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getKqmSourceRoot } from '../scripts/build-sources.ts'
import { combatOverlay, rosterBinaries } from '../scripts/kqm.ts'
import { compile, standardBinaries, traceOverlay } from '../scripts/trace.ts'
import { loadCases, runBatchEngine, runObserverSeed } from '../scripts/compare-engines.ts'
import { parseSample } from '../lib/sample.ts'

const HANDOFF_PACK = '/Users/seavey/.codex/visualizations/2026/12/19/01a28c38-f5bf-79e3-ad14-6cb7fb69bfb6/engine-handoff'
const getCase19 = () => (loadCases(HANDOFF_PACK).find(c => c.id === '19') ?? loadCases().find(c => c.id === '19'))!

const near = (actual: number, expected: number, eps = 1e-3) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`)

const baseHeader = `options iteration=1 duration=45 workers=1 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;
energy every interval=30,60 amount=60;
`

const tempDirs: string[] = []
process.on('exit', () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

function compileExperimentalKqm(linnea: any) {
  const root = getKqmSourceRoot()
  const dir = mkdtempSync(join(tmpdir(), 'teyvat-linnea-'))
  tempDirs.push(dir)
  const suffix = process.platform === 'win32' ? '.exe' : ''
  const runner = join(dir, 'run' + suffix)
  const observer = join(dir, 'observe' + suffix)
  const overlay = combatOverlay(dir, { linnea })
  compile(root, dir, overlay, 'run', runner)
  compile(root, dir, traceOverlay(root, dir, overlay), 'observe', observer)
  return { runner, observer }
}

test('Illuga Tap & Hold E apply EM + DEF scaling (fixing Case 19 seed-1 F190 0-damage bug)', async () => {
  const kqm = rosterBinaries()
  assert.ok(kqm?.observer)

  const case19 = getCase19()
  const trace19 = await runObserverSeed(kqm.observer, case19.config, 1)
  const sample19 = parseSample(trace19, case19.team)
  const f190 = sample19.hits.find(
    (h: any) => h.frame === 190 && h.ability === 'Dawnbearing Songbird (Tap)'
  )
  assert.ok(f190, 'Expected Case 19 seed-1 F190 Dawnbearing Songbird (Tap)')
  near(f190.damage, 5498.786, 0.05)

  const cfg = `${baseHeader}
illuga char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
illuga add weapon="beginnersprotector" refine=1 lvl=1/20;
illuga add stats hp=4780 em=200 def=100;

barbara char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
barbara add weapon="apprenticesnotes" refine=1 lvl=1/20;
barbara add stats hp=4780;

active illuga;
illuga skill;
wait(930);
illuga skill[hold=1];
wait(60);
`
  const trace = await runObserverSeed(kqm.observer, cfg, 1)
  const sample = parseSample(trace)
  const tap = sample.hits.find((h: any) => h.ability === 'Dawnbearing Songbird (Tap)')
  const hold = sample.hits.find((h: any) => h.ability === 'Dawnbearing Songbird (Hold)')
  assert.ok(tap && hold)

  const tapDef = tap.calc.base_def * (1 + tap.calc.def_per) + tap.calc.flat_def
  const tapEm = tap.calc.em
  near(tap.calc.flat_dmg, 8.20352 * tapEm + 4.10176 * tapDef, 0.05)

  const holdDef = hold.calc.base_def * (1 + hold.calc.def_per) + hold.calc.flat_def
  const holdEm = hold.calc.em
  near(hold.calc.flat_dmg, 10.2544 * holdEm + 5.1272 * holdDef, 0.05)
  assert.ok(tap.damage > 2000 && hold.damage > tap.damage)
})

test('Linnea C2 buffs Hydro/Geo after non-Geo/Hydro slot 0, C3 boosts Skill level, C6 grants 18 Field Catalog stacks on E, and Q ticks heal active only', async () => {
  const kqm = rosterBinaries()
  assert.ok(kqm?.observer)

  // Slot 0 is Bennett (Pyro) at 50% HP; slots 1..3 are Linnea (C6 Geo), Columbina (Hydro), Zibai (Geo) at 50% HP.
  const cfg = `${baseHeader}
bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=50];
bennett add weapon="dullblade" refine=1 lvl=1/20;
bennett add stats hp=4780;

linnea char lvl=90/90 cons=6 talent=9,9,9 +params=[start_hp%=50];
linnea add weapon="huntersbow" refine=1 lvl=1/20;
linnea add stats hp=4780 def=800 er=1.5;

columbina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=50];
columbina add weapon="apprenticesnotes" refine=1 lvl=1/20;
columbina add stats hp=4780;

zibai char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=50];
zibai add weapon="dullblade" refine=1 lvl=1/20;
zibai add stats hp=4780;

active columbina;
columbina skill;
linnea skill;
wait(140);
// Trigger Moondrift Harmony via Heavy Overdrive Hammer, then cast Q and swap to Zibai
linnea burst;
zibai attack:3;
wait(260);
`
  const trace = await runObserverSeed(kqm.observer, cfg, 1)

  // 1. C6 c1OnSkill: first C1 consumption log after E must start from 18 stacks (leaving 16 after consuming 2 at C6), not 6!
  const c1Logs = trace.logs.filter(
    (e: any) =>
      e.event === 'pre_damage_mods' &&
      typeof e.logs?.['Field Catalog stacks left'] === 'number'
  )
  assert.ok(c1Logs.length > 0, 'Expected Linnea C1 Field Catalog consumption logs')
  assert.ok(
    c1Logs[0].logs['Field Catalog stacks left'] >= 16,
    `Expected C6 E cast to start at 18 stacks (>=16 left on first hit), got ${c1Logs[0].logs['Field Catalog stacks left']}`
  )

  // 2. C2 CRIT DMG (+0.40) must reach Zibai (slot 3) despite Bennett (Pyro) occupying slot 0!
  const zibaiModEvt = trace.logs.find(
    (e: any) =>
      e.event === 'damage' &&
      e.char_index === 3 &&
      JSON.stringify(e.logs?.status_mods ?? e.logs ?? {}).includes('linnea-c2')
  )
  const c2StatusEvt = trace.logs.find(
    (e: any) =>
      e.char_index === 3 &&
      JSON.stringify(e.logs ?? {}).includes('linnea-c2')
  )
  assert.ok(zibaiModEvt || c2StatusEvt, 'Expected Zibai (slot 3) to receive linnea-c2 after Pyro slot 0')

  // 3. Q Initial heal heals all 4 slots (0..3), whereas Q Tick heal only heals the active character!
  const initialHeals = trace.logs.filter(
    (e: any) =>
      e.event === 'heal' &&
      JSON.stringify(e).includes('Memo: Survival Guide in Extreme Conditions (Initial)')
  )
  const tickHeals = trace.logs.filter(
    (e: any) =>
      e.event === 'heal' &&
      JSON.stringify(e).includes('Memo: Survival Guide in Extreme Conditions (Tick)')
  )
  assert.equal(new Set(initialHeals.map((e: any) => e.char_index)).size, 4)
  assert.ok(tickHeals.length >= 2)
  const tickFrames = new Set(tickHeals.map((e: any) => e.frame))
  assert.equal(tickHeals.length, tickFrames.size)

  // 4. C3 SkillCon = 3: talent=9,9,9 at cons=6 gives Skill level 12 (skillHeavy[11] = 2.0 vs level 9 skillHeavy[8] = 1.7)
  const sample = parseSample(trace)
  const heavy = sample.hits.find((h: any) => h.ability === 'Lumi Heavy Overdrive Hammer')
  assert.ok(heavy, 'Expected Lumi Heavy Overdrive Hammer hit')
  near(heavy.calc.talent, 2.0, 1e-4)
})

test('Lunar-Crystallize multi-character contributions reconcile cleanly without double counting in parseSample', async () => {
  const kqm = rosterBinaries()
  assert.ok(kqm?.observer)
  const case19 = getCase19()
  const trace = await runObserverSeed(kqm.observer, case19.config, 1)
  const sample = parseSample(trace, case19.team)

  const lcrHits = sample.hits.filter((h: any) => h.ability === 'lunarcrystallize')
  assert.ok(lcrHits.length >= 15, `Expected >=15 lunarcrystallize hits in Case 19, got ${lcrHits.length}`)

  for (const hit of lcrHits) {
    assert.ok(Array.isArray(hit.contributors) && hit.contributors.length >= 2, `Missing contributors at F${hit.frame}`)
    const weightedSum = hit.contributors.reduce((acc: number, c: any) => acc + c.damage * c.mult, 0)
    near(weightedSum, hit.calc.flat_dmg, 1e-4)
  }

  // Total damage in sample equals exact sum of damage events (no contributor element events leaked as hits)
  const rawDamageEvents = trace.logs.filter(
    (e: any) => e.event === 'damage' && !('damage_pre_shield' in (e.logs ?? {})) && (e.logs?.target ?? 0) > 0
  )
  assert.equal(sample.hits.length, rawDamageEvents.length)
  const sumHits = sample.hits.reduce((acc: number, h: any) => acc + h.damage, 0)
  const rawSum = rawDamageEvents.reduce((acc: number, e: any) => acc + e.logs.damage, 0)
  near(sumHits, rawSum, 1e-3)
  if (typeof trace.total_damage === 'number') near(sumHits, trace.total_damage, 1e-2)
})

test('Linnea E/Q timing comparison covers E-only, E + fixed legal frame Q, and Case 19 rotation ablation', async () => {
  const kqm = rosterBinaries()
  assert.ok(kqm?.runner && kqm.observer)
  const std = standardBinaries()
  const exp = compileExperimentalKqm(true)

  // Case 1: Single E without Q (with Columbina Hydro + Zibai/Illuga Geo for Moondrifts)
  const eOnlyCfg = `${baseHeader}
columbina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
columbina add weapon="apprenticesnotes" refine=1 lvl=1/20;
columbina add stats hp=4780;

linnea char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
linnea add weapon="huntersbow" refine=1 lvl=1/20;
linnea add stats hp=4780 def=1000;

illuga char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
illuga add weapon="beginnersprotector" refine=1 lvl=1/20;
illuga add stats hp=4780;

zibai char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zibai add weapon="dullblade" refine=1 lvl=1/20;
zibai add stats hp=4780;

active columbina;
columbina skill;
illuga skill;
linnea skill;
wait(700);
`
  // Case 2: E followed by fixed legal frame Q (wait until F160 so both 15f and 20f cancel lockouts cast Q on the exact same frame!)
  const fixedEqCfg = `${baseHeader}
columbina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
columbina add weapon="apprenticesnotes" refine=1 lvl=1/20;
columbina add stats hp=4780;

linnea char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
linnea add weapon="huntersbow" refine=1 lvl=1/20;
linnea add stats hp=4780 def=1000;

illuga char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
illuga add weapon="beginnersprotector" refine=1 lvl=1/20;
illuga add stats hp=4780;

zibai char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zibai add weapon="dullblade" refine=1 lvl=1/20;
zibai add stats hp=4780;

active columbina;
columbina skill;
illuga skill;
linnea skill;
wait(150 - f());
linnea burst;
wait(700);
`

  const [kqmE, expE, kqmEQ, expEQ] = await Promise.all([
    runObserverSeed(kqm.observer, eOnlyCfg, 1),
    runObserverSeed(exp.observer, eOnlyCfg, 1),
    runObserverSeed(kqm.observer, fixedEqCfg, 1),
    runObserverSeed(exp.observer, fixedEqCfg, 1),
  ])

  const lumiFrames = (trace: any) =>
    parseSample(trace)
      .hits.filter((h: any) => h.index === 1 && h.ability.startsWith('Lumi '))
      .map((h: any) => `${h.frame}:${h.ability}`)

  const eCastKqm = kqmE.logs.find((e: any) => e.event === 'action' && e.char_index === 1 && e.logs?.action === 'skill').frame
  const firstHeavyKqmE = parseSample(kqmE).hits.find((h: any) => h.ability === 'Lumi Heavy Overdrive Hammer')!.frame
  const firstHeavyExpE = parseSample(expE).hits.find((h: any) => h.ability === 'Lumi Heavy Overdrive Hammer')!.frame
  // Case 1: KQM summons Lumi first hit at E+114f (318f cycle), experimental profile at E+170f (274f cycle)
  assert.equal(firstHeavyKqmE - eCastKqm, 114)
  assert.equal(firstHeavyExpE - eCastKqm, 170)

  // Case 2: On fixed legal frame Q (cast 32f after E in KQM / 25f+ after E in exp), KQM keeps E's E+114f hit (duration refresh),
  // while experimental burstResummon cancels E's summon and delays first hit to Q+214f!
  const qCastKqm = kqmEQ.logs.find((e: any) => e.event === 'action' && e.char_index === 1 && e.logs?.action === 'burst').frame
  const qCastExp = expEQ.logs.find((e: any) => e.event === 'action' && e.char_index === 1 && e.logs?.action === 'burst').frame
  const firstHeavyKqmEQ = parseSample(kqmEQ).hits.find((h: any) => h.ability === 'Lumi Heavy Overdrive Hammer')!.frame
  const firstHeavyExpEQ = parseSample(expEQ).hits.find((h: any) => h.ability === 'Lumi Heavy Overdrive Hammer')!.frame
  assert.equal(qCastKqm, 150)
  assert.equal(qCastExp, 150)
  assert.equal(firstHeavyKqmEQ - eCastKqm, 114)
  assert.equal(firstHeavyExpEQ - qCastExp, 214)

  if (std?.observer) {
    const [stdE, stdEQ] = await Promise.all([
      runObserverSeed(std.observer, eOnlyCfg, 1),
      runObserverSeed(std.observer, fixedEqCfg, 1),
    ])
    assert.deepEqual(lumiFrames(expE), lumiFrames(stdE))
    assert.deepEqual(lumiFrames(expEQ), lumiFrames(stdEQ))
  }

  // Case 3: Full Case 19 rotation batch comparison
  const case19 = getCase19()
  const [kqm19, exp19] = await Promise.all([
    runBatchEngine(kqm.runner, case19.config, 1),
    runBatchEngine(exp.runner, case19.config, 1),
  ])
  assert.ok(kqm19.ok && exp19.ok)
  if (kqm19.ok && exp19.ok) {
    let refMean = 67224.9912
    if (std?.runner) {
      const std19 = await runBatchEngine(std.runner, case19.config, 1)
      assert.ok(std19.ok)
      if (std19.ok) refMean = std19.mean
    }
    const kqmVsStdPct = Math.abs((kqm19.mean / refMean - 1) * 100)
    const expVsStdPct = Math.abs((exp19.mean / refMean - 1) * 100)
    // Experimental Linnea timing switches eliminate ~79% of Case 19's 3.35% delta (down to ~0.70%, <1.5 Monte Carlo SE)
    assert.ok(
      expVsStdPct < 1.0 && expVsStdPct < kqmVsStdPct * 0.25,
      `Expected experimental Linnea timing profile <1.0% (vs KQM ${kqmVsStdPct.toFixed(4)}%), got ${exp19.mean} (${expVsStdPct.toFixed(4)}%)`
    )
  }
}, 45000)

import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { axisExecutable } from '../lib/axis.ts'
import { replayTrace } from '../scripts/validation/probe.ts'
import { parseSample } from '../lib/sample.ts'

const case19 = readFileSync(new URL('../docs/engine/inputs/19.txt', import.meta.url), 'utf8')
const play = (config: string) => replayTrace(axisExecutable(), config, 1)

const near = (actual: number, expected: number, eps = 1e-3) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`)

const baseHeader = `options iteration=1 duration=45 workers=1 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;
energy every interval=30,60 amount=60;
`

test('Illuga Tap & Hold E apply EM + DEF scaling (fixing Case 19 seed-1 F190 0-damage bug)', () => {

  const trace19 = play(case19)
  const sample19 = parseSample(trace19)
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
  const trace = play(cfg)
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

test('Linnea C2 buffs Hydro/Geo after non-Geo/Hydro slot 0, C3 boosts Skill level, C6 grants 18 Field Catalog stacks on E, and Q ticks heal active only', () => {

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
  const trace = play(cfg)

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

test('Lunar-Crystallize multi-character contributions reconcile cleanly without double counting in parseSample', () => {
  const trace = play(case19)
  const sample = parseSample(trace)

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

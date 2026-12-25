import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { axisExecutable } from '../lib/node/axis.ts'
import { loadCases, runBatchEngine, runObserverSeed } from '../scripts/compare-engines.ts'
import { parseSample } from '../lib/sample.ts'

const near = (actual: number, expected: number, eps = 1e-4) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`)

const baseHeader = `options iteration=1 duration=60 workers=1 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;
energy every interval=30,60 amount=60;
`

function kaguraModLines(logs: any[], frame: number, charIndex = 0): string[] {
  const evt = logs.find(
    (e) => e.event === 'damage' && e.frame === frame && e.char_index === charIndex && e.logs?.pre_damage_mods,
  )
  const mods: any[] = evt?.logs?.pre_damage_mods ?? []
  const idx = mods.indexOf('kaguras-verity')
  return idx >= 0 && Array.isArray(mods[idx + 1]) ? mods[idx + 1] : []
}

test('Case 17 seed 1 frame 533 and 160-seed batch apply Kagura Stellar-Conduct bonus without double counting', async () => {
  const binary = axisExecutable()
  assert.ok(binary)
  const case17 = loadCases().find((c) => c.id === '17')!

  const trace = await runObserverSeed(binary, case17.config, 1)
  const sample = parseSample(trace, case17.team)
  const hit533 = sample.hits.find((h: any) => h.frame === 533 && h.ability === 'Sesshou Sakura (Stellar-Conduct)')
  assert.ok(hit533, 'Expected frame 533 Sesshou Sakura (Stellar-Conduct)')
  assert.equal(hit533.crit, false)
  near(hit533.calc.reaction_mods?.['kaguras-verity-stellar'] ?? 0, 0.36)
  near(hit533.calc.react_bonus, 0.36)
  near(hit533.calc.ele_per, 0)
  near(hit533.calc.bonus_dmg, 0)
  near(hit533.damage, 5934.4056, 0.05)

  const batch = await runBatchEngine(binary, case17.config, 1)
  assert.equal(batch.ok, true)
  if (batch.ok) {
    const relDiff = Math.abs((batch.mean / 34673.16378 - 1) * 100)
    assert.ok(
      relDiff < 0.05,
      `Expected Case 17 KQM mean within 0.05% of 34673.16, got ${batch.mean} (${relDiff.toFixed(4)}%)`,
    )
  }
})

test('Kagura covers 0-3 stacks, 24s (1440f) refresh/expiry, R1 vs R5, off-field persistence, and no teammate leakage', async () => {
  const binary = axisExecutable()
  assert.ok(binary)

  for (const [refine, step] of [
    [1, 0.12],
    [5, 0.24],
  ] as const) {
    const cfg = `${baseHeader}
yaemiko char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
yaemiko add weapon="kagurasverity" refine=${refine} lvl=90/90;
yaemiko add stats hp=4780 atk=311 cr=1.0;

aethercryo char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
aethercryo add weapon="dullblade" refine=1 lvl=1/20;
aethercryo add stats hp=4780;

diona char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
diona add weapon="huntersbow" refine=1 lvl=1/20;
diona add stats hp=4780;

barbara char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
barbara add weapon="apprenticesnotes" refine=1 lvl=1/20;
barbara add stats hp=4780;

active yaemiko;
yaemiko attack;
wait(40);
// 1 stack at ~F55
yaemiko skill;
yaemiko attack;
wait(50);
// 2 stacks
yaemiko skill;
yaemiko attack;
wait(50);
// 3 stacks
yaemiko skill;
yaemiko attack;
// Swap off-field WITHOUT triggering Polestar Field first so >960f (16s+) Sakura ticks test pure Kagura ele_per & bonus_dmg
barbara attack;
wait(1010);
// Now trigger Polestar Field (>1050f after Yae's 3rd E, still <1440f) to verify off-field Stellar-Conduct at 16s..24s
aethercryo skill, burst;
// Teammate skill casts must not refresh Yae's Kagura timer
diona skill;
// Wait past 1440f total from Yae's 3rd E AND past Polestar Field expiry so stacks expire cleanly
wait(1050);
yaemiko attack;
wait(35);
// New E after expiry must reset to 1 stack, not 3
yaemiko skill;
yaemiko attack;
wait(100);
`
    const trace = await runObserverSeed(binary, cfg, 1)
    const sample = parseSample(trace)
    const yaeSkillActions = trace.logs.filter(
      (e: any) => e.event === 'action' && e.char_index === 0 && e.logs?.action === 'skill',
    )
    assert.ok(yaeSkillActions.length >= 4, `Expected >=4 Yae skill casts, got ${yaeSkillActions.length}`)
    const thirdSkillFrame = yaeSkillActions[2].frame
    const fourthSkillFrame = yaeSkillActions[3].frame
    const polestarTriggerFrame = trace.logs.find(
      (e: any) => e.event === 'action' && e.char_index === 1 && e.logs?.action === 'skill',
    )!.frame

    const yaeHits = sample.hits.filter((h: any) => h.index === 0)
    const normals = yaeHits.filter((h: any) => h.ability.startsWith('Normal'))
    assert.ok(normals.length >= 6, `Expected >=6 Yae normals, got ${normals.length}`)

    // 0 stacks: no ele_per, no bonus_dmg
    near(normals[0].calc.ele_per, 0)
    near(normals[0].calc.bonus_dmg, 0)
    // 1 stack & 2 stacks: Normal gets 0 All-Elemental DMG
    near(normals[1].calc.ele_per, 0)
    near(normals[2].calc.ele_per, 0)
    // 3 stacks: Normal gets +1*step All-Elemental DMG
    near(normals[3].calc.ele_per, step)

    // Skill ticks between 1 stack, 2 stacks, 3 stacks:
    const ticks = yaeHits.filter((h: any) => h.ability === 'Sesshou Sakura Tick')
    assert.ok(
      ticks.some((h: any) => Math.abs(h.calc.bonus_dmg - step) < 1e-4),
      `Missing 1-stack tick (${step})`,
    )
    assert.ok(
      ticks.some((h: any) => Math.abs(h.calc.bonus_dmg - 2 * step) < 1e-4),
      `Missing 2-stack tick (${2 * step})`,
    )
    // At 3 stacks, Sakura Tick gets 3*step Skill DMG + 1*step Electro DMG = 4*step total, including after >960f off-field (before Polestar Field)!
    const lateTicks = ticks.filter((h: any) => h.frame > thirdSkillFrame + 960 && h.frame < polestarTriggerFrame)
    assert.ok(
      lateTicks.length > 0,
      `Expected Sakura ticks between ${thirdSkillFrame + 960} and ${polestarTriggerFrame}`,
    )
    near(lateTicks[0].calc.ele_per, step)
    near(lateTicks[0].calc.bonus_dmg, 4 * step)

    // Off-field Stellar-Conduct between 16s and 24s still gets 3*step reaction bonus
    const stellar = yaeHits.filter(
      (h: any) =>
        h.ability === 'Sesshou Sakura (Stellar-Conduct)' &&
        h.frame > thirdSkillFrame + 960 &&
        h.frame < thirdSkillFrame + 1440,
    )
    assert.ok(stellar.length > 0, 'Expected off-field Stellar-Conduct hit between 16s and 24s')
    near(stellar[0].calc.react_bonus, 3 * step)
    near(stellar[0].calc.reaction_mods?.['kaguras-verity-stellar'] ?? 0, 3 * step)

    // Teammate Stellar-Conduct gets 0 from Yae's Kagura
    const travelerStellar = sample.hits.filter((h: any) => h.index === 1 && h.reaction === 'stellar-conduct')
    assert.ok(travelerStellar.length > 0)
    near(travelerStellar[0].calc.react_bonus, 0)

    // After >1440f expiry: kaguras-verity mod is absent before 4th E, and next single E grants 1 stack (1*step on Skill, 0 on Normal)
    const afterExpiryBeforeReset = normals.filter(
      (h: any) => h.frame > thirdSkillFrame + 1440 && h.frame < fourthSkillFrame,
    )
    assert.ok(afterExpiryBeforeReset.length >= 1)
    assert.equal(kaguraModLines(trace.logs, afterExpiryBeforeReset[0].frame, 0).length, 0)

    const afterResetNormals = normals.filter((h: any) => h.frame > fourthSkillFrame)
    assert.ok(afterResetNormals.length >= 1)
    const resetModLines = kaguraModLines(trace.logs, afterResetNormals[0].frame, 0)
    assert.ok(!resetModLines.some((s) => s.startsWith('electro%:') && !s.endsWith('0')))

    const resetTick = ticks.filter((h: any) => h.frame > fourthSkillFrame)
    assert.ok(resetTick.length > 0)
    near(resetTick[0].calc.bonus_dmg - resetTick[0].calc.ele_per, step)
  }
})

test('Kagura works on other catalyst characters, omits non-Stellar reactions, and never grants Physical DMG% at 3 stacks', async () => {
  const binary = axisExecutable()
  assert.ok(binary)

  // Lisa Tap E has 1s CD; Mona Q has an initial Physical (0 dmg) hit; Anemo resonance + Chongyun C2 lets Mona reach 3 stacks too,
  // while Lisa with Kagura tests another catalyst character + Electro-Charged (non-Stellar reaction) + pre_damage_mods Physical check.
  const cfg = `${baseHeader}
lisa char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
lisa add weapon="kagurasverity" refine=1 lvl=90/90;
lisa add stats hp=4780 atk=311;

mona char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
mona add weapon="kagurasverity" refine=1 lvl=90/90;
mona add stats hp=4780 atk=311 er=1.5;

chongyun char lvl=90/90 cons=2 talent=9,9,9 +params=[start_hp%=100];
chongyun add weapon="wastergreatsword" refine=1 lvl=1/20;
chongyun add stats hp=4780;

jean char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
jean add weapon="dullblade" refine=1 lvl=1/20;
jean add stats hp=4780;

active chongyun;
chongyun skill;
// Mona E CD 12s * 0.85 = 10.2s -> 3 stacks within 24s, then Q emits Physical illusory bubble hit
mona skill;
lisa skill;
wait(75);
lisa skill;
wait(75);
lisa skill;
lisa attack;
wait(490);
mona skill;
wait(500);
chongyun skill;
wait(140);
mona skill;
mona burst;
mona attack;
lisa attack;
wait(60);
`
  const trace = await runObserverSeed(binary, cfg, 1)
  const sample = parseSample(trace)

  // Lisa at 3 stacks: Skill hit has +0.48 (0.36 + 0.12), Normal has +0.12 Electro%, pre_damage_mods has NO phys%
  const lisaThreeStackNormal = sample.hits.find((h: any) => h.index === 0 && h.ability.startsWith('Normal'))
  assert.ok(lisaThreeStackNormal)
  near(lisaThreeStackNormal.calc.ele_per, 0.12)
  const modLines = kaguraModLines(trace.logs, lisaThreeStackNormal.frame, 0)
  assert.ok(
    modLines.some((s) => s.startsWith('electro%:')),
    'Expected electro% in 3-stack Kagura mod',
  )
  assert.ok(
    !modLines.some((s) => s.startsWith('phys%:')),
    `3-stack Kagura must NOT grant phys%: ${modLines.join(', ')}`,
  )

  // Non-stellar reaction (Electro-Charged triggered by Lisa at 3 stacks) gets 0 Kagura reaction bonus
  const ecHit = sample.hits.find((h: any) => h.index === 0 && h.ability === 'electrocharged')
  assert.ok(ecHit, 'Expected Lisa Electro-Charged hit')
  assert.ok(!JSON.stringify(ecHit.calc?.reaction_flat_mods ?? {}).includes('kaguras-verity'))

  // Mona at 3 stacks: Hydro attack gets +0.12 Hydro% from Kagura (on top of Mona A4 = 2.82 * 0.20 = 0.564 -> 0.684),
  // while Mona's Physical bubble-apply hit gets 0 ele_per (no PhyP!)
  const monaHydroNormal = sample.hits.find(
    (h: any) => h.index === 1 && h.ability.startsWith('Normal') && h.frame > 1300,
  )
  assert.ok(monaHydroNormal, 'Expected Mona Hydro normal at 3 stacks')
  near(monaHydroNormal.calc.ele_per, 0.564 + 0.12)
  const monaModLines = kaguraModLines(trace.logs, monaHydroNormal.frame, 1)
  assert.ok(monaModLines.some((s) => s.startsWith('hydro%: 0.12')))
  assert.ok(!monaModLines.some((s) => s.startsWith('phys%:')))

  const monaPhysHit = sample.hits.find((h: any) => h.index === 1 && h.element === 'physical' && h.frame > 1300)
  assert.ok(monaPhysHit, 'Expected Mona Physical hit during 3-stack Burst')
  near(monaPhysHit.calc.ele_per, 0)
})

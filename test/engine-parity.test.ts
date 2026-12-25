import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyRuntime } from '../lib/node/axis.ts'
import {
  compareAll,
  findFirstDivergence,
  loadCases,
  runBatchEngine,
  runObserverSeed,
} from '../scripts/compare-engines.ts'

test('read 22 frozen teams and only the 17 available standard baselines', () => {
  const cases = loadCases()
  assert.equal(cases.length, 22)
  assert.equal(new Set(cases.map((c) => c.sha256)).size, 22)
  assert.equal(cases.filter((c) => c.originalRoute === 'kqm' && !c.standard).length, 5)
  assert.equal(cases.filter((c) => c.originalRoute === 'standard' && c.standard).length, 17)
  for (const c of cases) {
    assert.match(c.config, /^options iteration=160 duration=60 workers=2 /)
    assert.equal(c.team.length, 4)
  }
  assert.equal(cases[0].team[0].id, 'raidenshogun')
  assert.equal(cases[0].team[0].level, 90)
  assert.equal(cases[0].team[0].cons, 0)
  assert.equal(cases[18].standard.mean, 67224.99120276638)
  assert.equal(cases[18].kqm.mean, 69478.81565899696)
})

test('reject any change to a frozen input before simulation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'axis-frozen-'))
  try {
    const source = new URL('../docs/engine/', import.meta.url)
    for (const file of ['teams.tsv', 'standard.tsv', 'results.tsv'])
      copyFileSync(new URL(file, source), join(dir, file))
    cpSync(new URL('inputs/', source), join(dir, 'inputs'), { recursive: true })
    writeFileSync(join(dir, 'inputs/19.txt'), '')
    assert.throws(() => loadCases(dir), /输入哈希不匹配 19/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a single verified Axis compares both original paths without any old binary', async () => {
  const report = await compareAll({ onlyCases: ['01', '05', '19'] })
  assert.equal(report.artifacts.axis, verifyRuntime().buildId)
  assert.equal(report.artifacts.standardObserver, null)
  assert.equal(report.artifacts.kqmObserver, null)
  const [national, extended, crystal] = report.cases
  for (const c of report.cases) {
    assert.equal(c.axis.n, 160)
    assert.equal(c.axis.seconds, 60)
    assert.equal(c.axis.chars.length, 4)
    assert.ok(c.replay.hits > 50)
    assert.equal(c.replay.kqmToAxis, null)
  }
  assert.equal(national.replay.hits, national.kqm.hits)
  assert.ok(Math.abs(national.axis.mean - national.kqm.mean) < 1e-8)
  assert.ok(Math.abs(national.axis.sd - national.kqm.sd) < 1e-8)
  assert.ok(Math.abs(national.standardToAxis.percent) < 0.05)
  assert.ok(national.axis.chars[0].burst > 0)
  assert.ok(Object.keys(national.axis.chars[0].sources).length > 0)
  assert.equal(extended.standardToAxis, null)
  // Frozen 05 predates the measured crown and anchor timing. Keep its
  // original comparison intact and pin the resulting extra contacts.
  assert.equal(extended.kqm.hits, 249)
  assert.equal(extended.replay.hits, 252)
  assert.ok(Math.abs(extended.kqmToAxis.dps - 1749.4646662561572) < 1e-8)
  assert.ok(Math.abs(crystal.standardToKqm.percent - 3.3527) < 0.0001)
  assert.equal(crystal.kqmToAxis.dps, crystal.axis.mean - crystal.kqm.mean)
  const failure = await runBatchEngine(verifyRuntime().runner, 'invalid {}')
  assert.equal(failure.ok, false)
  if (failure.ok === false) assert.ok(failure.error.length > 0)
}, 30000)

test('identical replays stay aligned and record the first changed CRIT DMG event', async () => {
  const case01 = loadCases()[0]
  const trace = await runObserverSeed(verifyRuntime().runner, case01.config)
  const copy = structuredClone(trace)
  const equal = findFirstDivergence(trace, copy, case01.team)
  assert.equal(equal.matched, true)
  assert.equal(equal.referenceHitCount, case01.kqm.hits)
  const calc = copy.logs.find((e) => e.frame === 513 && e.char_index === 0 && e.event === 'calc' && e.logs.is_crit)
  assert.ok(calc)
  // Disturb the copied observation only, leaving all inputs and damage unchanged.
  calc.logs.cd += 0.01
  const diff = findFirstDivergence(trace, copy, case01.team)
  assert.equal(diff.firstDivergence?.stage, 'crit_dmg')
  assert.equal(diff.firstDivergence?.actor, 'raidenshogun')
  assert.equal(diff.firstDivergence?.frame, 513)
  assert.equal(diff.firstDivergence?.reference.damage, diff.firstDivergence?.candidate.damage)
})

test('detect final damage drift and same-frame event reorder even at identical pre-crit damage', () => {
  const national = loadCases()[0]
  const makeSingleHitTrace = (finalDamage: number) => ({
    seed: 1,
    logs: [
      {
        frame: 100,
        event: 'damage',
        char_index: 0,
        msg: 'slash',
        logs: { target: 1, abil: 'Musou Shinsetsu', damage: finalDamage, crit: true, ele: 'electro', 'attack-tag': 3 },
      },
      {
        frame: 100,
        event: 'calc',
        char_index: 0,
        msg: 'slash',
        logs: {
          target: 1,
          abil: 'Musou Shinsetsu',
          damage: finalDamage,
          pre_crit_dmg: 6875.36,
          cr: 0.75,
          cd: 1.354,
          bonus_dmg: 0.466,
          ele_per: 0.466,
        },
      },
    ],
  })
  const fallbackDiff = findFirstDivergence(makeSingleHitTrace(16184.61), makeSingleHitTrace(20626.09), national.team)
  assert.equal(fallbackDiff.matched, false)
  assert.equal(fallbackDiff.firstDivergence?.stage, 'final_dmg')
  const first = makeSingleHitTrace(100)
  const second = structuredClone(first)
  for (const e of second.logs) e.logs.target = 2
  const reorder = findFirstDivergence(
    { logs: [...first.logs, ...second.logs] },
    { logs: [...second.logs, ...first.logs] },
    national.team,
  )
  assert.equal(reorder.firstDivergence?.stage, 'hit_order')
})

test('distinguish an action lock from energy, cooldown, and charge differences', () => {
  const team = [{ id: 'columbina' }, { id: 'linnea' }, { id: 'illuga' }, { id: 'zibai' }]
  const makeActionTrace = ({
    qFrame,
    energyBefore250,
    untilBefore250 = 0,
    chargesBefore250 = 1,
  }: {
    qFrame: number
    energyBefore250: number
    untilBefore250?: number
    chargesBefore250?: number
  }) => ({
    seed: 1,
    bursts: [
      [],
      [
        {
          frame: 0,
          data: {
            value: energyBefore250,
            max: 60,
            need: 60,
            mode: 'normal',
            until: untilBefore250,
            charges: chargesBefore250,
            ready: energyBefore250 >= 60 && untilBefore250 <= 0 && chargesBefore250 > 0,
          },
        },
      ],
      [],
      [],
    ],
    decisions: [
      {
        frame: qFrame,
        index: 1,
        cast: true,
        value: 60,
        max: 60,
        need: 60,
        mode: 'normal',
        until: 0,
        charges: 1,
        ready: true,
      },
    ],
    logs: [
      { frame: 235, event: 'action', char_index: 1, msg: 'executed skill', logs: { action: 'skill' } },
      { frame: qFrame, event: 'action', char_index: 1, msg: 'executed burst', logs: { action: 'burst' } },
    ],
  })

  const stdReadyAt250 = makeActionTrace({ qFrame: 250, energyBefore250: 60 })

  // 1. Same resources (60/60, 0 CD, 1 charge) but Q cast at F255 -> action_lock (NOT resource_cd)
  const lockDiff = findFirstDivergence(stdReadyAt250, makeActionTrace({ qFrame: 255, energyBefore250: 60 }), team)
  assert.equal(lockDiff.firstDivergence?.stage, 'action_lock')
  assert.equal(lockDiff.firstDivergence?.checks.cause, 'action_lock')

  // 2. Energy deficit at F250 (52/60 vs 60/60) -> resource_cd (energy)
  const energyDiff = findFirstDivergence(stdReadyAt250, makeActionTrace({ qFrame: 255, energyBefore250: 52 }), team)
  assert.equal(energyDiff.firstDivergence?.stage, 'resource_cd')
  assert.equal(energyDiff.firstDivergence?.checks.cause, 'energy')

  // 3. Remaining cooldown at F250 (until=255 -> cdLeft=5f vs 0f) -> resource_cd (cooldown)
  const cdDiff = findFirstDivergence(
    stdReadyAt250,
    makeActionTrace({ qFrame: 255, energyBefore250: 60, untilBefore250: 255, chargesBefore250: 0 }),
    team,
  )
  assert.equal(cdDiff.firstDivergence?.stage, 'resource_cd')
  assert.equal(cdDiff.firstDivergence?.checks.cause, 'cooldown')

  // 4. Zero charges without pending until timer -> resource_cd (charges)
  const chargesDiff = findFirstDivergence(
    stdReadyAt250,
    makeActionTrace({ qFrame: 255, energyBefore250: 60, untilBefore250: 0, chargesBefore250: 0 }),
    team,
  )
  assert.equal(chargesDiff.firstDivergence?.stage, 'resource_cd')
  assert.equal(chargesDiff.firstDivergence?.checks.cause, 'charges')
})

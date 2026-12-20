import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { findFirstDivergence, loadCases, runBatchEngine, runObserverSeed } from '../scripts/compare-engines.ts'
import { standardBinaries } from '../scripts/trace.ts'
import { rosterBinaries } from '../scripts/kqm.ts'

const std = standardBinaries()
const kqm = rosterBinaries()

test('loadCases generates all 22 deterministic preset configs with 60s and 160 iterations', () => {
  const cases = loadCases()
  assert.equal(cases.length, 22)
  assert.equal(new Set(cases.map(c => c.id)).size, 22)
  assert.equal(new Set(cases.map(c => c.sha256)).size, 22)
  assert.equal(cases.filter(c => c.originalRoute === 'kqm').length, 5)
  assert.equal(cases.filter(c => c.originalRoute === 'standard').length, 17)
  for (const c of cases) {
    assert.match(c.config, /^options iteration=160 duration=60 /)
    assert.equal(c.team.length, 4)
  }
})

test('offline engine comparison bypasses routing, records breakdown/errors, and aligns seed-1 hits chronologically', async () => {
  assert.ok(kqm?.runner && kqm.observer, 'KQM binaries must be ready')
  const cases = loadCases()
  const national = cases.find(c => c.id === '01')!
  const extendedOnly = cases.find(c => c.id === '05')!

  const kqmNational = await runBatchEngine(kqm.runner, national.config, 1)
  assert.equal(kqmNational.ok, true)
  if (kqmNational.ok) {
    assert.equal(kqmNational.n, 160)
    assert.equal(kqmNational.seconds, 60)
    assert.equal(kqmNational.chars.length, 4)
    assert.ok(kqmNational.chars[0].burst > 0)
    assert.ok(Object.keys(kqmNational.chars[0].sources).length > 0)
  }

  if (std?.runner && std.observer) {
    const stdNational = await runBatchEngine(std.runner, national.config, 1)
    assert.equal(stdNational.ok, true)
    if (stdNational.ok && kqmNational.ok) {
      const pct = Math.abs((kqmNational.mean / stdNational.mean - 1) * 100)
      assert.ok(pct < 0.05, `National team parity drifted: ${pct}%`)
    }

    const stdExtended = await runBatchEngine(std.runner, extendedOnly.config, 1)
    assert.equal(stdExtended.ok, false)
    if (!stdExtended.ok) {
      assert.ok(stdExtended.error.length > 0)
    }

    const [stdTrace, kqmTrace] = await Promise.all([
      runObserverSeed(std.observer, national.config, 1),
      runObserverSeed(kqm.observer, national.config, 1),
    ])
    const diff = findFirstDivergence(stdTrace, kqmTrace, national.team)
    assert.ok(diff.stdActionCount > 10 && diff.kqmActionCount > 10)
    assert.ok(diff.stdHitCount > 50 && diff.kqmHitCount > 50)
  }
})

test('findFirstDivergence catches CRIT DMG and final damage differences even when pre_crit_dmg and crit boolean are identical', async () => {
  assert.ok(kqm?.observer, 'KQM observer must be ready')
  const national = loadCases().find(c => c.id === '01')!

  // Controlled Raiden experiment from code review:
  // Config A has total CRIT DMG 135.4% (0.50 base + 0.854 stats); Config B raises total CRIT DMG to 200% (0.50 base + 1.50 stats).
  const configB = national.config.replace(/^(raidenshogun add stats .*?\bcd=)([0-9.]+)/m, '$11.5')
  assert.notEqual(configB, national.config)

  const [traceA, traceB] = await Promise.all([
    runObserverSeed(kqm.observer, national.config, 1),
    runObserverSeed(kqm.observer, configB, 1),
  ])
  const diff = findFirstDivergence(traceA, traceB, national.team)
  assert.equal(diff.matched, false)
  assert.ok(diff.firstDivergence)
  assert.equal(diff.firstDivergence.frame, 513)
  assert.equal(diff.firstDivergence.actor, 'raidenshogun')
  assert.equal(diff.firstDivergence.stage, 'crit_dmg')
  assert.ok(Math.abs(diff.firstDivergence.standard.pre_crit_dmg - 6875.36) < 0.05)
  assert.ok(Math.abs(diff.firstDivergence.kqm.pre_crit_dmg - 6875.36) < 0.05)
  assert.equal(diff.firstDivergence.standard.crit, true)
  assert.equal(diff.firstDivergence.kqm.crit, true)
  assert.ok(Math.abs(diff.firstDivergence.standard.damage - 16184.61) < 0.05)
  assert.ok(Math.abs(diff.firstDivergence.kqm.damage - 20626.09) < 0.05)

  // Final-damage fallback guard: even if every calc field is equal, differing final damage must never return matched: true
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
  const fallbackDiff = findFirstDivergence(
    makeSingleHitTrace(16184.61),
    makeSingleHitTrace(20626.09),
    national.team
  )
  assert.equal(fallbackDiff.matched, false)
  assert.equal(fallbackDiff.firstDivergence?.stage, 'final_dmg')
})

test('findFirstDivergence independently distinguishes action_lock from energy, cooldown, and charge differences', async () => {
  assert.ok(kqm?.observer, 'KQM observer must be ready')
  const case19 = loadCases().find(c => c.id === '19')!

  if (std?.observer) {
    const [std19, kqm19] = await Promise.all([
      runObserverSeed(std.observer, case19.config, 1),
      runObserverSeed(kqm.observer, case19.config, 1),
    ])
    const diff19 = findFirstDivergence(std19, kqm19, case19.team)
    assert.equal(diff19.matched, false)
    assert.ok(diff19.firstDivergence)
    assert.equal(diff19.firstDivergence.frame, 250)
    assert.equal(diff19.firstDivergence.actor, 'linnea')
    assert.equal(diff19.firstDivergence.ability, 'burst')
    assert.equal(diff19.firstDivergence.stage, 'action_lock')
    assert.equal(diff19.firstDivergence.checks.cause, 'action_lock')
    assert.deepEqual(diff19.firstDivergence.checks.castFrame, { standard: 250, kqm: 255 })
    assert.equal(diff19.firstDivergence.checks.energy.standard, '60/60')
    assert.equal(diff19.firstDivergence.checks.energy.kqm, '60/60')
    assert.deepEqual(diff19.firstDivergence.checks.cooldown, { standard: 0, kqm: 0 })
    assert.deepEqual(diff19.firstDivergence.checks.charges, { standard: 1, kqm: 1 })
    assert.deepEqual(diff19.firstDivergence.checks.ready, { standard: true, kqm: true })
  }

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
  const lockDiff = findFirstDivergence(
    stdReadyAt250,
    makeActionTrace({ qFrame: 255, energyBefore250: 60 }),
    team
  )
  assert.equal(lockDiff.firstDivergence?.stage, 'action_lock')
  assert.equal(lockDiff.firstDivergence?.checks.cause, 'action_lock')

  // 2. Energy deficit at F250 (52/60 vs 60/60) -> resource_cd (energy)
  const energyDiff = findFirstDivergence(
    stdReadyAt250,
    makeActionTrace({ qFrame: 255, energyBefore250: 52 }),
    team
  )
  assert.equal(energyDiff.firstDivergence?.stage, 'resource_cd')
  assert.equal(energyDiff.firstDivergence?.checks.cause, 'energy')

  // 3. Remaining cooldown at F250 (until=255 -> cdLeft=5f vs 0f) -> resource_cd (cooldown)
  const cdDiff = findFirstDivergence(
    stdReadyAt250,
    makeActionTrace({ qFrame: 255, energyBefore250: 60, untilBefore250: 255, chargesBefore250: 0 }),
    team
  )
  assert.equal(cdDiff.firstDivergence?.stage, 'resource_cd')
  assert.equal(cdDiff.firstDivergence?.checks.cause, 'cooldown')

  // 4. Zero charges without pending until timer -> resource_cd (charges)
  const chargesDiff = findFirstDivergence(
    stdReadyAt250,
    makeActionTrace({ qFrame: 255, energyBefore250: 60, untilBefore250: 0, chargesBefore250: 0 }),
    team
  )
  assert.equal(chargesDiff.firstDivergence?.stage, 'resource_cd')
  assert.equal(chargesDiff.firstDivergence?.checks.cause, 'charges')
})

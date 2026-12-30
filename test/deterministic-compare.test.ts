import { afterEach, test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { stripInactiveFavonius } from '../lib/adaptive.ts'
import {
  buildBaselineRotationRequest,
  buildCompareSnapshot,
  buildDualComparison,
  diffBuilds,
  canReuseBaselineRotation,
} from '../lib/compare.ts'
import { Invalid, prepare } from '../lib/config.ts'
import { evaluateScript, search, simulate } from '../lib/node/engine.ts'
import { deriveSearchSeed, freshSeedAvoiding, retestIterationsFor, seedRangesOverlap } from '../lib/simulation/seed.ts'
import { summary } from '../lib/simulation/summary.ts'
import { initial } from '../shared/team/settings.ts'
import { conditionsOf, moveMember } from '../shared/team/state.ts'
import { CompareBar } from '../ui/src/components/calculator/CompareBar.tsx'
import { CompareView } from '../ui/src/components/calculator/CompareView.tsx'
import { ReportView } from '../ui/src/components/calculator/ReportView.tsx'
import { buildPairedRetestRequests } from '../ui/src/hooks/useSimulation.ts'
import { fixedUpgradeInput } from '../ui/src/lib/results.ts'
import { setLocale } from '../ui/src/lib/i18n/index.ts'

afterEach(() => {
  setLocale('zh-CN', false)
})

const findChar = (id: string) => catalog.characters.find((c) => c.id === id)

test('deriveSearchSeed is deterministic, ignores build/slot edits, and changes on roster or combat settings', () => {
  const base = initial(catalog, '雷神国家队')
  const seed0 = deriveSearchSeed(base)
  assert.ok(Number.isSafeInteger(seed0) && seed0 >= 1 && seed0 <= 0x7fffffff)
  assert.equal(deriveSearchSeed(structuredClone(base)), seed0)

  // Tweaking artifacts, weapons, refines, sets, levels, cons, talents, HP, unlocks keeps the same CRN seed
  const gearEdit = structuredClone(base)
  gearEdit.team[0].cons = 2
  gearEdit.team[0].weapon = 'staffofhoma'
  gearEdit.team[0].refine = 5
  gearEdit.team[0].sets = ['noblesseoblige', 'emblemofseveredfate']
  gearEdit.team[0].talents = [10, 10, 10]
  gearEdit.team[0].level = 95
  gearEdit.team[0].hp = 50
  gearEdit.team[0].pieces[0].subs[0] = ['cd', 28]
  assert.equal(deriveSearchSeed(gearEdit), seed0)

  // Reordering team slots (even with per-character emptyById) keeps the same seed
  const withPartialEmpty = { ...structuredClone(base), emptyById: { xiangling: true } }
  const reordered = moveMember(withPartialEmpty, 0, 3)
  assert.equal(deriveSearchSeed(reordered), deriveSearchSeed(withPartialEmpty))

  // Equivalent empty representations match
  const allEmptyFlag = { ...structuredClone(base), empty: true, emptyById: {} }
  const allEmptyMap = {
    ...structuredClone(base),
    empty: false,
    emptyById: Object.fromEntries(base.team.map((c) => [c.id, true])),
  }
  assert.equal(deriveSearchSeed(allEmptyFlag), deriveSearchSeed(allEmptyMap))

  // Structural changes must alter the derived seed
  const changedDuration = { ...structuredClone(base), duration: 45 }
  const changedIterations = { ...structuredClone(base), iterations: 64 }
  const changedEnemy = structuredClone(base)
  changedEnemy.enemy.res.electro = 50
  const changedRoster = structuredClone(base)
  changedRoster.team[1] = initial(catalog, '胡桃双水').team[1] // yelan replacing xingqiu
  const changedDriver = { ...structuredClone(base), driver: 'raidenshogun' }
  const mavuika = initial(catalog, '火神融化')
  const mavuikaTech = structuredClone(mavuika)
  mavuikaTech.team[0].technique = 'doubleDash'

  assert.notEqual(deriveSearchSeed(changedDuration), seed0)
  assert.notEqual(deriveSearchSeed(changedIterations), seed0)
  assert.notEqual(deriveSearchSeed(changedEnemy), seed0)
  assert.notEqual(deriveSearchSeed(changedRoster), seed0)
  assert.notEqual(deriveSearchSeed(changedDriver), seed0)
  assert.notEqual(deriveSearchSeed(mavuikaTech), deriveSearchSeed(mavuika))
})

test('seedRangesOverlap and freshSeedAvoiding handle standard and uint64 wrap-around ranges', () => {
  assert.equal(seedRangesOverlap(10, 10, 19, 10), true)
  assert.equal(seedRangesOverlap(10, 10, 20, 10), false)
  assert.equal(seedRangesOverlap('18446744073709551615', 8, '6', 5), true)
  assert.equal(seedRangesOverlap('18446744073709551615', 8, '7', 5), false)
  assert.equal(retestIterationsFor(8), 16)
  assert.equal(retestIterationsFor(48), 96)
  assert.equal(retestIterationsFor(128), 160)
  assert.equal(retestIterationsFor(160), 160)

  const avoid = [
    { start: 1, count: 200 },
    { start: '18446744073709551600', count: 50 },
  ]
  const fresh = freshSeedAvoiding(160, avoid)
  assert.ok(Number.isSafeInteger(fresh) && fresh >= 1)
  assert.equal(
    avoid.some((r) => seedRangesOverlap(fresh, 160, r.start, r.count)),
    false,
  )
})

test('stripInactiveFavonius removes stale Favonius retries only for characters who unequipped Favonius', () => {
  const script = `active anastasya;
while 1 {
  odette skill;
  if .odette.onfield && .odette.status.favonius-cd == 0 && (.anastasya.status.anastasya-sealed == 0 && .anastasya.energy + .anastasya.incomingoff < .anastasya.energymax) { print("recovery favonius odette ", .odette.energy, " ", .odette.energymax, " ", .odette.incoming); odette attack; }
  danica skill;
  if .danica.onfield && .danica.status.favonius-cd == 0 && (.anastasya.status.anastasya-sealed == 0 && .anastasya.energy + .anastasya.incomingoff < .anastasya.energymax) { print("recovery favonius danica ", .danica.energy, " ", .danica.energymax, " ", .danica.incoming); danica attack; }
  anastasya attack:3;
}`
  const cleaned = stripInactiveFavonius(script, [
    { id: 'anastasya', weapon: 'silverdawn' },
    { id: 'odette', weapon: 'whitelakefrostfeather' }, // no longer Favonius
    { id: 'mitya', weapon: 'dullblade' },
    { id: 'danica', weapon: 'favoniusgreatsword' }, // still holds Favonius
  ])
  assert.deepEqual(cleaned.removedFavonius, ['odette'])
  assert.equal(cleaned.script.includes('.odette.status.favonius-cd'), false)
  assert.equal(cleaned.script.includes('.danica.status.favonius-cd'), true)
})

test('prepare validates baselineRotation and blocks out-of-team character actions', () => {
  const input = { ...initial(catalog, '雷神国家队'), duration: 25, iterations: 8 }
  const goodScript = 'active raidenshogun;\nwhile 1 { raidenshogun skill; raidenshogun attack:3; }'
  assert.doesNotThrow(() =>
    prepare({
      ...input,
      baselineRotation: { script: goodScript, driver: 'raidenshogun', evalSeed: '12345', retestIterations: 16 },
    }),
  )

  for (const bad of [
    { script: 'active raidenshogun;\nwhile 1 { hutao skill; }' },
    { script: goodScript, driver: 'hutao' },
    { script: goodScript, order: ['hutao'] },
    { script: goodScript, evalSeed: 'not-a-seed' },
    { script: goodScript, retestIterations: 200 },
  ]) {
    assert.throws(() => prepare({ ...input, baselineRotation: bad }), Invalid)
  }
})

test('default search and evaluateScript are reproducible without firstSeed, and paired baseline comparison guarantees best >= fixed', async () => {
  const inputA = {
    ...initial(catalog, '雷神国家队'),
    driver: 'raidenshogun',
    duration: 25,
    iterations: 8,
  }
  const resA1 = await search(inputA)
  const resA2 = await search(inputA)

  // Deterministic without explicit firstSeed
  assert.equal(resA1.optimization.firstSeed, deriveSearchSeed(inputA))
  assert.equal(resA1.optimization.firstSeed, resA2.optimization.firstSeed)
  assert.equal(resA1.optimization.evalSeed, resA2.optimization.evalSeed)
  assert.equal(resA1.optimization.retested, true)
  assert.equal(resA1.optimization.retestIterations, 16)
  assert.equal(resA1.verified, true)
  assert.equal(resA1.config, resA2.config)
  assert.equal(resA1.best.dps, resA2.best.dps)
  assert.deepEqual(resA1.ranking, resA2.ranking)
  assert.equal(
    seedRangesOverlap(
      resA1.optimization.firstSeed,
      inputA.iterations + 5,
      resA1.optimization.evalSeed,
      resA1.optimization.retestIterations,
    ),
    false,
  )

  // Exported config + evalSeed reproduces best.dps bit-for-bit
  const repeat = summary(await simulate(resA1.config, false, undefined, false, resA1.optimization.evalSeed))
  assert.ok(Math.abs(repeat.dps - resA1.best.dps) < 1e-6)
  assert.equal(repeat.iterations, resA1.optimization.retestIterations)

  // Retested candidates appear first in ranking
  const firstUnretested = resA1.ranking.findIndex((r) => !r.retested)
  if (firstUnretested >= 0) {
    assert.ok(resA1.ranking.slice(firstUnretested).every((r) => !r.retested))
  }

  // evaluateScript without firstSeed is also deterministic
  const eval1 = await evaluateScript(inputA, resA1.best.script, { driver: 'raidenshogun', verified: true })
  const eval2 = await evaluateScript(inputA, resA1.best.script, { driver: 'raidenshogun', verified: true })
  assert.equal(eval1.optimization.firstSeed, deriveSearchSeed(inputA))
  assert.equal(eval1.best.dps, eval2.best.dps)

  // Build B: Raiden C0 -> C2 with compatible baseline rotation injection
  const members = inputA.team.map((c) => findChar(c.id)!)
  const condA = conditionsOf(inputA)
  const snapA = buildCompareSnapshot(resA1, members, '雷神国家队', condA, findChar, {
    team: inputA.team,
    db: catalog,
    state: inputA,
  })
  const inputB = structuredClone(inputA)
  inputB.team[0].cons = 2

  assert.equal(canReuseBaselineRotation(snapA, inputB, resA1.buildId, condA), true)
  // Reordered slots remain compatible
  assert.equal(canReuseBaselineRotation(snapA, moveMember(inputB, 0, 2), resA1.buildId), true)
  // Swapped teammate or conflicting forced driver disables reuse
  const swappedTeam = structuredClone(inputB)
  swappedTeam.team[1] = initial(catalog, '胡桃双水').team[1]
  assert.equal(canReuseBaselineRotation(snapA, swappedTeam, resA1.buildId), false)
  assert.equal(canReuseBaselineRotation(snapA, { ...inputB, driver: 'xiangling' }, resA1.buildId), false)

  const baselineRotation = buildBaselineRotationRequest(snapA, inputB, resA1.buildId, condA)
  assert.ok(baselineRotation)
  assert.equal(baselineRotation.evalSeed, resA1.optimization.evalSeed)

  const resB = await search({ ...inputB, baselineRotation })
  assert.ok(resB.fixed)
  assert.equal(resB.fixed.evalSeed, resA1.optimization.evalSeed)
  assert.equal(resB.fixed.reusedEvalSeed, true)
  assert.equal(resB.fixed.iterations, resA1.best.iterations)
  // Monotonicity: re-optimized best must never be lower than same-rotation fixed
  assert.ok(resB.best.dps >= resB.fixed.dps, `best ${resB.best.dps} < fixed ${resB.fixed.dps}`)
  if (resB.fixed.sameAsBest) {
    assert.equal(resB.best.dps, resB.fixed.dps)
  }

  const snapBest = buildCompareSnapshot(resB, members, '雷神国家队', condA, findChar, {
    team: inputB.team,
    db: catalog,
    state: inputB,
  })
  const snapFixed = buildCompareSnapshot(resB, members, '雷神国家队', condA, findChar, {
    team: inputB.team,
    db: catalog,
    state: inputB,
    source: 'fixed',
  })
  const dual = buildDualComparison(snapA, snapBest, snapFixed)
  assert.ok(dual.fixedReport)
  assert.equal(dual.fixedReport.sameScript, true)
  assert.equal(dual.fixedReport.sampleConsistency.hasProfiles, true)
  assert.ok(dual.rotationDeltaDps >= 0)
  assert.ok(dual.fixedReport.significance.diffPct > 0.05)

  // The current build in a fixed-rotation upgrade table must match the overview (16 trials, not 8).
  const fixedInput = fixedUpgradeInput(inputA, resA1)
  assert.equal(fixedInput.iterations, 16)
  assert.equal(fixedInput.firstSeed, resA1.optimization.evalSeed)
  const reference = await evaluateScript(fixedInput, resA1.best.script, { driver: resA1.best.driver })
  assert.equal(reference.best.dps, resA1.best.dps)

  setLocale('zh-CN', false)
  const compareHtml = renderToStaticMarkup(
    createElement(CompareView, {
      chars: members,
      baseline: snapA,
      currentSnapshot: snapBest,
      fixedSnapshot: snapFixed,
      onReverify() {},
    }),
  )
  if (dual.sameAsFixed) {
    assert.doesNotMatch(compareHtml, /为 B 优化手法|沿用 A 的手法/)
  } else {
    assert.match(compareHtml, /沿用 A 的手法/)
    assert.match(compareHtml, /为 B 优化手法/)
    assert.match(compareHtml, /aria-pressed="true"[^>]*>为 B 优化手法/)
    assert.match(compareHtml, /aria-pressed="false"[^>]*>沿用 A 的手法/)
  }
  assert.match(compareHtml, /命座 0命 → 2命[\s\S]*队伍 DPS 变化（B 相比 A）/)
  const changedBuilds = snapBest.builds.map((build, slot) =>
    slot === 0 ? { ...build, level: build.level - 1, talents: [1, 1, 1] } : build,
  )
  const multipleChanges = renderToStaticMarkup(
    createElement(CompareView, {
      chars: members,
      baseline: snapA,
      currentSnapshot: { ...snapBest, builds: changedBuilds },
      fixedSnapshot: snapFixed,
      reverifying: true,
      onReverify() {},
    }),
  )
  assert.match(
    multipleChanges,
    /<details class="group"><summary[\s\S]*3 处配置变化[\s\S]*命座 0命 → 2命[\s\S]*<\/details>/,
  )
  assert.match(multipleChanges, /队伍 DPS 变化（B 相比 A）/)
  if (!dual.sameAsFixed) assert.match(multipleChanges, /沿用 A 的手法/)
  const editor = (phase: 'unchanged' | 'pending' | 'ready', compatible = true) =>
    renderToStaticMarkup(
      createElement(CompareBar, {
        baseline: snapA,
        builds: phase === 'unchanged' ? snapA.builds : snapBest.builds,
        findChar,
        changes: phase === 'unchanged' ? [] : diffBuilds(snapA.builds, snapBest.builds),
        phase,
        busy: false,
        onEdit() {},
        onSwap() {},
        onSwapAB() {},
        onRun() {},
        onUnpin() {},
        onLoad() {},
        onFixedCompare: compatible ? () => {} : null,
      }),
    )
  const start = editor('unchanged')
  assert.match(start, /<details class="lab-fold"><summary>原方案 A[\s\S]*DPS[\s\S]*<\/details>[\s\S]*修改方案 B/)
  assert.match(start, /方案 B · 当前队伍/)
  assert.match(start, /点下方角色改配装或换人/)
  assert.match(start, /B 与 A 相同/)
  assert.match(start, /<button[^>]*disabled=""[^>]*>[\s\S]*?模拟 B 并对比<\/button>/)
  assert.match(start, /修改方案 B 中雷电将军的配装/)
  assert.match(start, /替换方案 B 中的行秋/)
  assert.doesNotMatch(start, /沿用 A|算持平|重置为 A/)
  const pending = editor('pending')
  assert.match(pending, /命座 0命 → 2命/)
  assert.match(pending, /模拟 B 并对比/)
  assert.match(pending, /<details[^>]*><summary[^>]*>只想看配装影响/)
  assert.doesNotMatch(editor('pending', false), /用 A 的手法模拟 B/)
  assert.match(editor('ready'), /调整方案 B[\s\S]*交换 A \/ B/)
  assert.doesNotMatch(editor('ready'), /下方是|修改方案 B 中雷电将军的配装/)

  const rankHtml = renderToStaticMarkup(
    createElement(ReportView, {
      data: resB,
      chars: members,
      baseline: snapA,
      currentSnapshot: snapBest,
      fixedSnapshot: snapFixed,
      tab: 'ranking',
      setTab() {},
    }),
  )
  assert.match(rankHtml, /搜索首种子/)
  assert.match(rankHtml, /复测首种子/)
  assert.match(rankHtml, /已复测/)
}, 45_000)

test('search and evaluateScript strip stale Favonius retries when baseline holder swaps off Favonius', async () => {
  const input = {
    ...initial(catalog, '冰神双冰双雷'),
    driver: 'anastasya',
    duration: 25,
    iterations: 8,
  }
  // Ensure Odette swaps off Favonius Sword to a non-Favonius sword
  const odette = input.team.find((c) => c.id === 'odette')!
  odette.weapon = 'whitelakefrostfeather'
  const favScript = `active anastasya;
while 1 {
  if .odette.skill.ready { odette skill; }
  if .odette.onfield && .odette.status.favonius-cd == 0 && (.anastasya.status.anastasya-sealed == 0 && .anastasya.energy + .anastasya.incomingoff < .anastasya.energymax) { print("recovery favonius odette ", .odette.energy, " ", .odette.energymax, " ", .odette.incoming); odette attack; }
  if .anastasya.burst.ready { anastasya burst; }
  if .anastasya.skill.ready { anastasya skill[hold=1]; }
  anastasya attack:3;
}`
  const evaluated = await evaluateScript(input, favScript, { driver: 'anastasya', verified: true })
  assert.deepEqual(evaluated.sanitized, { removedFavonius: ['odette'] })
  assert.equal(evaluated.best.script.includes('.odette.status.favonius-cd'), false)

  const searched = await search({
    ...input,
    baselineRotation: { script: favScript, driver: 'anastasya', title: '旧西风轴' },
  })
  assert.ok(searched.fixed)
  assert.deepEqual(searched.fixed.sanitized, { removedFavonius: ['odette'] })
  assert.equal(searched.fixed.script.includes('.odette.status.favonius-cd'), false)
  assert.ok(searched.best.dps >= searched.fixed.dps)
}, 30_000)

test('buildPairedRetestRequests pairs A, best B, and fixed B on one shared non-overlapping 160-trial seed', () => {
  const stateA = initial(catalog, '雷神国家队')
  const stateB = structuredClone(stateA)
  stateB.team[0].cons = 2
  const baseline = {
    names: 'A',
    dps: 44000,
    total: 2640000,
    q1: 43000,
    q3: 45000,
    duration: 60,
    bucketFrames: 60,
    damage: [],
    characters: [],
    conditions: 'c',
    script: 'active raidenshogun;\nwhile 1 { raidenshogun attack; }',
    driver: 'raidenshogun',
    rotationTitle: 'A轴',
    firstSeed: 100,
    evalSeed: 153,
    iterations: 96,
    retestIterations: 96,
    state: stateA,
  }
  const currentResult = {
    best: {
      script: 'active raidenshogun;\nwhile 1 { raidenshogun skill; raidenshogun attack; }',
      driver: 'raidenshogun',
      title: 'B轴',
      order: ['xingqiu', 'bennett', 'xiangling'],
      iterations: 96,
    },
    fixed: {
      script: baseline.script,
      baselineScript: baseline.script,
      driver: 'raidenshogun',
      title: 'A轴',
      order: ['xingqiu', 'bennett', 'xiangling'],
      sameAsBest: false,
    },
    optimization: { firstSeed: 100, evalSeed: 153, searchIterations: 48, retestIterations: 96 },
  }
  const plan = buildPairedRetestRequests(baseline, stateB, currentResult)
  assert.equal(plan.beforeRequest.input.iterations, 160)
  assert.equal(plan.afterRequest.input.iterations, 160)
  assert.equal(plan.fixedRequest?.input.iterations, 160)
  assert.equal(plan.beforeRequest.input.firstSeed, plan.verifySeed)
  assert.equal(plan.afterRequest.input.firstSeed, plan.verifySeed)
  assert.equal(plan.fixedRequest?.input.firstSeed, plan.verifySeed)
  assert.equal(seedRangesOverlap(plan.verifySeed, 160, 100, 53), false)
  assert.equal(seedRangesOverlap(plan.verifySeed, 160, 153, 96), false)
})

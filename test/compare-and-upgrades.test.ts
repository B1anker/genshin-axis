import { afterEach, test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { loadEquipment } from '../lib/node/equipment.ts'
import { initial, presets } from '../shared/team/settings.ts'
import { prepare, validateActionScript } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { adaptiveVariants } from '../lib/optimizer.ts'
import {
  buildCompareSnapshot,
  compareSnapshots,
  evaluateSignificance,
  extractCompareProfile,
  type CompareSnapshot,
} from '../lib/compare.ts'
import { evaluateScript } from '../lib/node/engine.ts'
import {
  buildUpgradeVariants,
  fourStarBenchmarks,
  rebalanceArtifactsForWeapon,
  signatureWeapons,
} from '../shared/team/upgrades.ts'
import { extractSubstatRolls } from '../shared/team/quick-build.ts'
import { CompareView } from '../ui/src/components/calculator/CompareView.tsx'
import { TeamCards } from '../ui/src/components/calculator/TeamCards.tsx'
import { setLocale } from '../ui/src/lib/i18n/index.ts'

afterEach(() => {
  setLocale('zh-CN', false)
})

const { catalog: fullCatalog } = loadEquipment()

function makeSyntheticHit(overrides: Record<string, any> = {}) {
  const baseDmg = overrides.base_dmg ?? 10000
  const bonusDmg = overrides.bonus_dmg ?? 0.5
  const elePer = overrides.ele_per ?? 0.466
  const defMod = overrides.def_mod ?? 0.5
  const resMod = overrides.res_mod ?? 0.9
  const cr = overrides.cr ?? 0.6
  const cd = overrides.cd ?? 1.2
  const crit = overrides.crit ?? true
  const amp = overrides.amp_mult_total ?? 0
  const elev = overrides.elevation_bonus ?? 0
  const preCrit = baseDmg * (1 + bonusDmg) * defMod * resMod
  const damage = preCrit * (crit ? 1 + cd : 1) * (amp || 1) * (1 + elev)
  return {
    frame: overrides.frame ?? 60,
    index: overrides.index ?? 0,
    target: 1,
    ability: overrides.ability ?? 'burst',
    element: overrides.element ?? 'electro',
    tag: overrides.tag ?? 6,
    reaction: overrides.reaction ?? '',
    damage,
    crit,
    calc: {
      base_dmg: baseDmg,
      flat_dmg: 0,
      bonus_dmg: bonusDmg,
      ele_per: elePer,
      def_mod: defMod,
      res_mod: resMod,
      cr,
      cd,
      pre_crit_dmg: preCrit,
      amp_mult_total: amp,
      elevation_bonus: elev,
      damage_grp_mult: 1,
      ...overrides.calc,
    },
    sources: overrides.sources ?? {
      dmg: [{ key: 'emblem-4pc', label: '绝缘之旗印 4件', source: 0, value: bonusDmg - elePer }],
      element: [{ key: 'goblet', label: '雷伤杯', source: 0, value: elePer }],
      cr: [{ key: 'artifact-cr', label: '圣遗物主副词条', source: 0, value: cr }],
      cd: [{ key: 'artifact-cd', label: '圣遗物主副词条', source: 0, value: cd }],
      res: [{ key: 'enemy-base-res', label: '目标基础抗性', source: null, value: 0.1 }],
      def: [],
      flat: [],
      elevation: [],
    },
  }
}

function makeSyntheticSnapshot(opts: {
  dps: number
  sd?: number
  iterations?: number
  hits: any[]
  bursts?: number
  energySkips?: number
  chars?: {
    id: string
    name: string
    dps: number
    burst?: number
    skill?: number
    reactions?: Record<string, number>
  }[]
  verified?: boolean
  fixedScript?: boolean
}): CompareSnapshot {
  const chars = opts.chars ?? [
    { id: 'raidenshogun', name: '雷电将军', dps: opts.dps, burst: opts.bursts ?? 3, skill: 5, reactions: {} },
  ]
  const sample = {
    seed: '1',
    totalDamage: opts.hits.reduce((s, h) => s + h.damage, 0),
    dps: opts.hits.reduce((s, h) => s + h.damage, 0) / 60,
    trace: { frames: 3600 },
    hits: opts.hits,
    energy: {
      players: chars.map((_, idx) => ({
        casts: Array(Math.round(opts.bursts ?? 3)).fill({}),
        skips: idx === 0 && opts.energySkips ? Array(opts.energySkips).fill({ value: 72, need: 90 }) : [],
        generated: [],
      })),
      events: [],
    },
  }
  return {
    names: 'test',
    dps: opts.dps,
    sd: opts.sd ?? 1500,
    iterations: opts.iterations ?? 48,
    total: opts.dps * 60,
    q1: opts.dps - 1000,
    q3: opts.dps + 1000,
    duration: 60,
    bucketFrames: 60,
    damage: Array(60).fill(opts.dps),
    characters: chars.map((c) => ({
      id: c.id,
      name: c.name,
      dps: c.dps,
      field: 20,
      skill: c.skill ?? 5,
      burst: c.burst ?? 3,
      reactions: c.reactions ?? {},
    })),
    conditions: 'cond-1',
    engine: 'Genshin Axis',
    engineId: 'axis',
    buildId: 'build-1',
    verified: opts.verified,
    fixedScript: opts.fixedScript,
    profile: extractCompareProfile(sample, chars),
  }
}

test('evaluateSignificance distinguishes statistical tie, marginal, significant, and missing variance', () => {
  // +0.8% difference well within noise -> tie
  const tie = evaluateSignificance({ dps: 100000, sd: 4000, iterations: 48 }, { dps: 100800, sd: 4000, iterations: 48 })
  assert.equal(tie.status, 'tie')
  assert.equal(tie.canTighten, true)
  assert.equal(tie.hasSelectionBiasRisk, true)
  assert.ok(tie.ciLowDps < 0 && tie.ciHighDps > 0)

  // +8% with small noise -> significant_up
  const sigUp = evaluateSignificance(
    { dps: 100000, sd: 2000, iterations: 160, verified: true },
    { dps: 108000, sd: 2100, iterations: 160, verified: true },
  )
  assert.equal(sigUp.status, 'significant_up')
  assert.equal(sigUp.hasSelectionBiasRisk, false)
  assert.ok(sigUp.ciLowDps > 7000 && sigUp.ciHighDps < 9000)

  // -5% drop -> significant_down
  const sigDown = evaluateSignificance(
    { dps: 100000, sd: 1500, iterations: 128, fixedScript: true },
    { dps: 95000, sd: 1500, iterations: 128, fixedScript: true },
  )
  assert.equal(sigDown.status, 'significant_down')

  // Borderline ~1.1x margin -> marginal_up
  const se = Math.hypot(3000 / Math.sqrt(48), 3000 / Math.sqrt(48))
  const marginal = evaluateSignificance(
    { dps: 100000, sd: 3000, iterations: 48 },
    { dps: 100000 + se * 2.2, sd: 3000, iterations: 48 },
  )
  assert.equal(marginal.status, 'marginal_up')

  // Missing sd -> insufficient
  const insuff = evaluateSignificance({ dps: 100000 }, { dps: 105000, sd: 1500, iterations: 48 })
  assert.equal(insuff.status, 'insufficient')
})

test('LMDI attribution isolates DMG%, expected CRIT (immune to single-replay RNG), frequency/missed-Q, and DEF/RES exactly', () => {
  // 1. Pure DMG% increase (0.5 -> 1.0, i.e., multiplier 1.5 -> 2.0)
  const hitsA = Array.from({ length: 10 }, (_, i) => makeSyntheticHit({ frame: 60 * (i + 1), bonus_dmg: 0.5 }))
  const hitsB = Array.from({ length: 10 }, (_, i) => makeSyntheticHit({ frame: 60 * (i + 1), bonus_dmg: 1.0 }))
  const expDpsA = (hitsA[0].calc.pre_crit_dmg * (1 + 0.6 * 1.2) * 10) / 60
  const expDpsB = (hitsB[0].calc.pre_crit_dmg * (1 + 0.6 * 1.2) * 10) / 60
  const repDmg = compareSnapshots(
    makeSyntheticSnapshot({ dps: expDpsA, hits: hitsA }),
    makeSyntheticSnapshot({ dps: expDpsB, hits: hitsB }),
  )
  const dmgFactor = repDmg.factors.find((f) => f.key === 'dmg')
  assert.ok(dmgFactor)
  assert.ok(Math.abs(dmgFactor.deltaDps - (expDpsB - expDpsA)) < 1e-3)
  assert.ok(dmgFactor.details.some((d) => d.label.includes('绝缘之旗印 4件')))

  // Symmetry check: B vs A is exact negation of A vs B
  const rev = compareSnapshots(
    makeSyntheticSnapshot({ dps: expDpsB, hits: hitsB }),
    makeSyntheticSnapshot({ dps: expDpsA, hits: hitsA }),
  )
  const revDmg = rev.factors.find((f) => f.key === 'dmg')
  assert.ok(revDmg && Math.abs(revDmg.deltaDps + dmgFactor.deltaDps) < 1e-3)

  // 2. Pure expected CRIT increase while single-replay RNG flips (A crits, B misses crit)
  const critHitsA = Array.from({ length: 10 }, () => makeSyntheticHit({ cr: 0.5, cd: 1.0, crit: true }))
  const critHitsB = Array.from({ length: 10 }, () => makeSyntheticHit({ cr: 0.8, cd: 1.5, crit: false }))
  const cExpA = (critHitsA[0].calc.pre_crit_dmg * (1 + 0.5 * 1.0) * 10) / 60
  const cExpB = (critHitsB[0].calc.pre_crit_dmg * (1 + 0.8 * 1.5) * 10) / 60
  const repCrit = compareSnapshots(
    makeSyntheticSnapshot({ dps: cExpA, hits: critHitsA }),
    makeSyntheticSnapshot({ dps: cExpB, hits: critHitsB }),
  )
  const critFactor = repCrit.factors.find((f) => f.key === 'crit')
  assert.ok(critFactor && critFactor.deltaDps > 0)
  assert.ok(Math.abs(critFactor.deltaDps - (cExpB - cExpA)) < 1e-3)

  // 3. Missed Q casts + energy shortage skips -> attributed to frequency with energy skip details
  const freqA = Array.from({ length: 12 }, () => makeSyntheticHit({}))
  const freqB = Array.from({ length: 8 }, () => makeSyntheticHit({}))
  const fExpA = (freqA[0].calc.pre_crit_dmg * (1 + 0.6 * 1.2) * 12) / 60
  const fExpB = (freqB[0].calc.pre_crit_dmg * (1 + 0.6 * 1.2) * 8) / 60
  const repFreq = compareSnapshots(
    makeSyntheticSnapshot({ dps: fExpA, hits: freqA, bursts: 3, energySkips: 0 }),
    makeSyntheticSnapshot({ dps: fExpB, hits: freqB, bursts: 2, energySkips: 2 }),
  )
  const freqFactor = repFreq.factors.find((f) => f.key === 'frequency')
  assert.ok(freqFactor && Math.abs(freqFactor.deltaDps - (fExpB - fExpA)) < 1e-3)
  assert.ok(freqFactor.details.some((d) => d.kind === 'burst' && d.energyShortAfter === 2 && d.avgDeficit === 18))

  // 4. Roster swap separates removed/added characters cleanly into `roster`
  const rosterA = makeSyntheticSnapshot({
    dps: 40000,
    hits: [makeSyntheticHit({ index: 0 }), makeSyntheticHit({ index: 1 })],
    chars: [
      { id: 'raidenshogun', name: '雷电将军', dps: 30000 },
      { id: 'kaedeharakazuha', name: '枫原万叶', dps: 10000 },
    ],
  })
  const rosterB = makeSyntheticSnapshot({
    dps: 45000,
    hits: [makeSyntheticHit({ index: 0 }), makeSyntheticHit({ index: 1, base_dmg: 15000 })],
    chars: [
      { id: 'raidenshogun', name: '雷电将军', dps: 30000 },
      { id: 'xilonen', name: '希诺宁', dps: 15000 },
    ],
  })
  const repRoster = compareSnapshots(rosterA, rosterB)
  assert.equal(repRoster.sameRoster, false)
  assert.ok(repRoster.factors.some((f) => f.key === 'roster' && f.deltaDps > 0))
})

test('validateActionScript allows planner and adaptive loops across all presets and blocks config/import directives', () => {
  const valid = `active raidenshogun;
while 1 {
  if .raidenshogun.energy < .raidenshogun.energymax && .raidenshogun.skill.ready { print("recovery pickup raidenshogun ", .raidenshogun.energy); raidenshogun skill; }
  raidenshogun attack:3;
  wait(5);
}`
  assert.equal(validateActionScript(valid, ['raidenshogun', 'bennett', 'xingqiu', 'xiangling']), valid.trim())

  for (const name of Object.keys(presets)) {
    const state = initial(catalog, name)
    const { team } = prepare(state)
    const ids = team.map((c) => c.id)
    for (const p of plans(team, false)) {
      validateActionScript(p.script, ids)
      for (const av of adaptiveVariants(p, team, 12)) {
        validateActionScript(av.script, ids)
      }
    }
  }

  const badScripts = [
    'import "other.txt"; active raidenshogun;',
    'active raidenshogun; print("path/to/secret");',
    'active raidenshogun; options duration=999;',
    'active raidenshogun; target lvl=1;',
    'active raidenshogun; raidenshogun char lvl=90/90;',
    'active raidenshogun; raidenshogun add weapon="staffofhoma";',
    'active raidenshogun; energy every interval=60,60 amount=100;',
    'active hutao; hutao attack;', // not in team
    'active raidenshogun; // comment',
  ]
  for (const s of badScripts) {
    assert.throws(
      () => validateActionScript(s, ['raidenshogun', 'bennett', 'xingqiu', 'xiangling']),
      `should reject: ${s}`,
    )
  }
})

test('signatureWeapons and fourStarBenchmarks all match catalog weapons and character weapon types', () => {
  const weaponById = new Map(catalog.weapons.map((w) => [w.id, w]))
  const charById = new Map(catalog.characters.map((c) => [c.id, c]))

  for (const [charId, weaponId] of Object.entries(signatureWeapons)) {
    const w = weaponById.get(weaponId)
    assert.ok(w, `signature weapon ${weaponId} missing from catalog for ${charId}`)
    if (charId === 'traveler') {
      assert.equal(w.weaponType, 'sword')
    } else {
      const c = charById.get(charId)
      assert.ok(c, `character ${charId} missing from catalog`)
      assert.equal(w.weaponType, c.weaponType, `weapon type mismatch for ${charId}: ${weaponId}`)
    }
  }
  for (const [wt, weaponId] of Object.entries(fourStarBenchmarks)) {
    const w = weaponById.get(weaponId)
    assert.ok(w && w.weaponType === wt && w.rarity === 4, `invalid 4* benchmark ${weaponId} for ${wt}`)
  }
})

test('rebalanceArtifactsForWeapon preserves crit roll budget and prevents CRIT Rate overcap', () => {
  const state = initial(fullCatalog, '雷神国家队')
  // Give Raiden a CR circlet and swap from Engulfing (ER) to Staff of Scarlet Sands (+44.1% CR)
  const raiden = state.team[0]
  assert.equal(raiden.pieces[4].main, 'cr')
  const oldWeapon = fullCatalog.weapons.find((w) => w.id === raiden.weapon)!
  const scarlet = fullCatalog.weapons.find((w) => w.id === 'staffofthescarletsands')!
  const beforeRolls = extractSubstatRolls(raiden.pieces)
  const beforeBudget = (beforeRolls.cr ?? 0) + (beforeRolls.cd ?? 0)

  const reb = rebalanceArtifactsForWeapon(raiden, oldWeapon, scarlet)
  assert.equal(reb.changed, true)
  // Switching to +44.1% CR weapon should flip CR circlet -> CD circlet to avoid overcapping 100% CR
  assert.equal(reb.pieces[4].main, 'cd')
  const afterRolls = extractSubstatRolls(reb.pieces)
  assert.equal((afterRolls.cr ?? 0) + (afterRolls.cd ?? 0), beforeBudget)

  // Full EM build should remain untouched
  const emState = initial(fullCatalog, '雷神绫人 · 三精通')
  const emReb = rebalanceArtifactsForWeapon(emState.team[0], oldWeapon, scarlet)
  assert.equal(emReb.changed, false)
  assert.equal(emReb.pieces[4].main, 'em')
})

test('buildUpgradeVariants builds accurate gold-costed matrices for signature holders, non-holders, and Aloy', () => {
  // Preset holding signature R1 (Anastasya with Silverdawn R1)
  const ice = initial(fullCatalog, '冰神双冰双雷')
  const iceVars = buildUpgradeVariants(ice, 0, fullCatalog, {
    includeC1: true,
    includeC2: true,
    includeSigR1: true,
    includeCombo: true,
    includeFourStar: true,
  })
  assert.equal(iceVars[0].id, 'baseline')
  assert.ok(iceVars.some((v) => v.id === 'c1' && v.extraGolds === 1))
  assert.ok(iceVars.some((v) => v.id === 'c2' && v.extraGolds === 2))
  assert.ok(iceVars.some((v) => v.id === 'four-star-ref' && v.extraGolds === -1))

  // Character not holding signature weapon (Odette defaults to Favonius Sword)
  const odetteIdx = ice.team.findIndex((m) => m.id === 'odette')
  const odetteVars = buildUpgradeVariants(ice, odetteIdx, fullCatalog, {
    includeC1: true,
    includeC2: true,
    includeSigR1: true,
    includeCombo: true,
  })
  assert.ok(odetteVars.some((v) => v.id === 'sig-r1' && v.weapon === 'whitelakefrostfeather' && v.extraGolds === 1))
  assert.ok(odetteVars.some((v) => v.id === 'c1-sig-r1' && v.cons === 1 && v.extraGolds === 2))

  // Aloy has 0 constellations -> never emits C1/C2/C6
  const aloyTeam = structuredClone(ice)
  aloyTeam.team[0] = { ...aloyTeam.team[0], id: 'aloy', cons: 0, weapon: 'thestringless', refine: 5 }
  const aloyVars = buildUpgradeVariants(aloyTeam, 0, fullCatalog, { includeC1: true, includeC2: true, includeC6: true })
  assert.equal(
    aloyVars.some((v) => v.kind === 'cons'),
    false,
  )
})

test('native evaluateScript + compareSnapshots attributes Raiden C0 -> C2 gain primarily to RES/DEF zone', async () => {
  const baseInput = {
    ...initial(fullCatalog, '雷神国家队'),
    duration: 25,
    iterations: 16,
    driver: 'raidenshogun',
    firstSeed: 1,
  }
  const script = `active raidenshogun;
while 1 {
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  if .xiangling.burst.ready { xiangling burst; }
  if .xiangling.skill.ready { xiangling skill; }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  raidenshogun attack:3, charge;
}`
  const c2Input = structuredClone(baseInput)
  c2Input.team[0].cons = 2

  const members = baseInput.team.map((m) => fullCatalog.characters.find((c) => c.id === m.id)!)
  const findChar = (id: string) => fullCatalog.characters.find((c) => c.id === id)
  const [resC0, resC2] = await Promise.all([
    evaluateScript(baseInput, script, { driver: 'raidenshogun', title: '固定轴', verified: true }),
    evaluateScript(c2Input, script, { driver: 'raidenshogun', title: '固定轴', verified: true }),
  ])

  assert.equal(resC0.fixedScript, true)
  assert.equal(resC2.fixedScript, true)
  const snapC0 = buildCompareSnapshot(resC0, members, '雷神国家队', 'c1', findChar, {
    team: baseInput.team,
    db: fullCatalog,
    verified: true,
    fixedScript: true,
  })
  const snapC2 = buildCompareSnapshot(resC2, members, '雷神国家队', 'c1', findChar, {
    team: c2Input.team,
    db: fullCatalog,
    verified: true,
    fixedScript: true,
  })

  const report = compareSnapshots(snapC0, snapC2)
  assert.equal(report.significance.status, 'significant_up')
  assert.equal(report.sameScript, true)
  assert.ok(report.configDiffs.some((d) => d.charId === 'raidenshogun' && d.changes.some((c) => c.kind === 'cons')))
  // Raiden C2 ignores 60% DEF during burst -> `res_def` must be the #1 positive attribution factor!
  assert.equal(report.factors[0].key, 'res_def')
  assert.ok(report.factors[0].deltaDps > 3000)
}, 30_000)

test('CompareView gives one verdict for the selected rotation and keeps uncertainty in the details', () => {
  setLocale('zh-CN', false)
  const snap = (dps: number, script: string) => ({
    ...makeSyntheticSnapshot({ dps, hits: [] }),
    script,
  })
  const render = (a: number, b: number) =>
    renderToStaticMarkup(
      createElement(CompareView, {
        chars: [],
        baseline: snap(a, 'original'),
        currentSnapshot: snap(b, 'optimized'),
        fixedSnapshot: snap(55000, 'original'),
        editor: createElement('button', null, '调整方案 B'),
        chart: 'optimized-chart',
        fixedChart: 'fixed-chart',
        onReverify() {},
      }),
    )
  const html = render(50000, 58000)
  const header = html.split('各角色 DPS 变化')[0]
  assert.match(header, /队伍 DPS 变化（B 相比 A）[\s\S]*显著提升[\s\S]*\+16\.0%[\s\S]*\+8,000 DPS/)
  assert.match(header, /50,000[\s\S]*58,000[\s\S]*调整方案 B/)
  assert.doesNotMatch(header, /\+10\.0%|55,000|置信区间|160 场独立复测/)
  assert.match(header, /aria-expanded="false"[^>]*>模拟与误差/)
  assert.match(html, /各角色 DPS 变化[\s\S]*差距来源拆解[\s\S]*站场、技能与反应[\s\S]*optimized-chart/)
  assert.doesNotMatch(html, /fixed-chart/)
  assert.match(render(60000, 57000), /显著下降[\s\S]*-5\.0%/)
  assert.match(render(60000, 60001), /误差范围内 · 算持平/)
  assert.doesNotMatch(render(0, 58000).split('各角色 DPS 变化')[0], />0\.0%<|NaN|Infinity/)
})

test('CompareView and TeamCards render localized verdict, waterfall, and character menu', () => {
  const state = initial(fullCatalog, '雷神国家队')
  const members = state.team.map((m) => fullCatalog.characters.find((c) => c.id === m.id)!)
  const hitsA = Array.from({ length: 10 }, () => makeSyntheticHit({ bonus_dmg: 0.5 }))
  const hitsB = Array.from({ length: 10 }, () => makeSyntheticHit({ bonus_dmg: 0.9 }))
  const snapA = makeSyntheticSnapshot({ dps: 50000, sd: 1200, iterations: 48, hits: hitsA })
  const snapB = makeSyntheticSnapshot({ dps: 58000, sd: 1200, iterations: 48, hits: hitsB })
  setLocale('zh-CN', false)
  const zhHtml = renderToStaticMarkup(
    createElement(CompareView, {
      chars: members,
      baseline: snapA,
      currentSnapshot: snapB,
      onReverify() {},
    }),
  )
  assert.match(zhHtml, /显著提升/)
  assert.match(zhHtml, /差距来源拆解/)
  assert.match(zhHtml, /增伤区/)
  assert.match(zhHtml, /模拟与误差/)
  assert.doesNotMatch(zhHtml, /沿用 A 的手法|为 B 优化手法/)

  setLocale('en', false)
  const enHtml = renderToStaticMarkup(
    createElement(CompareView, {
      chars: members,
      baseline: snapA,
      currentSnapshot: snapB,
      onReverify() {},
    }),
  )
  assert.match(enHtml, /Significant Gain/)
  assert.match(enHtml, /DPS Gap Attribution/)

  setLocale('zh-CN', false)
  const cardsHtml = renderToStaticMarkup(
    createElement(TeamCards, {
      db: fullCatalog,
      state,
      members,
      starts: [false, false, false, false],
      panelsState: { status: 'idle', panels: [] },
      onMove() {},
      onEdit() {},
      onSwap() {},
      onPanel() {},
      onRetry() {},
      onUpgrade() {},
    }),
  )
  assert.match(cardsHtml, /aria-label="雷电将军的更多操作"/)
  assert.doesNotMatch(cardsHtml, />升金<|>命座与武器</)
  assert.match(zhHtml, /<details class="lab-fold"><summary>[\s\S]*出招、反应与伤害曲线[\s\S]*站场、技能与反应/)
})

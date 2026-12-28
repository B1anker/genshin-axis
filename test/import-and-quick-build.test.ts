import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { loadEquipment } from '../lib/node/equipment.ts'
import { prepare } from '../lib/config.ts'
import { search } from '../lib/node/engine.ts'
import { initial } from '../shared/team/settings.ts'
import { aggregate } from '../shared/team/builds.ts'
import { parseImport } from '../shared/team/importer.ts'
import recordingTeam from '../public/recording-team.json' with { type: 'json' }
import { applyTeamTier, buildMetrics, packSubstatRolls, suggestedRollsForChar } from '../shared/team/quick-build.ts'

const { catalog } = loadEquipment()

function makeStateWith(members) {
  const base = initial(catalog)
  const team = [...members]
  for (const c of base.team) {
    if (team.length >= 4) break
    if (!team.some((m) => m.id === c.id)) team.push(c)
  }
  return { ...base, team: team.slice(0, 4) }
}

test('GOOD JSON import maps characters, weapons, sets, artifacts and passes config validation', () => {
  const good = {
    format: 'GOOD',
    version: 2,
    characters: [
      { key: 'RaidenShogun', level: 90, constellation: 2, ascension: 6, talent: { auto: 6, skill: 9, burst: 10 } },
      { key: 'Bennett', level: 80, constellation: 6, ascension: 5, talent: { auto: 1, skill: 8, burst: 10 } },
      { key: 'TravelerAnemo', level: 90, constellation: 6, ascension: 6, talent: { auto: 9, skill: 9, burst: 9 } },
    ],
    weapons: [
      { key: 'EngulfingLightning', level: 90, ascension: 6, refinement: 1, location: 'RaidenShogun' },
      { key: 'SkywardBlade', level: 80, ascension: 5, refinement: 1, location: 'Bennett' },
    ],
    artifacts: [
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'flower',
        level: 20,
        rarity: 5,
        mainStatKey: 'hp',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 10.5 },
          { key: 'critDMG_', value: 14.0 },
          { key: 'enerRech_', value: 11.0 },
          { key: 'atk_', value: 5.3 },
        ],
      },
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'plume',
        level: 20,
        rarity: 5,
        mainStatKey: 'atk',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 7.0 },
          { key: 'critDMG_', value: 21.0 },
        ],
      },
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'sands',
        level: 20,
        rarity: 5,
        mainStatKey: 'enerRech_',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 6.6 },
          { key: 'critDMG_', value: 13.2 },
        ],
      },
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'goblet',
        level: 20,
        rarity: 5,
        mainStatKey: 'electro_dmg_',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 9.7 },
          { key: 'atk_', value: 9.9 },
        ],
      },
      {
        setKey: 'NoblesseOblige',
        slotKey: 'circlet',
        level: 20,
        rarity: 5,
        mainStatKey: 'critRate_',
        location: 'RaidenShogun',
        substats: [
          { key: 'critDMG_', value: 20.2 },
          { key: 'enerRech_', value: 10.4 },
        ],
      },
    ],
  }
  const res = parseImport(good, catalog)
  assert.equal(res.format, 'GOOD')
  assert.equal(res.characters.length, 3)

  const raiden = res.characters.find((c) => c.id === 'raidenshogun')
  assert.equal(raiden.build.cons, 2)
  assert.deepEqual(raiden.build.talents, [6, 9, 10])
  assert.equal(raiden.build.weapon, 'engulfinglightning')
  assert.deepEqual(raiden.build.sets, ['emblemofseveredfate', 'emblemofseveredfate'])
  assert.equal(raiden.build.pieces[2].main, 'er')
  assert.equal(raiden.build.pieces[3].main, 'electro%')

  const bennett = res.characters.find((c) => c.id === 'bennett')
  assert.ok(bennett.warnings.some((w) => w.includes('未突破')))
  assert.ok(bennett.warnings.some((w) => w.includes('武器为 80/80 未突破')))

  const traveler = res.characters.find((c) => c.id === 'aetheranemo')
  assert.ok(traveler)
  assert.ok(traveler.warnings.some((w) => w.includes('默认按开启处理')))

  // Must pass strict engine prepare() validation
  assert.doesNotThrow(() => prepare(makeStateWith(res.characters.map((c) => c.build))))
})

test('Enka.Network JSON import maps yattaId, skillIds, affixMap +1, relic icons and pads incomplete sets', () => {
  const raidenMeta = catalog.characters.find((c) => c.id === 'raidenshogun')
  const skills = Object.fromEntries(raidenMeta.skills.map((s, i) => [String(s.skillId), [6, 9, 10][i]]))
  const enka = {
    avatarInfoList: [
      {
        avatarId: Number(raidenMeta.yattaId),
        propMap: { '4001': { val: '90' }, '1002': { val: '6' } },
        talentIdList: [1, 2, 3],
        skillLevelMap: skills,
        equipList: [
          {
            itemId: Number(catalog.weapons.find((w) => w.id === 'engulfinglightning').yattaId),
            weapon: { level: 90, promoteLevel: 6, affixMap: { 113509: 0 } },
            flat: { itemType: 'ITEM_WEAPON' },
          },
          {
            flat: {
              itemType: 'ITEM_RELIQUARY',
              equipType: 'EQUIP_BRACER',
              icon: `UI_RelicIcon_${catalog.sets.find((s) => s.id === 'emblemofseveredfate').yattaId}_4`,
              reliquaryMainstat: { mainPropId: 'FIGHT_PROP_HP', statValue: 4780 },
              reliquarySubstats: [
                { appendPropId: 'FIGHT_PROP_CRITICAL', statValue: 10.1 },
                { appendPropId: 'FIGHT_PROP_CRITICAL_HURT', statValue: 14.8 },
              ],
            },
          },
          {
            flat: {
              itemType: 'ITEM_RELIQUARY',
              equipType: 'EQUIP_NECKLACE',
              icon: `UI_RelicIcon_${catalog.sets.find((s) => s.id === 'emblemofseveredfate').yattaId}_2`,
              reliquaryMainstat: { mainPropId: 'FIGHT_PROP_ATTACK', statValue: 311 },
              reliquarySubstats: [{ appendPropId: 'FIGHT_PROP_CHARGE_EFFICIENCY', statValue: 16.2 }],
            },
          },
        ],
      },
    ],
  }

  const res = parseImport(enka, catalog)
  assert.equal(res.format, 'ENKA')
  assert.equal(res.characters.length, 1)
  const r = res.characters[0]
  assert.equal(r.id, 'raidenshogun')
  assert.equal(r.build.cons, 3)
  assert.deepEqual(r.build.talents, [6, 9, 10])
  assert.equal(r.build.refine, 1)
  assert.deepEqual(r.build.sets, ['emblemofseveredfate', ''])
  assert.ok(r.warnings.some((w) => w.includes('仅装备了 2 件')))
  assert.doesNotThrow(() => prepare(makeStateWith([r.build])))
})

test('gcsim text import parses real video fixture and preserves aggregate totals', async () => {
  const { originalConfig } = await import('../scripts/validation/ice.ts')
  const res = parseImport(originalConfig, catalog)
  assert.equal(res.format, 'GCSIM')
  assert.equal(res.characters.length, 4)
  assert.equal(res.options.duration, 120)
  assert.equal(res.options.enemyLevel, 105)
  assert.equal(res.options.empty, true)

  const ice = res.characters.find((c) => c.id === 'anastasya')
  assert.equal(ice.build.weapon, 'chainbreaker')
  assert.equal(ice.build.refine, 5)
  const agg = aggregate(ice.build.pieces)
  assert.ok(Math.abs(agg.cr - 61.04) < 0.1, `cr=${agg.cr}`)
  assert.ok(Math.abs(agg.cd - 81.6) < 0.1, `cd=${agg.cd}`)
  assert.ok(Math.abs(agg.er - 38.21) < 0.1, `er=${agg.er}`)
  assert.doesNotThrow(() => prepare(makeStateWith(res.characters.map((c) => c.build))))
})

// Gear from examples/validation/recording/equipment.md, in the dump's own layout.
const panelText = `// =====================
// 安娜丝塔夏 [Lv. 100, ☆5, C6] [Lv. 1, Lv. 11 (8 +3), Lv. 11 (8 +3)]
// ---------------------
// 银昼 [Lv. 90, ☆5, ❖1]
// [基础攻击力: 674] [暴击伤害: 44.1%]
// ---------------------
// [生命值: 13641 + 5348]
// [攻击力: 1111 + 1780]
// [暴击率: 34.9%]
// [冰元素伤害加成: 0.0%]
// ---------------------
// 🌷 生命值: 4780 [☆5 +20 影中沉凝的幻灭] 评分: 34.2 分
// [暴击率: 7.0% ❷][防御力: 19 ❶][防御力: 10.9% ❷][暴击伤害: 20.2% ❸]
// 🪶 攻击力: 311 [☆5 +20 影中沉凝的幻灭] 评分: 42.0 分
// [暴击率: 9.7% ❸][攻击力: 4.1% ❶][暴击伤害: 17.1% ❸][防御力: 23 ❶]
// ⏳ 攻击力: 46.6% [☆5 +20 影中沉凝的幻灭] 评分: 19.4 分
// [暴击伤害: 12.4% ❷][防御力: 63 ❸][暴击率: 3.5% ❶][生命值: 568 ❷]
// 🍷 攻击力: 46.6% [☆5 +20 影中沉凝的幻灭] 评分: 26.4 分
// [暴击伤害: 13.2% ❷][攻击力: 54 ❸][暴击率: 6.6% ❷][防御力: 23 ❶]
// 👑 暴击伤害: 62.2% [☆5 +20 水仙之梦] 评分: 20.5 分
// [攻击力: 43 ❸][元素充能效率: 14.2% ❸][攻击力: 8.2% ❷][暴击率: 3.1% ❶]
// =====================
// =====================
// 不存在的角色 [Lv. 90, ☆5, C0] [Lv. 1, Lv. 1, Lv. 1]
// =====================
// =====================
// 杜林 [Lv. 80, ☆5, C0] [Lv. 11 (10 +1), Lv. 9, Lv. 9]
// ---------------------
// 天空之刃 [Lv. 90, ☆5, ❖3]
// [基础攻击力: 608] [元素充能效率: 55.1%]
// ---------------------
// 🍷 火元素伤害加成: 7.0% [☆5 +0 没有这个套装] 评分: 0 分
// [生命值: 299 ❶]
// =====================
`

test('panel text import reads talents, refinement, artifacts and flags what it can not know', () => {
  const res = parseImport(panelText.replaceAll('\n', '\r\n'), catalog)
  assert.equal(res.format, 'PANEL')
  assert.deepEqual(res.skipped, ['不存在的角色'])
  assert.deepEqual(res.globalWarnings, [])
  const [anastasya, durin] = res.characters

  // The same gear was typed in by hand from the recording.
  const { pieces, ...rest } = recordingTeam.team.find((c) => c.id === 'anastasya')
  for (const [key, value] of Object.entries(rest)) assert.deepEqual(anastasya.build[key], value, key)
  assert.deepEqual(anastasya.build.pieces, pieces)

  assert.deepEqual(durin.build.talents, [10, 9, 9])
  assert.equal(durin.build.refine, 3)
  assert.deepEqual(durin.build.sets, ['', ''])
  assert.equal(durin.build.pieces[3].main, 'pyro%')
  assert.equal(durin.build.pieces[3].value, 7)
  assert.deepEqual(durin.build.pieces[3].subs[0], ['hp', 299])
  for (const text of ['没有这个套装', '80 级是否已突破', '仅装备了 1 件'])
    assert.ok(
      durin.warnings.some((w) => w.includes(text)),
      text,
    )
  prepare(makeStateWith(res.characters.map((c) => c.build)))
})

test('panel text cut off in the middle says so instead of dropping a character silently', () => {
  const res = parseImport(panelText.slice(0, panelText.indexOf('// 天空之刃')), catalog)
  assert.deepEqual(
    res.characters.map((c) => c.id),
    ['anastasya'],
  )
  assert.match(res.globalWarnings[0], /不完整/)
})

test('quick-build packs substat rolls legally and team tiers pass engine validation', () => {
  const base = initial(catalog, '火神融化')
  const tiered = applyTeamTier(base.team, 'c2_30', catalog)
  assert.ok(tiered.every((m) => m.cons === 2))
  assert.doesNotThrow(() => prepare({ ...base, team: tiered }))

  const mavuika = catalog.characters.find((c) => c.id === 'mavuika')
  const mains = ['hp', 'atk', 'em', 'pyro%', 'cd']
  const rolls = suggestedRollsForChar(mavuika, mains, 24, catalog)
  const { pieces, warnings } = packSubstatRolls(mains, rolls)
  assert.deepEqual(warnings, [])
  const metrics = buildMetrics(pieces)
  assert.ok(metrics.totalRolls >= 22 && metrics.totalRolls <= 26, `rolls=${metrics.totalRolls}`)
  assert.ok(metrics.subCv > 50, `subCv=${metrics.subCv}`)
})

test('search emits stage progress events with monotonic done/total and live bestDps', async () => {
  const cfg = { ...initial(catalog), duration: 30, iterations: 8, driver: 'raidenshogun' }
  const events = []
  const res = await search(cfg, undefined, (ev) => events.push(ev))
  assert.ok(events.length >= 4, `expected progress events, got ${events.length}`)
  const stages = new Set(events.map((e) => e.stage))
  assert.ok(stages.has('initial'))
  assert.ok(stages.has('sample'))
  assert.ok(events.some((e) => e.bestDps > 0))
  const trials = events.flatMap((e) => (e.trial ? [e.trial.dps] : []))
  assert.equal(Math.max(...trials), events.at(-1).bestDps)
  assert.ok(res.best.dps > 0)
})
